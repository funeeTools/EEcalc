import { describe, expect, it } from 'vitest';
import { def, type SkinState } from '@/calculators/skin-effect/def';
import { dowell, freqForDepth, jProfile, layerRatio, shareWithin, skinDepth, wireRatioAnnulus, wireRatioSeries, wireZRatio } from '@/calculators/skin-effect/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<SkinState>) => def.compute({ ...def.defaults(), ...p } as SkinState);
const TR: Partial<SkinState> = { conductor: 'trace', f: 1e9, tc: 25 };
const CU = 1 / 58e6;

describe('skin effect — published values', () => {
  it('Ramo, Whinnery & Van Duzer §3.16: copper δ = 66.1 µm at 1 MHz, 8.53 mm at 60 Hz, 2.09 µm at 1 GHz', () => {
    expect(res(run({}), 'delta')).toBeCloseTo(66.085e-6, 8);
    expect(res(run({ f: 60 }), 'delta')).toBeCloseTo(8.532e-3, 5);
    expect(skinDepth(CU, 1e9)).toBeCloseTo(2.0898e-6, 9);
  });
  it('Terman, Radio Engineers’ Handbook, round-wire table (x = √2·a/δ): R/R₀ = 1.005, 1.078, 2.043, 3.799 at x = 1, 2, 5, 10', () => {
    for (const [x, v] of [[1, 1.005], [2, 1.078], [5, 2.043], [10, 3.799]]) expect(wireZRatio(x / Math.SQRT2).re).toBeCloseTo(v, 3);
  });
  it('internal inductance of a round wire tends to μ₀/8π = 50 nH/m at low frequency (RWV §5.12)', () => {
    const r = run({ f: 1, gauge: 'custom', d: 1e-3 });
    expect(res(r, 'lInt')).toBeCloseTo(5e-8, 12);
  });
  it('Dowell 1966: F(Δ) = Δ(sinh 2Δ + sin 2Δ)/(cosh 2Δ − cos 2Δ) → F(1) = 1.08564, small-Δ series 1 + 4Δ⁴/45', () => {
    expect(dowell(1)).toBeCloseTo(1.0856357047503278, 13);
    expect(dowell(0.2)).toBeCloseTo(1 + (4 * 0.2 ** 4) / 45, 6);
    expect(dowell(25)).toBeCloseTo(25, 10);
  });
  it('Pozar, Microwave Engineering: copper surface resistance R_s = 0.026 Ω at 10 GHz', () => {
    expect(res(run({ f: 10e9 }), 'rs')).toBeCloseTo(0.0261, 4);
  });
  it('99 % of the current lies within 4.605 δ (−ln 0.01)', () => {
    const r = run({ conductor: 'trace', solveFor: 'x', p: 99, f: 1e9 });
    expect(res(r, 'x') / res(r, 'delta')).toBeCloseTo(-Math.log(0.01), 10);
  });
  it('half-space shares: 63.2 % of |J| and 86.5 % of the loss within one skin depth', () => {
    expect(shareWithin(1, 1, 'current')).toBeCloseTo(1 - Math.exp(-1), 15);
    expect(shareWithin(1, 1, 'loss')).toBeCloseTo(1 - Math.exp(-2), 15);
  });
});

describe('skin effect — independent Python reference (Kelvin functions, 90-digit series)', () => {
  it('exact round-wire R_ac/R_dc at a/δ = 0.5, 2, 5, 29.99, 30.01 (series ↔ asymptotic crossover), 39.9', () => {
    const ref: [number, number][] = [[0.5, 1.0013007285557947], [2, 1.2646429062732134], [5, 2.76810760073429], [29.99, 15.24812362595517], [30.01, 15.258121547541894], [39.9, 20.202348612754555]];
    for (const [x, v] of ref) expect(Math.abs(wireZRatio(x).re / v - 1), `a/δ = ${x}`).toBeLessThan(1e-11);
  });
  it('trace example: 1 oz microstrip at 1 GHz, 25 °C: 90.65 % within 5 µm, R_ac/R_dc 16.486 (layer)', () => {
    const r = run({ ...TR, x: 5e-6 });
    expect(res(r, 'p')).toBeCloseTo(100 * (1 - Math.exp(-5e-6 / skinDepth(CU * (1 + 0.00393 * 5), 1e9))), 10);
    expect(res(r, 'ratio')).toBeCloseTo(34.79e-6 / skinDepth(CU * (1 + 0.00393 * 5), 1e9), 10);
  });
});

describe('skin effect — solve round trips', () => {
  const starts: Partial<SkinState>[] = [
    {},
    { material: 'steel', rho20: 1 / 7e6, alpha: 0, mur: 100, f: 50e3, gauge: '12', d: 2.0525e-3 },
    { ...TR },
    { ...TR, ret: 'both', model: 'dowell', shareOf: 'loss', f: 3e8, x: 2e-6, t: 70e-6 },
    { ...TR, ret: 'none', w: 0.1e-3, f: 2e7, x: 10e-6 },
  ];
  for (const [n, p] of starts.entries())
    it(`start ${n}: every solve option of the conductor gives back the analysed state to 1e-6`, () => {
      const st: any = { ...def.defaults(), ...p, solveFor: 'delta' };
      expect(runCompute(def, st).ok).toBe(true);
      const opts = def.solve!.options.filter((o) => st.conductor === 'trace' || !['x', 'fShare'].includes(o.key));
      for (const o of opts) {
        const s2 = structuredClone(st);
        s2.solveFor = o.key;
        const r = runCompute(def, s2);
        expect(r.ok, `${o.key}: ${r.error}`).toBe(true);
        for (const k of ['f', 'delta', 'ratio', ...(st.conductor === 'trace' ? ['x', 'p'] : [])]) expect(Math.abs(s2[k] - st[k]) / Math.abs(st[k]), `${o.key}: ${k}`).toBeLessThan(1e-6);
      }
    });
});

describe('skin effect — physics sanity', () => {
  it('δ ∝ 1/√(f μr), frequency and depth are exact inverses', () => {
    expect(skinDepth(CU, 4e6) / skinDepth(CU, 1e6)).toBeCloseTo(0.5, 14);
    expect(skinDepth(CU, 1e6, 100) / skinDepth(CU, 1e6)).toBeCloseTo(0.1, 14);
    expect(freqForDepth(CU, skinDepth(CU, 123e6))).toBeCloseTo(123e6, 3);
  });
  it('round wire: ratio → 1 + x⁴/48 for a thin wire and → the large-wire series for a thick one; annulus is close for a ≫ δ', () => {
    expect(wireZRatio(0.1).re - 1).toBeCloseTo(0.1 ** 4 / 48, 10);
    expect(Math.abs(wireZRatio(200).re / wireRatioSeries(200) - 1)).toBeLessThan(1e-7);
    expect(Math.abs(wireRatioAnnulus(500) / wireZRatio(500).re - 1)).toBeLessThan(0.01);
    expect(wireZRatio(1e6).re).toBeCloseTo(5e5 + 0.25, 3);
  });
  it('trace: uniform layer and Dowell agree at both ends and differ most (8.56 %) at Δ = 1', () => {
    const t = 35e-6;
    expect(layerRatio(1e-3, t, t, 'one')).toBe(1);
    expect(dowell(1) - 1).toBeCloseTo(0.0856, 4);
    expect(dowell(40) / layerRatio(1e-3, t, t / 40, 'one')).toBeCloseTo(1, 10);
  });
  it('1-D current profile: equals the exponential deep in a thick slab, flatter in a thin one', () => {
    const p = jProfile(2e-6, 100e-6, 2e-6, 'one');
    expect(p.slab).toBeCloseTo(p.thick, 9);
    const q = jProfile(10e-6, 20e-6, 30e-6, 'both');
    expect(q.slab).toBeGreaterThan(q.thick);
  });
});

describe('skin effect — warnings and notes', () => {
  const has = (r: CalcReport, re: RegExp) => [...r.warnings, ...r.notes].some((w) => re.test(w));
  it('each validity check fires', () => {
    expect(has(run({ material: 'ni', rho20: 6.93e-8, alpha: 0.0056, mur: 100 }), /ferromagnetic/)).toBe(true);
    expect(has(run({ rho20: 1e-3, f: 1e12 }), /not a good conductor/)).toBe(true);
    expect(has(run({ f: 200e9 }), /Above about 100 GHz/)).toBe(true);
    expect(has(run({ f: 0.5 }), /effectively DC/)).toBe(true);
    expect(has(run({ f: 1e3 }), /radius is smaller than the skin depth/)).toBe(true);
    expect(has(run({ material: 'ss304', rho20: 72e-8, alpha: 0, tc: 80 }), /No tempco is given/)).toBe(true);
    expect(has(run({ ...TR, f: 1e7 }), /only .* skin depths thick/)).toBe(true);
    expect(has(run({ ...TR, w: 10e-6, f: 1e8, ret: 'one' }), /skin depths wide/)).toBe(true);
    expect(has(run({ ...TR, tc: -60 }), /outside its range/)).toBe(true);
    expect(has(run({ ...TR, x: 50e-6 }), /deeper than the copper/)).toBe(true);
    expect(has(run({ ...TR, f: 5e9 }), /roughness/)).toBe(true);
  });
});

describe('skin effect — errors (§5b)', () => {
  const err = (p: Record<string, unknown>) => run(p as Partial<SkinState>).error;
  const T = { conductor: 'trace' };
  it('input errors', () => {
    expect(err({ conductor: 'x' })).toBe('Unknown conductor choice “x”.');
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ solveFor: 'x' })).toBe('Unknown solve-for choice “x” for a round wire.');
    expect(err({ ...T, ret: 'x' })).toBe('Unknown return-path choice “x”.');
    expect(err({ ...T, model: 'x' })).toBe('Unknown R_ac model “x”.');
    expect(err({ ...T, shareOf: 'x' })).toBe('Unknown share choice “x”.');
    expect(err({ rho20: 0 })).toBe('Resistivity at 20 °C must be more than 0.');
    expect(err({ alpha: -1e-3 })).toBe('Tempco at 20 °C cannot be negative.');
    expect(err({ mur: 0.5 })).toBe('Relative permeability (0.5) cannot be less than 1.');
    expect(err({ d: 0 })).toBe('Wire diameter must be more than 0.');
    expect(err({ len: -1 })).toBe('Wire length cannot be negative.');
    expect(err({ ...T, t: 0 })).toBe('Copper thickness must be more than 0.');
    expect(err({ ...T, w: 0 })).toBe('Trace width must be more than 0.');
    expect(err({ tc: -200, alpha: 0.006 })).toBe('The temperature (−200 °C) is below −146.7 °C, where the linear resistivity law reaches zero.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ solveFor: 'fDelta', delta: 0 })).toBe('The skin-depth target must be more than 0.');
    expect(err({ solveFor: 'fRatio', ratio: 1 })).toBe('The AC/DC resistance target must be more than 1.');
    expect(err({ ...T, x: 0 })).toBe('Depth from surface must be more than 0.');
    expect(err({ ...T, solveFor: 'x', p: 100 })).toBe('The share target must be less than 100 %.');
    expect(err({ ...T, solveFor: 'fShare', p: 0 })).toBe('The share target must be more than 0 %.');
  });
  it('no-solution outcomes', () => {
    expect(err({ solveFor: 'fDelta', delta: 1e-12 })).toBe('The skin depth of 1 pm would need a frequency of more than 10 THz.');
    expect(err({ solveFor: 'fDelta', delta: 1e3 })).toBe('The skin depth of 1 km would need a frequency of less than 1 mHz.');
    expect(err({ solveFor: 'fRatio', ratio: 1e9 })).toBe('The AC/DC resistance of 1000000000 would need a frequency of more than 10 THz.');
    expect(err({ ...T, solveFor: 'x', p: 99.9999, f: 1 })).toBe('A share of 99.9999 % would need a depth of more than 10 mm.');
    expect(err({ ...T, solveFor: 'x', p: 1e-6, f: 1e12 })).toBe('A share of < 0.0001 % would need a depth of less than 10 nm.');
    expect(err({ ...T, solveFor: 'fShare', p: 99.99, x: 1e-8 })).toBe('The share of 99.99 % within 10 nm would need a frequency of more than 10 THz.');
  });
});

describe('skin effect — examples, mode switches and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('regression (old wire page): a ratio solved at 1 Hz feeds back as a target; ◎ on a ratio of 1 starts from 2', () => {
    const st: any = { ...def.defaults(), f: 1 };
    runCompute(def, st);
    expect(st.ratio).toBeGreaterThan(1);
    st.solveFor = 'fRatio';
    const r = runCompute(def, st);
    expect(r.ok).toBe(true);
    expect(st.f).toBeCloseTo(1, 4);
    const lo: any = { ...def.defaults(), f: 1e-3 };
    runCompute(def, lo);
    const ratioField = (def.fields[2] as any).fields.find((f: any) => f.key === 'ratio');
    ratioField.onUnsolve(lo, lo);
    expect([lo.solveFor, lo.ratio]).toEqual(['fRatio', 2]);
  });
  it('regression (old wire page): large ratios print without e-notation', () => {
    const r = run({ gauge: 'custom', d: 25e-3, f: 1e12 });
    for (const k of ['ratio', 'aOverDelta', 'annulus', 'series']) expect(r.results.find((x) => x.key === k)!.display).not.toMatch(/e[+-]/);
  });
  it('review: ◎ on x after an analysis share of 100 % (nickel, loss, 1 GHz, x 5 µm) reseeds 90 % instead of an error', () => {
    const st: any = { ...def.defaults(), conductor: 'trace', material: 'ni', rho20: 6.93e-8, alpha: 0.0056, mur: 100, shareOf: 'loss', f: 1e9, x: 5e-6 };
    runCompute(def, st);
    expect(st.p).toBeGreaterThan(99.9999);
    const xf = (def.fields[2] as any).fields.find((f: any) => f.key === 'x');
    xf.onSolve(st, st);
    expect([st.solveFor, st.p]).toEqual(['x', 90]);
    expect(runCompute(def, st).ok).toBe(true);
  });
  it('switching the conductor returns to the analysis (targets do not carry over)', () => {
    const st: any = { ...def.defaults(), solveFor: 'fRatio', ratio: 2 };
    const f = def.fields[0] as any;
    f.fields[0].apply('trace', st, st);
    expect(st.solveFor).toBe('delta');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 21, (st, rnd) => {
      st.f = 10 ** (-1 + 12 * rnd());
      st.x = 10 ** (-7.5 + 4 * rnd());
      st.delta = 10 ** (-8 + 5 * rnd());
      st.ratio = 1 + 10 ** (-3 + 4 * rnd());
      st.p = 1 + 98 * rnd();
      st.tc = -40 + 200 * rnd();
    });
    expect(ok).toBeGreaterThan(250);
    const r = rng(9);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
  it('computes well under 50 ms', () => {
    run({ solveFor: 'fRatio', ratio: 3 });
    const t0 = performance.now();
    for (let k = 0; k < 10; k++) run({ solveFor: 'fRatio', ratio: 3 + k });
    expect((performance.now() - t0) / 10).toBeLessThan(50);
  });
});
