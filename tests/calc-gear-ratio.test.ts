import { describe, expect, it } from 'vitest';
import { def, type GearState } from '@/calculators/gear-ratio/def';
import { RPM } from '@/calculators/dc-motor-speed/model';
import { minTeethNoUndercut, train } from '@/calculators/gear-ratio/model';
import { runCompute } from '@/core/calc/page';

const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const st = (o: Partial<GearState> = {}): GearState => ({ ...def.defaults(), ...structuredClone(o) }) as GearState;
const stg = (z1: number, z2: number, mesh: 'external' | 'internal' | 'belt' = 'external', eta = 98, idlers = 0) => ({ z1, z2, mesh, idlers, eta });

describe('gear ratio: Python reference values (independent script)', () => {
  it('defaults 18:72 · 20:60, 3000 rpm, 0.5 N·m, J_M 1 kg·cm², J_L 0.02 kg·m²', () => {
    const r = def.compute(def.defaults());
    expect(r.ok).toBe(true);
    expect(val(r, 'ratio')).toBeCloseTo(12, 12);
    expect(val(r, 'nOut') / RPM).toBeCloseTo(250, 9);
    expect(val(r, 'tOut')).toBeCloseTo(5.7624, 9);
    expect(val(r, 'accLoad')).toBeCloseTo(170.3352314648404, 9);
    expect(val(r, 'iOpt')).toBeCloseTo(14.142135623730951, 12);
    expect(val(r, 'iOptEta')).toBeCloseTo(14.430750636460154, 12);
    expect(val(r, 'direction')).toBe(1); // two external meshes
  });
  it('undercut limit 2/sin²20° = 17.0973 (Shigley ch. 13, rack-cut full-depth pinion)', () => {
    expect(minTeethNoUndercut(20)).toBeCloseTo(17.0973, 4);
  });
  it('directions: external flips, idler flips again, internal and belt keep', () => {
    expect(train([stg(20, 40)]).dir).toBe(-1);
    expect(train([stg(20, 40, 'external', 98, 1)]).dir).toBe(1);
    expect(train([stg(20, 40, 'internal')]).dir).toBe(1);
    expect(train([stg(20, 40, 'belt')]).dir).toBe(1);
    // an idler leaves the ratio alone but costs one more mesh loss
    const t = train([stg(20, 40, 'external', 98, 2)]);
    expect(t.ratio).toBe(2);
    expect(t.eff).toBeCloseTo(0.98 ** 3, 12);
  });
});

describe('gear ratio: optimum ratio maximises the load acceleration', () => {
  it('acceleration at i_opt,η beats ±1 % around it', () => {
    const base = def.compute(def.defaults());
    const iOpt = val(base, 'iOptEta');
    // put the whole ratio in one stage of z1 = 1000 teeth equivalent via a belt with exact diameters
    const acc = (i: number) => val(def.compute(st({ stages: [stg(100, 100 * i, 'belt', 98 * 98 / 100)] })), 'accLoad');
    expect(acc(iOpt)).toBeGreaterThan(acc(iOpt * 1.01));
    expect(acc(iOpt)).toBeGreaterThan(acc(iOpt * 0.99));
  });
});

describe('gear ratio: solve round trips', () => {
  it('input for a wanted output reproduces the output', () => {
    const fwd = def.compute(def.defaults());
    const back = def.compute(st({ solveFor: 'in', nOut: val(fwd, 'nOut'), tOut: val(fwd, 'tOut') }));
    expect(val(back, 'nIn')).toBeCloseTo(def.defaults().nIn, 9);
    expect(val(back, 'tIn')).toBeCloseTo(def.defaults().tIn, 9);
  });
  it('last driven gear for the speed the defaults give returns 60 teeth', () => {
    const back = def.compute(st({ solveFor: 'z2', nOut: 250 * RPM, stages: [stg(18, 72), stg(20, 99)] }));
    expect(val(back, 'stages.1.z2')).toBe(60);
    expect(Math.abs(val(back, 'nOut') / (250 * RPM) - 1)).toBeLessThan(1e-6);
  });
  it('whole teeth: 1500 → 110 rpm with 18:72 then 20:z gives 68 teeth and 110.29 rpm (Python)', () => {
    const ex = def.examples!.find((e) => e.id === 'solve-teeth')!;
    const r = def.compute(st(ex.state));
    expect(val(r, 'stages.1.z2')).toBe(68);
    expect(val(r, 'nOut') / RPM).toBeCloseTo(110.294117647, 6);
    expect(r.warnings).toEqual([]); // 0.27 % from the target: within 1 %
  });
});

describe('gear ratio: errors', () => {
  it('internal stage with equal teeth', () => {
    const r = def.compute(st({ stages: [stg(30, 30, 'internal')] }));
    expect(r.error).toBe('Stage 1: an internal stage needs a ring with more teeth than its pinion, but both gears have 30 teeth.');
    expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
  it('last gear would need too many teeth', () => {
    const r = def.compute(st({ solveFor: 'z2', stages: [stg(20, 40)], nIn: 3000 * RPM, nOut: 0.1 * RPM }));
    expect(r.error).toBe('The last driven gear would need 600000 teeth, more than this page allows (2000).');
  });
  it('last gear would need too few teeth', () => {
    const r = def.compute(st({ solveFor: 'z2', stages: [stg(10, 40)], nIn: 100 * RPM, nOut: 1000 * RPM }));
    expect(r.error).toBe('The last driven gear would need 1 tooth, fewer than this page allows (4).');
  });
  it('zero output speed target', () => {
    expect(def.compute(st({ solveFor: 'z2', nOut: 0 })).error).toBe('The output speed must be more than 0 to size the last gear for it.');
  });
  it('zero input speed when sizing the last gear', () => {
    expect(def.compute(st({ solveFor: 'z2', nIn: 0 })).error).toBe('The input speed must be more than 0 to size the last gear for a target output speed.');
  });
  it('input errors from compute (API values the boxes would refuse)', () => {
    expect(def.compute(st({ jM: 0 })).error).toBe('Motor inertia must be more than 0.');
    expect(def.compute(st({ stages: [stg(20, 40, 'external', 120)] })).error).toBe('Stage 1: the efficiency must be more than 0 % and at most 100 %.');
    expect(def.compute(st({ stages: [] })).error).toBe('The gear train needs at least one stage.');
    expect(def.compute(st({ stages: [stg(0, 40)] })).error).toBe('Stage 1: tooth counts must be more than 0.');
    expect(def.compute(st({ nIn: NaN })).error).toBe('Input speed is not a number.');
  });
});

describe('gear ratio: warnings and limits', () => {
  it('undercut warning below 17 teeth, none at 17', () => {
    expect(def.compute(st({ stages: [stg(16, 48)] })).warnings.some((w) => w.includes('undercut'))).toBe(true);
    expect(def.compute(st({ stages: [stg(17, 48)] })).warnings.length).toBe(0);
  });
  it('whole-teeth miss over 1 % is warned', () => {
    const r = def.compute(st({ solveFor: 'z2', stages: [stg(20, 30)], nIn: 1000 * RPM, nOut: 1000 * RPM / 1.27 }));
    expect(val(r, 'stages.0.z2')).toBe(25);
    expect(r.warnings.some((w) => w.includes('With whole teeth'))).toBe(true);
  });
  it('more reduction: lower speed, higher torque (monotonic)', () => {
    let prevN = Infinity;
    let prevT = 0;
    for (const z2 of [20, 40, 80, 160]) {
      const r = def.compute(st({ stages: [stg(20, z2)] }));
      expect(val(r, 'nOut')).toBeLessThan(prevN);
      expect(val(r, 'tOut')).toBeGreaterThan(prevT);
      prevN = val(r, 'nOut');
      prevT = val(r, 'tOut');
    }
  });
});

describe('gear ratio: mode switches', () => {
  it('switching a stage to internal keeps a valid ring (harness: equal teeth turned the page red)', () => {
    const f = (def.fields[0] as any).fields[0].fields[0].fields.find((x: any) => x.key === 'mesh');
    for (const [z1, z2] of [[20, 20], [2000, 2000]]) {
      const sc: any = { z1, z2, mesh: 'internal', idlers: 0, eta: 98 };
      f.apply('internal', sc, {});
      expect(sc.z2).not.toBe(sc.z1);
      expect(def.compute(st({ stages: [sc] })).ok).toBe(true);
    }
    // review 0.1.1: unequal counts are never swapped (72:18 stays a ring driving its pinion)
    const sc: any = { z1: 72, z2: 18, mesh: 'internal', idlers: 0, eta: 98 };
    f.apply('internal', sc, {});
    expect([sc.z1, sc.z2]).toEqual([72, 18]);
  });
  it('review 0.1.1: a ring driving its pinion steps up, same direction', () => {
    const r = def.compute(st({ stages: [stg(90, 18, 'internal')] }));
    expect(r.ok).toBe(true);
    expect(val(r, 'ratio')).toBeCloseTo(0.2, 12);
    expect(val(r, 'direction')).toBe(1);
  });
  it('review 0.1.1: z₂-solve keeps the role of an internal last stage', () => {
    const r = def.compute(st({ solveFor: 'z2', stages: [stg(18, 90, 'internal')], nIn: 3000 * RPM, nOut: 4000 * RPM }));
    expect(r.error).toBe('The target output speed needs the last stage to step up the speed (1 : 1.3333), but in it the pinion drives the ring, which can only reduce it.');
    const ok = def.compute(st({ solveFor: 'z2', stages: [stg(90, 18, 'internal')], nIn: 3000 * RPM, nOut: 4000 * RPM }));
    expect(val(ok, 'stages.0.z2')).toBe(68);
  });
  it('review 0.1.1: ring only a few teeth larger than its pinion is warned; J_L = 0 note', () => {
    expect(def.compute(st({ stages: [stg(18, 19, 'internal')] })).warnings.some((w) => w.includes('only 1 more tooth'))).toBe(true);
    expect(def.compute(st({ stages: [stg(18, 28, 'internal')] })).warnings.length).toBe(0);
    const r = def.compute(st({ jL: 0 }));
    expect(r.results.find((x) => x.key === 'accLoad')!.note).toBe('from T_in, no load inertia');
  });
});

describe('gear ratio: examples', () => {
  it('first example equals the defaults; all compute', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(def.compute(st(ex.state)).ok, ex.id).toBe(true);
  });
});

describe('gear ratio: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite or null values, clean text, errors explained', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const ri = (a: number, b: number) => Math.floor(a + (b - a + 1) * rnd());
    for (let n = 0; n < 360; n++) {
      const stages = Array.from({ length: ri(1, 4) }, () => stg(ri(4, 2000), ri(4, 2000), (['external', 'internal', 'belt'] as const)[ri(0, 2)], 1 + 99 * rnd(), ri(0, 3)));
      const s = st({ solveFor: (['out', 'in', 'z2'] as const)[n % 3], stages, nIn: rnd() < 0.05 ? 0 : lu(1e-3, 1e6), tIn: rnd() < 0.05 ? 0 : lu(1e-4, 1e5), nOut: rnd() < 0.05 ? 0 : lu(1e-3, 1e6), tOut: lu(1e-4, 1e9), jM: lu(1e-10, 100), jL: rnd() < 0.1 ? 0 : lu(1e-6, 1e6) });
      const r = runCompute(def as any, s);
      const txt = JSON.stringify([r.results.map((x) => x.display), r.warnings, r.notes, r.summary, r.error ?? '']);
      expect(txt).not.toMatch(/NaN|undefined|Infinity|\[object/);
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      if (!r.ok) expect(r.errorDetail?.length).toBeGreaterThan(0);
      const again = runCompute(def as any, s);
      expect(again.summary).toBe(r.summary);
    }
  });
});
