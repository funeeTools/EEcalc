import { describe, expect, it } from 'vitest';
import { type BalunState, def } from '@/calculators/balun-transformer/def';
import { cascadeGamma, coax41Zin, designBandwidth, sections, tlZin } from '@/calculators/balun-transformer/model';
import { abs } from '@/calculators/wilkinson-power-divider/network';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const st = (p: Partial<BalunState> = {}): BalunState => ({ ...def.defaults(), ...p });
const run = (p: Partial<BalunState>) => def.compute(st(p));

describe('transformers — published worked examples (Pozar, Microwave Engineering 4e)', () => {
  it('example 5.6: 3-section binomial, 50 → 100 Ω, Γm = 0.05 → 54.5, 70.7, 91.7 Ω and about 70 % bandwidth', () => {
    const s = sections(50, 100, 3, 'binomial', 0.05).z;
    expect(s[0]).toBeCloseTo(54.5, 1);
    expect(s[1]).toBeCloseTo(70.71, 2);
    expect(s[2]).toBeCloseTo(91.7, 1);
    expect(designBandwidth(50, 100, 3, 'binomial', 0.05)).toBeCloseTo(0.70, 1);
  });
  it('example 5.7: 3-section Chebyshev, 50 → 100 Ω, Γm = 0.05 → about 57.5, 70.7, 87.0 Ω and 101 % bandwidth; Table 5.2 exact values within 0.2 %', () => {
    const s = sections(50, 100, 3, 'cheb', 0.05).z;
    expect(s[0]).toBeCloseTo(57.5, 0);
    expect(s[1]).toBeCloseTo(70.71, 2);
    expect(s[2]).toBeCloseTo(87.0, 0);
    expect(rel(s[0], 50 * 1.1475)).toBeLessThan(0.002);
    expect(rel(s[2], 50 * 1.7429)).toBeLessThan(0.002);
    expect(designBandwidth(50, 100, 3, 'cheb', 0.05)).toBeCloseTo(1.01, 2);
    // the exact cascade ripples to (almost exactly) Γm across the band
    const r = run(def.examples!.find((e) => e.id === 'pozar-cheb')!.state);
    expect(res(r, 'gMax')).toBeCloseTo(0.05, 3);
  });
  it('single λ/4 section: Z₁ = √(Z_S Z_L), perfect at f₀', () => {
    expect(sections(50, 100, 1, 'binomial', 0.1).z[0]).toBeCloseTo(70.7107, 4);
    expect(abs(cascadeGamma(50, 100, [Math.sqrt(5000)], 1))).toBeLessThan(1e-12);
  });
});

describe('transformers — Python references (scratch R4/ref.py)', () => {
  it('Chebyshev and binomial section impedances (independent cos-expansion, ln design)', () => {
    const c = sections(50, 100, 3, 'cheb', 0.05).z;
    expect(rel(c[0], 57.48067368437875)).toBeLessThan(1e-12);
    expect(rel(c[2], 86.98575850823443)).toBeLessThan(1e-12);
    expect(rel(sections(50, 100, 3, 'binomial', 0.05).z[2], 91.70040432046706)).toBeLessThan(1e-12);
    expect(designBandwidth(50, 100, 1, 'binomial', 0.1)).toBeCloseTo(0.36700168449596315, 12);
  });
  it('Ruthroff, Guanella and λ/2 coax input impedances from the line equations', () => {
    const r = tlZin('r14', 100, 1.0, 200, 0, 0);
    expect(r.re).toBeCloseTo(38.5075576467035, 10);
    expect(r.im).toBeCloseTo(6.278349871992114, 10);
    const rl = tlZin('r14', 100, 0.3, 200, 2 * Math.PI * 1e6, 10e-6);
    expect(rl.re).toBeCloseTo(30.34976449511268, 10);
    expect(rl.im).toBeCloseTo(23.717283257125537, 10);
    const g = tlZin('g14', 50, 0.8, 200, 0, 0);
    expect(g.re).toBeCloseTo(19.65563884118642, 10);
    expect(g.im).toBeCloseTo(-14.735443302425448, 10);
    const c = coax41Zin(75, Math.PI * 1.1, 300);
    expect(c.re).toBeCloseTo(68.16059397991526, 9);
    expect(c.im).toBeCloseTo(-15.651738547223639, 9);
  });
});

describe('baluns — physics', () => {
  it('TL transformers at low frequency: Z_L, Z_L/4, Z_L/4; the λ/2 balun gives Z_L/4 at f₀', () => {
    expect(tlZin('g11', 77, 1e-9, 50, 1, 0).re).toBeCloseTo(50, 6);
    expect(tlZin('g14', 77, 1e-9, 200, 1, 0).re).toBeCloseTo(50, 6);
    expect(tlZin('r14', 77, 1e-9, 200, 1, 0).re).toBeCloseTo(50, 6);
    expect(coax41Zin(93, Math.PI, 300).re).toBeCloseTo(75, 6);
  });
  it('optimum-line Guanella is frequency independent; Ruthroff falls off as the line gets long', () => {
    for (const th of [0.3, 1, 2.5]) expect(abs(tlZin('g14', 100, th, 200, 1, 0)) / 50).toBeCloseTo(1, 9);
    expect(Math.abs(tlZin('r14', 100, 2.5, 200, 1, 0).re - 50)).toBeGreaterThan(10);
  });
  it('Ruthroff default: band from the winding-inductance corner up to the line-length limit', () => {
    const r = run({});
    expect(res(r, 'fc')).toBeCloseTo(25 / (2 * Math.PI * 10e-6), 3);
    expect(res(r, 'bandLo')).toBeGreaterThan(res(r, 'fc'));
    expect(res(r, 'bandHi')).toBeGreaterThan(14.2e6);
  });
  it('sleeve: λ/4 over the filling, stub impedance 60/√εr·ln(D/d); wound: n = √(Z_L/Z_S)', () => {
    const r = run({ type: 'sleeve', f0: 145e6, dOut: 25e-3, dIn: 10.3e-3, erSl: 1 });
    expect(res(r, 'sleeveLen')).toBeCloseTo(299792458 / (4 * 145e6), 9);
    expect(res(r, 'zStub')).toBeCloseTo((376.730313668 / (2 * Math.PI)) * Math.log(25 / 10.3), 9);
    const w = run({ type: 'wound', zs: 50, zl: 450, np: 3, lp: 20e-6 });
    expect(res(w, 'n')).toBeCloseTo(3, 12);
    expect(res(w, 'ns')).toBe(9);
    expect(res(w, 'fc')).toBeCloseTo(25 / (2 * Math.PI * 20e-6), 3);
  });
  it('warnings: ratio off 1:4, non-optimum line, long line, rounded turns, tight sleeve, Chebyshev fallback, no transformer needed', () => {
    const has = (p: Partial<BalunState>, re: RegExp) => run(p).warnings.some((w) => re.test(w));
    expect(has({ zl: 150 }, /fixed at 1:4/)).toBe(true);
    expect(has({ zc: 50 }, /not the optimum 100 Ω/)).toBe(true);
    expect(has({ len: 3 }, /λ long at/)).toBe(true);
    expect(has({ type: 'wound', zs: 50, zl: 300, np: 2 }, /rounded to 5/)).toBe(true);
    expect(has({ type: 'sleeve', dOut: 12e-3, dIn: 10.3e-3 }, /tight sleeve/)).toBe(true);
    expect(has({ type: 'qw', zs: 50, zl: 60, nSec: 3, profile: 'cheb', rl: 20 }, /falls back to binomial/)).toBe(true);
    expect(has({ type: 'qw', zs: 50, zl: 60, nSec: 1, rl: 20 }, /already within the target/)).toBe(true);
    expect(has({ type: 'coax41', zs: 50, zl: 300 }, /divides the balanced load by 4/)).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
  it('errors (exact wording)', () => {
    expect(run({ type: 'sleeve', dOut: 5e-3, dIn: 10e-3 }).error).toBe('The sleeve inner diameter (5 mm) must be larger than the coax outer diameter (10 mm).');
    expect(def.compute({ ...st(), zl: NaN }).error).toBe('Load impedance is not a number.');
  });
});

describe('baluns — review regressions', () => {
  it('BUG (review): a band only a few MHz wide around f₀ is found (sleeve, 1.24 GHz, D/d 1.36, εr 1.44, 8 kΩ)', () => {
    const r = run({ type: 'sleeve', f0: 1.24e9, dOut: 13.6e-3, dIn: 10e-3, erSl: 1.44, zcmMin: 8000 });
    const zs = (376.730313668 / (2 * Math.PI * 1.2)) * Math.log(1.36);
    const expected = 1.24e9 * 2 * (1 - (2 / Math.PI) * Math.atan(8000 / zs));
    expect(expected).toBeGreaterThan(2.9e6);
    expect(expected).toBeLessThan(3.3e6);
    expect(rel(res(r, 'bw'), expected)).toBeLessThan(1e-6);
  });
  it('BUG (review): the λ/2 balun band edges are exact too (bisected from f₀)', () => {
    const r = run({ type: 'coax41', zs: 75, zl: 300, f0: 435e6, vf: 0.66, zc: 0, rl: 40 });
    const lim = 10 ** (-40 / 20);
    const g = (f: number) => { const z = coax41Zin(75, Math.PI * f / 435e6, 300); return Math.hypot(z.re - 75, z.im) / Math.hypot(z.re + 75, z.im); };
    const bw = res(r, 'bw');
    expect(bw).toBeGreaterThan(0);
    // the edges: just inside meets the target, just outside does not
    const lo = (r.details as any).band.lo;
    const hi = (r.details as any).band.hi;
    expect(g(lo * (1 + 1e-6))).toBeLessThanOrEqual(lim);
    expect(g(hi * (1 + 1e-6))).toBeGreaterThan(lim);
  });
});

describe('baluns — fuzz and examples', () => {
  it('320 random states through runCompute: no throw, finite, clean text; only the sleeve geometry is refused', () => {
    const ok = fuzz(def, 320, 99, (s, rnd) => {
      if (rnd() < 0.7) s.dIn = s.dOut / (1.1 + 3 * rnd());
    });
    expect(ok).toBeGreaterThan(280);
  });
  it('first example equals the defaults; every example and every type computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, st(ex.state)).ok, ex.id).toBe(true);
    for (const type of ['qw', 'g11', 'g14', 'r14', 'coax41', 'sleeve', 'wound'] as const) expect(runCompute(def, st({ type })).ok, type).toBe(true);
  });
});
