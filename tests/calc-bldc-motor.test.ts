import { describe, expect, it } from 'vitest';
import { def, type BldcMotorState } from '@/calculators/bldc-motor/def';
import { RPM, kFromKvRpm } from '@/calculators/bldc-motor/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const run = (p: Partial<BldcMotorState>) => def.compute({ ...D(), ...p });

describe('BLDC motor: maxon EC 45 flat 70 W, 24 V winding (catalogue page EN 21-299)', () => {
  it('no-load speed, stall current, gradient, peak efficiency (84.6 % vs 84.9 %, 0.3 points low) and K_t from K_v 236 rpm/V, R 0.573 Ω, I₀ 270 mA', () => {
    const r = run({ tL: 0 });
    expect(res(r, 'noLoadSpeed') / RPM / 5600).toBeCloseTo(1, 1); // 5627 vs 5600 rpm (0.5 %)
    expect(res(r, 'stallCurrent') / 42).toBeCloseTo(1, 2); // 41.9 A
    expect(res(r, 'gradient') / RPM / 1000 / 3.35).toBeCloseTo(1, 2); // R/K² = 3.34 rpm/mN·m
    expect(res(r, 'maxEfficiency') * 100 - 84.9).toBeCloseTo(-0.33, 1);
    expect(res(r, 'kt') * 1000 / 40.4).toBeCloseTo(1, 2); // datasheet 40.4 mN·m/A
  });
  it('K_t = 60/(2π·K_v) exactly: 1000 rpm/V is 9.5493 mN·m/A', () => {
    expect(kFromKvRpm(1000)).toBeCloseTo(9.549296585513721e-3, 15);
    const r = run({ kv: 1000 * RPM });
    expect(res(r, 'kt')).toBeCloseTo(60 / (2 * Math.PI * 1000), 15);
  });
});

describe('BLDC motor: independent Python reference (bisection on the speed equation)', () => {
  it('defaults: 5179.66 rpm, 3.58166 A, η 84.555 %, f_e 690.62 Hz', () => {
    const r = def.compute(D());
    expect(res(r, 'n') / RPM).toBeCloseTo(5179.6596, 3);
    expect(res(r, 'current')).toBeCloseTo(3.5816575, 6);
    expect(res(r, 'efficiency')).toBeCloseTo(0.84555008, 7);
    expect(res(r, 'fElec')).toBeCloseTo(690.62128, 4);
  });
  it('sine-triangle PWM: 4420.83 rpm; hot winding 100 °C: 5039.65 rpm', () => {
    expect(res(run({ drive: 'spwm' }), 'n') / RPM).toBeCloseTo(4420.8275, 3);
    expect(res(run({ tW: 100 }), 'n') / RPM).toBeCloseTo(5039.6514, 3);
  });
  it('propeller example: 11102.53 rpm, 22.767 A, η 79.75 %', () => {
    const ex = def.examples!.find((e) => e.id === 'prop-4s')!;
    const r = run(ex.state);
    expect(res(r, 'n') / RPM).toBeCloseTo(11102.5256, 3);
    expect(res(r, 'current')).toBeCloseTo(22.766978, 5);
    expect(res(r, 'efficiency')).toBeCloseTo(0.7974953, 6);
  });
  it('sinusoidal drive: same line and copper loss as block, phase rms I/√1.5', () => {
    const b = run({ drive: 'block' });
    const s = run({ drive: 'svpwm' });
    expect(res(s, 'n')).toBeCloseTo(res(b, 'n'), 12);
    const iRms = res(s, 'iPhRms');
    expect(iRms).toBeCloseTo(res(s, 'current') / Math.sqrt(1.5), 12);
    expect(1.5 * iRms * iRms * 0.573).toBeCloseTo(res(s, 'pCu'), 12);
    // K_t per A_rms = √1.5·K and K_t,rms = √3·K_e,LL,rms
    const t = s.tables[0].rows;
    expect((t[1].value as number) / (t[0].value as number)).toBeCloseTo(Math.sqrt(1.5), 12);
    expect((t[1].value as number) / (t[3].value as number)).toBeCloseTo(Math.sqrt(3), 12);
  });
});

describe('BLDC motor: solve round trips', () => {
  const cases: Partial<BldcMotorState>[] = [{}, { drive: 'spwm', tW: 80 }, { load: 'fan', tL: 0.1, nRef: 4000 * RPM }, { kForm: 'kt', kt: 0.05 }];
  for (const c of cases) {
    const fw = run(c);
    const n = res(fw, 'n');
    it(`V, K_v and T_L recover the forward state ${JSON.stringify(c)}`, () => {
      const v = run({ ...c, solveFor: 'v', n, v: 1 });
      expect(res(v, 'v')).toBeCloseTo(24, 9);
      const t = run({ ...c, solveFor: 'tL', n, tL: 0 });
      expect(res(t, 'tL')).toBeCloseTo(c.tL ?? 0.134, 9);
      const k = run({ ...c, solveFor: 'kv', n, kv: 1, kt: 1 });
      const k0 = c.kForm === 'kt' ? 0.05 : 1 / (236 * RPM);
      expect(res(k, 'kt')).toBeCloseTo(k0, 10);
      expect(res(run({ ...c, kForm: 'kv', kv: res(k, 'kv') }), 'n') / n).toBeCloseTo(1, 9);
    });
  }
  it('K_v solve names the second (steep-side) root, which also gives the speed', () => {
    const r = run({ solveFor: 'kv', tL: 0.1, n: 4000 * RPM });
    const note = r.notes.find((x) => x.startsWith('A second speed constant'))!;
    const kv2 = Number(/([\d.]+) rpm\/V/.exec(note)![1]);
    // the note rounds K_v to 4 digits, and the steep side is sensitive to it
    expect(res(run({ tL: 0.1, kv: kv2 * RPM }), 'n') / RPM / 4000).toBeCloseTo(1, 1);
  });
});

describe('BLDC motor: errors (§5b)', () => {
  const cases: [Partial<BldcMotorState>, string | RegExp][] = [
    [{ n: NaN }, 'Speed is not a number.'],
    [{ r: 0 }, 'Resistance must be more than 0.'],
    [{ i0: -1 }, 'No-load current cannot be negative.'],
    [{ p: 0 }, 'Pole pairs must be 1 or more.'],
    [{ tW: -300 }, 'The winding temperature (−300 °C) is too low for this resistance model.'],
    [{ load: 'fan', tL: -0.1 }, 'A fan or propeller load torque cannot be negative.'],
    [{ load: 'fan', nRef: 0 }, 'Reference speed must be more than 0.'],
    [{ kv: 0 }, 'Speed constant must be more than 0.'],
    [{ kForm: 'kt', kt: 0 }, 'Torque constant must be more than 0.'],
    [{ solveFor: 'kv', n: 0, kv: 0 }, 'The target speed must be more than 0 to find the motor constant.'],
    [{ solveFor: 'kv', v: 0.1, n: 1000 * RPM }, 'The supply voltage (100 mV) is too low to overcome friction (needs more than 155 mV).'],
    [{ solveFor: 'kv', n: 20000 * RPM, tL: 1 }, /^No speed constant reaches 20000 rpm at this load on 24 V: with this resistance the most is \d+ rpm\.$/],
    [{ solveFor: 'v', tL: -0.5, n: 1000 * RPM }, /^The load torque \(−500 mN·m\) alone drives the shaft faster than 1000 rpm, so the supply would have to be negative \(.+\)\.$/],
    [{ solveFor: 'tL', load: 'fan', n: 0 }, 'The speed must be more than 0 to find a fan or propeller load.'],
    [{ solveFor: 'tL', load: 'fan', n: 9000 * RPM }, 'The motor cannot reach 9000 rpm on 24 V even with no load (no-load speed 5627 rpm).'],
  ];
  for (const [p, msg] of cases)
    it(String(msg), () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      if (typeof msg === 'string') expect(r.error).toBe(msg);
      else expect(r.error).toMatch(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(1);
    });
});

describe('BLDC motor: physics and warnings', () => {
  it('load above stall torque: STALLED, n = 0, I = V/R, warning', () => {
    const r = run({ v: 12, tL: 1.0 });
    expect(r.status?.text).toBe('STALLED');
    expect(res(r, 'n')).toBe(0);
    expect(res(r, 'current')).toBeCloseTo(12 / 0.573, 9);
    expect(r.warnings.some((w) => w.includes('above the stall torque'))).toBe(true);
  });
  it('below the friction voltage: STALLED with its own warning and no graphs', () => {
    const r = run({ v: 0.1, tL: 0 });
    expect(r.status?.text).toBe('STALLED');
    expect(r.warnings[0]).toMatch(/does not overcome friction/);
    expect(r.graphs).toEqual([]);
  });
  it('current rating, insulation and no-load warnings; regeneration note', () => {
    expect(run({ iMax: 3 }).warnings.some((w) => w.includes('continuous rating'))).toBe(true);
    expect(run({ tW: 180 }).warnings.some((w) => w.includes('insulation class F'))).toBe(true);
    expect(run({ i0: 30 }).warnings.some((w) => w.includes('more than half the stall current'))).toBe(true);
    const g = run({ tL: -0.2 });
    expect(res(g, 'current')).toBeLessThan(0);
    expect(g.notes.some((n) => n.includes('generates'))).toBe(true);
  });
  it('speed falls with load and rises with voltage; fan speed rises with supply', () => {
    expect(res(run({ tL: 0.2 }), 'n')).toBeLessThan(res(run({ tL: 0.1 }), 'n'));
    expect(res(run({ v: 30 }), 'n')).toBeGreaterThan(res(run({ v: 24 }), 'n'));
    const f = { load: 'fan' as const, tL: 0.1, nRef: 4000 * RPM };
    expect(res(run({ ...f, v: 30 }), 'n')).toBeGreaterThan(res(run({ ...f, v: 24 }), 'n'));
    // at the fan operating point the load torque follows T_ref·(n/n_ref)²
    const r = run(f);
    expect(res(r, 'torque')).toBeCloseTo(0.1 * (res(r, 'n') / (4000 * RPM)) ** 2, 12);
  });
  it('K_v solve from a stalled state keeps the entered constant with a warning (harness regression)', () => {
    const r = run({ solveFor: 'kv', v: 12, tL: 1.0, n: 0 });
    expect(r.ok).toBe(true);
    expect(res(r, 'kv') / RPM).toBeCloseTo(236, 9);
    expect(r.warnings.some((w) => w.includes('does not fix the motor constant'))).toBe(true);
    expect(res(run({ solveFor: 'kv', n: 0 }), 'n') / RPM).toBeCloseTo(5179.66, 1); // the speed the kept constant gives
  });
  it('switching the load to fan turns a solved load back into the speed analysis and a negative load positive', () => {
    const fld: any = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((f: any) => f.key === 'load');
    const st: any = { ...D(), solveFor: 'tL', tL: -0.1 };
    fld.apply('fan', st, st);
    expect(st.solveFor).toBe('n');
    expect(st.tL).toBe(0.1);
  });
  it('commutation rate is 6·f_e and f_e = p·n/60', () => {
    const r = def.compute(D());
    expect(res(r, 'fComm')).toBeCloseTo(6 * res(r, 'fElec'), 9);
    expect(res(r, 'fElec')).toBeCloseTo((8 * res(r, 'n')) / (2 * Math.PI), 9);
  });
});

describe('BLDC motor: review regressions (2026-11-30)', () => {
  it('0 V supply: status STOPPED, no current, no stall-current warning', () => {
    const r = run({ v: 0, tL: 0 });
    expect(r.status?.text).toBe('STOPPED');
    expect(res(r, 'current')).toBe(0);
    expect(r.warnings).toEqual(['No supply voltage: the motor stands still and draws no current. Enter the supply (DC bus) voltage.']);
  });
});

describe('BLDC motor: examples', () => {
  it('the first example equals the defaults; every example computes with finite graphs', () => {
    expect({ ...D(), ...def.examples![0].state }).toEqual(D());
    for (const ex of def.examples!) {
      const r = run(ex.state);
      expect(r.ok, ex.id).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${ex.id} ${g.id}`).toBe(true);
    }
  });
});

describe('BLDC motor: fuzz through runCompute', () => {
  it('300 random states never throw, stay finite and explain every failure', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const lg = (a: number, b: number) => 10 ** (Math.log10(a) + rnd() * (Math.log10(b) - Math.log10(a)));
    for (let i = 0; i < 400; i++) {
      const st: any = {
        ...D(),
        solveFor: pick(['n', 'v', 'kv', 'tL']), drive: pick(['block', 'svpwm', 'spwm']), kForm: pick(['kv', 'kt']), load: pick(['const', 'fan']),
        kv: lg(1e-3, 1e7), kt: lg(1e-6, 100), r: lg(1e-5, 1e5), i0: rnd() < 0.2 ? 0 : lg(1e-3, 1e3), p: 1 + Math.floor(rnd() * 100),
        v: rnd() < 0.1 ? 0 : lg(1e-2, 1e4), tL: (rnd() < 0.2 ? -1 : 1) * lg(1e-6, 1e4), nRef: lg(1e-3, 1e6), n: rnd() < 0.1 ? 0 : lg(1e-3, 1e6), tW: -60 + rnd() * 310, iMax: rnd() < 0.5 ? null : lg(1e-3, 1e4),
      };
      const r = runCompute(def as any, st);
      const txt = JSON.stringify([r.results.map((x) => [x.display, x.note]), r.warnings, r.notes, r.summary, r.error]);
      expect(txt, JSON.stringify(st)).not.toMatch(/NaN|undefined|Infinity/);
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
    }
  });
});
