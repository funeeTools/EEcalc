import { describe, expect, it } from 'vitest';
import { def, type MonopoleState } from '@/calculators/monopole-antenna/def';
import { C0, calcMonopole, monoImpedance, shortMonoR } from '@/calculators/monopole-antenna/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults();

/** Independent Python re-implementation (scratch, not in the repo): R_in and D by integrating the monopole's
 *  far-field over the upper hemisphere, Si/Ci by Simpson on their definitions, X by the induced-EMF formula,
 *  conductor loss by integrating sin² of the current, resonance by bisection. [h, f, d] → values. */
const PY: [number[], { rin: number; xin: number; D: number; rCond: number }][] = [
  [[0.25 * C0 / 300e6, 300e6, 1e-3], { rin: 36.539505, xin: 21.257557, D: 3.281845, rCond: 0.179674 }],
  [[0.05 * C0 / 7e6, 7e6, 10e-3], { rin: 0.999426, xin: -931.544781, D: 3.00992, rCond: 0.015893 }],
  [[0.4 * C0 / 100e6, 100e6, 5e-3], { rin: 290.222141, xin: 587.381522, D: 3.913795, rCond: 0.342781 }],
];

describe('monopole: model against the independent Python reference', () => {
  it('R_in, X_in, directivity and conductor loss', () => {
    for (const [[h, f, d], ref] of PY) {
      const o = calcMonopole(h, f, d, 5.8e7);
      expect(o.rin / ref.rin).toBeCloseTo(1, 5);
      expect(o.xin / ref.xin).toBeCloseTo(1, 5);
      expect(o.directivity / ref.D).toBeCloseTo(1, 5);
      expect(o.rCond / ref.rCond).toBeCloseTo(1, 4);
    }
  });
});

describe('monopole: Balanis quarter-wave values (§4.7.4)', () => {
  it('exact λ/4 over a perfect ground: Z ≈ 36.5 + j21.25 Ω, D = 3.28 (5.16 dBi)', () => {
    const r = def.compute({ ...D, ...def.examples!.find((e) => e.id === 'ideal-quarter')!.state } as MonopoleState);
    expect(r.ok).toBe(true);
    expect(res(r, 'rin')).toBeCloseTo(36.54, 1);
    expect(res(r, 'xin')).toBeCloseTo(21.26, 1);
    expect(res(r, 'directivity')).toBeCloseTo(3.282, 3);
    expect(10 * Math.log10(res(r, 'directivity'))).toBeCloseTo(5.16, 2);
  });
  it('short monopole tends to 40π²(h/λ)²', () => {
    const f = 1e6;
    const hl = 0.01;
    const z = monoImpedance((hl * C0) / f, f, 1e-3);
    expect(z.rin / shortMonoR(hl)).toBeCloseTo(1, 2);
  });
  it('resonant height shortens with a thicker element (half the dipole table)', () => {
    const f = 100e6;
    const q = C0 / f / 4;
    const at = (ratio: number) => res(def.compute({ ...D, f, d: (2 * q) / ratio }), 'h') / q;
    expect(at(100)).toBeCloseTo(0.945, 2); // here 2h/d = 100 at λ/4, not at the resonant height
    expect(at(1000)).toBeCloseTo(0.965, 3);
    expect(at(100)).toBeLessThan(at(1000));
  });
});

describe('monopole: loading, efficiency', () => {
  it('a short element gets a coil that cancels X_in; its loss lowers the efficiency', () => {
    const st = { ...D, ...def.examples!.find((e) => e.id === 'cb-loaded')!.state } as MonopoleState;
    const r = def.compute(st);
    const x = res(r, 'xin');
    expect(x).toBeLessThan(0);
    expect(res(r, 'lCoil')).toBeCloseTo(-x / (2 * Math.PI * st.f), 15);
    const rc = -x / st.qL;
    expect(res(r, 'eff')).toBeCloseTo(res(r, 'rin') / (res(r, 'rin') + res(r, 'rCond') + rc), 12);
    const better = def.compute({ ...st, qL: 1000 });
    expect(res(better, 'eff')).toBeGreaterThan(res(r, 'eff'));
  });
  it('a long (inductive) element gets a series capacitor instead', () => {
    const r = def.compute({ ...D, solveFor: 'xin', loading: 'base', f: 100e6, h: 0.3 * (C0 / 100e6) });
    expect(res(r, 'xin')).toBeGreaterThan(0);
    expect(res(r, 'cSeries')).toBeCloseTo(1 / (2 * Math.PI * 100e6 * res(r, 'xin')), 18);
  });
});

describe('monopole: solve round trips', () => {
  it('h ↔ f ↔ X_in', () => {
    for (const ex of def.examples!) {
      const st: any = { ...D, ...ex.state };
      runCompute(def, st);
      const { h, f } = st;
      const x = st.xin;
      if (st.h / (C0 / st.f) < 0.1 || st.h / (C0 / st.f) > 0.375) continue; // outside the first-resonance window
      st.solveFor = 'xin';
      runCompute(def, st);
      expect(st.xin).toBeCloseTo(x, 6);
      st.solveFor = 'h';
      runCompute(def, st);
      expect(st.h / h).toBeCloseTo(1, 6);
      st.solveFor = 'f';
      runCompute(def, st);
      expect(st.f / f).toBeCloseTo(1, 6);
    }
  });
});

describe('monopole: examples and warnings', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(D);
    for (const ex of def.examples!) expect(runCompute(def, { ...D, ...ex.state }).ok).toBe(true);
  });
  it('validity warnings trigger', () => {
    const w = (st: Partial<MonopoleState>) => def.compute({ ...D, ...st } as MonopoleState).warnings.join(' ');
    expect(w({ d: 0.02 })).toMatch(/thick element/);
    expect(w({})).not.toMatch(/thick element/);
    expect(w({ solveFor: 'xin', f: 100e6, h: 1.45 })).toMatch(/antiresonance/);
    expect(w({ solveFor: 'xin', f: 10e3, h: 2000, d: 10e-6, sigma: 1e4 })).toMatch(/Skin depth/);
    expect(w({ solveFor: 'xin', f: 7e6, h: 1, d: 1e-3, loading: 'base', qL: 50 })).toMatch(/Only .* % of the power/);
    expect(def.compute({ ...D, solveFor: 'xin', f: 7e6, h: 2, d: 1e-3 }).notes.join(' ')).toMatch(/Base loading/);
  });
});

describe('monopole: error messages (style guide §5b)', () => {
  const err = (st: Partial<MonopoleState>) => {
    const r = runCompute(def, { ...D, ...st });
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ solveFor: 'xin', h: 0 })).toBe('Height must be more than 0.');
    expect(err({ d: 0 })).toBe('Element diameter must be more than 0.');
    expect(err({ sigma: 0 })).toBe('Conductivity must be more than 0.');
    expect(err({ z0: 0 })).toBe('Feed-line impedance must be more than 0.');
    expect(err({ loading: 'base', qL: 0 })).toBe('Coil Q must be more than 0.');
    expect(err({ rg: -1 })).toBe('Ground loss cannot be negative.');
    expect(err({ solveFor: 'xin', f: 1e3, h: 1 })).toBe('The height (1 m) is far too short for the frequency (1 kHz): only 0.0000033 wavelengths.');
    expect(err({ solveFor: 'xin', f: 1e9, h: 10 })).toBe('The height (10 m) is too tall for the frequency (1 GHz): 33.4 wavelengths.');
    expect(err({ solveFor: 'xin', f: 100e6, h: 0.7, d: 1 })).toBe('The element diameter (1 m) must be much smaller than the height (700 mm).');
    expect(err({ solveFor: 'xin', f: 300e6, h: C0 / 300e6 / 2 })).toBe('The height (499.7 mm) is a whole number of half wavelengths (1 × λ/2), where this model gives no feed impedance.');
    expect(err({ solveFor: 'h', xin: 5000 })).toMatch(/^No height gives a feed reactance of 5 kΩ: with this element and frequency it only reaches /);
    expect(err({ solveFor: 'f', h: 0.5, xin: 5000 })).toMatch(/^No frequency gives a feed reactance of 5 kΩ: this element only reaches /);
  });
});

describe('monopole: review regressions (2026-11-30)', () => {
  const field = (key: string): any => def.fields.flatMap((f: any) => f.fields ?? [f]).find((f: any) => f.key === key);
  it('the 5/8 λ example is capacitive and gets a base coil (label said series capacitor)', () => {
    const ex = def.examples!.find((e) => e.id === 'five-eighths')!;
    expect(ex.label).toMatch(/capacitive: base coil/);
    const r = def.compute({ ...D, ...ex.state } as MonopoleState);
    expect(res(r, 'xin')).toBeLessThan(0);
    expect(res(r, 'lCoil')).toBeGreaterThan(0);
  });
  it('◎ h / ◎ f from an element outside the first-resonance window targets resonance (5/8 λ shrank to 0.12 λ)', () => {
    for (const key of ['h', 'f']) {
      const st: any = { ...D, ...def.examples!.find((e) => e.id === 'five-eighths')!.state };
      st.xin = res(def.compute(st), 'xin');
      field(key).onSolve({}, st);
      expect(st.xin).toBe(0);
      const r = def.compute(st);
      expect(res(r, 'shortening')).toBeGreaterThan(0.9);
    }
  });
  it('very small efficiencies keep significant figures', () => {
    const r = def.compute({ ...D, solveFor: 'xin', f: 7e6, h: (0.003 * C0) / 7e6, d: 1e-3, loading: 'base', qL: 100, rg: 2 });
    expect(r.results.find((x) => x.key === 'eff')!.display).not.toBe('0.00 %');
    expect(r.warnings.join(' ')).not.toMatch(/Only 0\.0 %/);
    expect(r.results.find((x) => x.key === 'eff')!.display).toMatch(/^0\.0+[1-9]\d* %$/);
  });
});

describe('monopole: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite values, clean text, errors explained', () => {
    let seed = 777;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const f = lu(1e5, 1e10);
      const st: any = {
        ...D,
        solveFor: pick(['h', 'f', 'xin'] as const),
        f,
        h: rnd() < 0.7 ? (C0 / f) * lu(0.003, 2) : lu(1e-4, 1e4),
        d: lu(1e-6, 1),
        xin: rnd() < 0.6 ? 0 : (rnd() - 0.5) * 400,
        loading: pick(['none', 'base'] as const),
        qL: lu(1, 1e5),
        rg: rnd() * 50,
        sigma: lu(1e4, 1e9),
        z0: lu(1, 1000),
        material: 'Custom',
      };
      const r = runCompute(def, st);
      const text = [r.error ?? '', r.summary ?? '', ...r.results.map((x) => x.display + (x.note ?? '')), ...r.warnings, ...r.notes].join(' ');
      expect(text).not.toMatch(/NaN|undefined|Infinity|\[object/);
      if (!r.ok) {
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y)).toBe(true);
    }
    expect(ok).toBeGreaterThan(100);
  });
});
