import { describe, expect, it } from 'vitest';
import { def, type TiltState } from '@/calculators/antenna-downtilt/def';
import { R_EARTH, av, depression, distanceAt, horizon, losHorizon, mechTiltAt } from '@/calculators/antenna-downtilt/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<TiltState>) => def.compute({ ...def.defaults(), ...p });

type NumF = { key: string; min: number; max: number; integer?: boolean };
function walk(fs: FieldSpec[], nums: NumF[], sels: { key: string; opts: (string | number)[] }[]) {
  for (const f of fs) {
    if (f.kind === 'section' || f.kind === 'group') walk(f.fields, nums, sels);
    else if (f.kind === 'number') nums.push({ key: f.key, min: f.min ?? -1e3, max: f.max ?? 1e3, integer: f.integer });
    else if (f.kind === 'select') sels.push({ key: f.key, opts: f.options.map((o) => (typeof o === 'string' ? o : o.value)) });
  }
}
function fuzzStates(d: CalcDef<any>, n: number, seed = 7): Record<string, any>[] {
  const nums: NumF[] = [];
  const sels: { key: string; opts: (string | number)[] }[] = [];
  walk(d.fields, nums, sels);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Record<string, any>[] = [];
  for (let i = 0; i < n; i++) {
    const st: Record<string, any> = { ...d.defaults() };
    for (const sel of sels) st[sel.key] = sel.opts[Math.floor(rnd() * sel.opts.length)];
    for (const f of nums) {
      let v = f.min > 0 && f.max / f.min > 100 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd();
      if (f.integer) v = Math.round(v);
      st[f.key] = v;
    }
    if (d.solve) st.solveFor = d.solve.options[i % d.solve.options.length].key;
    out.push(st);
  }
  return out;
}
function sane(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(/NaN|undefined|Infinity|\[object/.test(x.display), `${x.key}: ${x.display}`).toBe(false);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(/NaN|undefined|Infinity/.test(v), v).toBe(false);
  for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.x.every(Number.isFinite) && sr.y.every(Number.isFinite), `${g.id}/${sr.label}`).toBe(true);
  for (const w of [...r.warnings, ...r.notes, r.summary ?? '', r.error ?? '']) expect(/NaN|undefined|Infinity/.test(w), w).toBe(false);
}


describe('Antenna downtilt — reference values', () => {
  it('3GPP TR 36.814 Table A.2.1.1-2: A_V = −min(12((θ − θ_tilt)/10°)², 20 dB): −3 dB at ±5°, floor 20 dB', () => {
    expect(av(15, 10, 10, 20)).toBeCloseTo(-3, 12);
    expect(av(5, 10, 10, 20)).toBeCloseTo(-3, 12);
    expect(av(40, 10, 10, 20)).toBe(-20);
  });
  it('3GPP TR 38.901 Table 7.3-1 element: θ_3dB = 65°, SLA_V = 30 dB; −12 dB one beamwidth off peak', () => {
    expect(av(65, 0, 65, 30)).toBeCloseTo(-12, 12);
    expect(av(120, 0, 65, 30)).toBe(-30);
  });
  it('radio horizon rule d ≈ 4.12(√h₁ + √h₂) km for k = 4/3 (h in m): 30 m and 1.5 m → 27.6 km', () => {
    const site = { hb: 30, hu: 1.5, k: 4 / 3 };
    expect(losHorizon(site)! / 1000).toBeCloseTo(4.12 * (Math.sqrt(30) + Math.sqrt(1.5)), 1);
    expect(losHorizon(site)!).toBeCloseTo(27624.228, 2); // Python
    expect(Math.sqrt(2 * (4 / 3) * R_EARTH) / 1000).toBeCloseTo(4.12, 2);
    // horizon at user height: tangent to the sphere kR + h_UE, ≈ √(2kR(h_BS − h_UE))
    expect(horizon(site)! / Math.sqrt(2 * (4 / 3) * R_EARTH * 28.5)).toBeCloseTo(1, 4);
  });
  it('Python reference: 30 m / 1.5 m / 1 km, k = 4/3, edge aim with 10° → 6.635857°; flat earth 6.632488°', () => {
    const r = run({});
    expect(res(r, 'tilt')).toBeCloseTo(6.635857245, 7);
    expect(res(run({ ground: 'flat' }), 'tilt')).toBeCloseTo(6.632487816, 8);
  });
  it('ray geometry is self-consistent: distanceAt(depression(d)) = d', () => {
    for (const k of [null, 4 / 3, 0.7]) for (const d of [5, 300, 4000, 20000]) {
      const site = { hb: 40, hu: 2, k };
      if (k != null && d >= horizon(site)!) continue; // beyond the user-height horizon a ray comes down nearer first
      expect(distanceAt(site, depression(site, d))! / d).toBeCloseTo(1, 9);
    }
  });
  it('mechanical tilt off boresight (TR 38.901 eq. 7.1-18): 8° → 4.02° at 60°, 0 at 90°', () => {
    expect(mechTiltAt(8, 60)).toBeCloseTo((Math.atan(Math.tan((8 * Math.PI) / 180) * 0.5) * 180) / Math.PI, 12);
    expect(mechTiltAt(8, 60)).toBeCloseTo(4.02, 2);
    expect(mechTiltAt(8, 90)).toBeCloseTo(0, 12);
  });
});

describe('Antenna downtilt — solve round trips', () => {
  for (const c of [{}, { aim: 'peak' as const }, { ground: 'flat' as const, d: 3000 }, { hb: 60, d: 8000, th3: 6 }, { hb: 8, d: 120, th3: 65, sla: 30, aim: 'peak' as const }])
    it(`tilt → distance → same target (${JSON.stringify(c)})`, () => {
      const r = run({ ...c, solveFor: 'tilt' });
      expect(r.ok, r.error).toBe(true);
      const back = run({ ...c, solveFor: 'd', tilt: res(r, 'tilt') });
      expect(back.ok, back.error).toBe(true);
      expect(res(back, 'd') / (c.d ?? 1000)).toBeCloseTo(1, 6);
    });
});

describe('Antenna downtilt — errors', () => {
  it('user above the antenna', () => {
    expect(run({ hu: 30 }).error).toBe('The user height (30 m) must be below the antenna height (30 m).');
  });
  it('target beyond the radio horizon', () => {
    expect(run({ d: 30000 }).error).toBe('The target distance (30 km) is beyond the horizon at user height (22 km) for these heights.');
  });
  it('edge aim would need more than straight down', () => {
    expect(run({ hb: 100, d: 1, th3: 60 }).error).toBe('Aiming the upper −3 dB edge at 1 m needs a downtilt of 119.4°, more than straight down.');
  });
  it('given tilt: the edge never reaches user height, or lands at the mast', () => {
    expect(run({ solveFor: 'd', tilt: 3 }).error).toBe('With a downtilt of 3.0° the upper −3 dB edge never reaches user height.');
    expect(run({ solveFor: 'd', tilt: 89, aim: 'peak' }).error).toBe('With a downtilt of 89.0° the beam peak lands within 1 m of the mast.');
  });
  it('input checks', () => {
    expect(run({ hb: 0 }).error).toBe('Antenna height must be more than 0.');
    expect(run({ hu: -1 }).error).toBe('User height cannot be negative.');
    expect(run({ th3: 0 }).error).toBe('The vertical beamwidth must be more than 0° and at most 180°.');
    expect(run({ sla: -1 }).error).toBe('The sidelobe floor cannot be negative.');
    expect(run({ k: 0 }).error).toBe('The earth-radius factor must be more than 0.');
    expect(run({ d: 0 }).error).toBe('Target distance must be more than 0.');
    expect(run({ solveFor: 'x' as never }).error).toBe('Unknown solve-for choice "x".');
    expect(run({ hu: 30 }).errorDetail!.length).toBeGreaterThan(1);
  });
});

describe('Antenna downtilt — warnings and physics', () => {
  const has = (r: CalcReport, s: string) => r.warnings.some((w) => w.includes(s));
  it('uptilt bracket, large mechanical tilt, overshoot', () => {
    expect(has(run({ etilt: 9 }), 'tilt the antenna up')).toBe(true);
    expect(has(run({ etilt: 0, d: 200 }), 'blooms')).toBe(true);
    expect(has(run({ solveFor: 'd', tilt: 3, aim: 'peak' }), 'does not reach the ground')).toBe(true);
    expect(has(run({}), 'does not reach the ground')).toBe(false);
  });
  it('edge aim: the target sees −3 dB; peak aim: 0 dB; footprint ordered inner < peak < outer', () => {
    expect(res(run({}), 'gT')).toBeCloseTo(-3, 9);
    expect(res(run({ aim: 'peak' }), 'gT')).toBeCloseTo(0, 9);
    const r = run({});
    expect(res(r, 'inner')).toBeLessThan(res(r, 'peak'));
    expect(res(r, 'peak')).toBeLessThan(res(r, 'outer'));
    expect(res(r, 'outer')).toBeCloseTo(1000, 6);
  });
  it('more tilt pulls the footprint in; curvature makes the needed tilt larger', () => {
    let prev = Infinity;
    for (let t = 4; t < 40; t += 3) {
      const d = res(run({ solveFor: 'd', tilt: t, aim: 'peak' }), 'd');
      expect(d).toBeLessThan(prev);
      prev = d;
    }
    expect(res(run({ d: 20000, aim: 'peak' }), 'tilt')).toBeGreaterThan(res(run({ d: 20000, aim: 'peak', ground: 'flat' }), 'tilt'));
  });
});

describe('Antenna downtilt — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      sane(r);
    }
  });
  it('320 random states through runCompute: no throw, finite, no NaN text, errors explained, stable recompute', () => {
    let ok = 0;
    for (const raw of fuzzStates(def, 330, 23)) {
      const st = normalizeState(def, raw);
      let r!: CalcReport;
      expect(() => (r = runCompute(def, st))).not.toThrow();
      if (!r.ok) {
        expect(r.error).toBeTruthy();
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toBe('These inputs could not be calculated.');
        continue;
      }
      ok++;
      sane(r);
      const r2 = runCompute(def, { ...st });
      expect(r2.ok).toBe(true);
      for (const x of r.results.filter((q) => q.solved && typeof q.value === 'number')) expect(res(r2, x.key) / (x.value as number)).toBeCloseTo(1, 8);
    }
    expect(ok).toBeGreaterThan(50);
  }, 60000);
});

describe('Antenna downtilt — review fixes', () => {
  it('0.1.1: an aimed ray above the horizontal is described as above, with no negative angle', () => {
    for (const ground of ['curved', 'flat'] as const) {
      const r = run({ solveFor: 'd', tilt: 3, ground });
      expect(r.errorDetail![0]).toContain('points 2.00° above the horizontal');
      expect(String(r.errorDetail![0])).not.toMatch(/−[\d.]+° below/);
    }
    expect(run({ solveFor: 'd', tilt: 3, aim: 'peak', ground: 'flat', hb: 30 }).ok).toBe(true);
  });
});
