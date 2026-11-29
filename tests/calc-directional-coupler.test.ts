import { describe, expect, it } from 'vitest';
import { type CouplerState, def } from '@/calculators/directional-coupler/def';
import { branchArms, branchResponse, coupledResponse, evenOddFor, pair } from '@/calculators/directional-coupler/model';
import { abs } from '@/calculators/wilkinson-power-divider/network';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const st = (p: Partial<CouplerState> = {}): CouplerState => ({ ...def.defaults(), ...p });
const run = (p: Partial<CouplerState>) => def.compute(st(p));

describe('coupler — published worked example', () => {
  it('Pozar, Microwave Engineering 4e, example 7.7: 20 dB, 50 Ω stripline, εr 2.2, b = 3.2 mm, 3 GHz → Z₀ₑ 55.28, Z₀ₒ 45.23 Ω, ℓ = 1.684 cm', () => {
    const r = runCompute(def, st(def.examples!.find((e) => e.id === 'pozar-7-7')!.state));
    expect(r.ok).toBe(true);
    expect(res(r, 'ze')).toBeCloseTo(55.28, 2);
    expect(res(r, 'zo')).toBeCloseTo(45.23, 2);
    expect(res(r, 'len')).toBeCloseTo(0.016847, 5);
    expect(res(r, 'cAct')).toBeCloseTo(-20, 6);
    expect(res(r, 'iso')).toBeGreaterThan(150); // homogeneous stripline: ideal isolation
  });
  it('Pozar §7.5: 3 dB branch-line — Z₀/√2 and Z₀ arms, −3.01 dB outputs 90° apart, port 4 isolated', () => {
    const { za, zb } = branchArms(50, Math.SQRT1_2);
    expect(za).toBeCloseTo(35.355, 3);
    expect(zb).toBeCloseTo(50, 9);
    const p = branchResponse(50, za, zb, 1);
    expect(abs(p.s11)).toBeLessThan(1e-12);
    expect(abs(p.s41)).toBeLessThan(1e-12);
    expect(p.s21.im).toBeCloseTo(-Math.SQRT1_2, 12); // −j/√2
    expect(p.s31.re).toBeCloseTo(-Math.SQRT1_2, 12); // −1/√2
  });
});

describe('coupler — Python references (scratch R4/ref.py: full 4-port nodal solution, Cohn K/K′)', () => {
  it('coupled-line response with unequal εeff matches the 4-port nodal solver', () => {
    const p = coupledResponse({ ze: 55.28, zo: 45.23, ee: 2.986, eo: 2.588 }, 50, 18.72e-3, 2.4e9);
    expect(abs(p.s11)).toBeCloseTo(0.0055758264447828745, 12);
    expect(abs(p.s21)).toBeCloseTo(0.9934512059061361, 12);
    expect(abs(p.s31)).toBeCloseTo(0.09967818365142027, 12);
    expect(abs(p.s41)).toBeCloseTo(0.05556861836554257, 12);
  });
  it('branch-line off f₀ and the Cohn stripline pair at the solved W, S', () => {
    const p = branchResponse(50, 50 / Math.SQRT2, 50, 1.1);
    expect(abs(p.s11)).toBeCloseTo(0.19190895694099053, 12);
    expect(abs(p.s31)).toBeCloseTo(0.7044493996584552, 12);
    expect(abs(p.s41)).toBeCloseTo(0.1800698254888943, 12);
    // Cohn 1955 exact, written with 30π; the page uses η₀/4 = 94.18 Ω
    const e = pair('sl', 0.8106 * 3.2e-3, 0.3065 * 3.2e-3, 3.2e-3, 0, 2.2);
    const k = 376.730313668 / 4 / (30 * Math.PI);
    expect(rel(e.ze, 55.31390859070953 * k)).toBeLessThan(1e-9);
    expect(rel(e.zo, 45.25714921661401 * k)).toBeLessThan(1e-9);
  });
});

describe('coupler — solve-for', () => {
  it('design → analysis → design round trip (W, S to 1e-6, C to 1e-9) on microstrip and stripline', () => {
    for (const p of [{}, { structure: 'sl' as const, b: 1.6e-3 }, { c: 10, er: 4.4, h: 1.6e-3, material: 'Custom' }, { c: 15, t: 0 }]) {
      const s = st({ ...p, solveFor: 'ws' });
      const r = runCompute(def, s);
      expect(r.ok, r.error).toBe(true);
      const w = s.w;
      const g = s.s;
      const a = st({ ...s, solveFor: 'c', c: 33 });
      expect(runCompute(def, a).ok).toBe(true);
      expect(Math.abs(a.c - (p.c ?? 20))).toBeLessThan(1e-9);
      const b = st({ ...a, solveFor: 'ws', w: 1e-3, s: 1e-3 });
      expect(runCompute(def, b).ok).toBe(true);
      expect(rel(b.w, w)).toBeLessThan(1e-6);
      expect(rel(b.s, g)).toBeLessThan(1e-6);
    }
  });
  it('design hits the Pozar even/odd targets exactly', () => {
    const r = run({ c: 12 });
    const t = evenOddFor(50, 12);
    expect(rel(res(r, 'ze'), t.ze)).toBeLessThan(1e-9);
    expect(rel(res(r, 'zo'), t.zo)).toBeLessThan(1e-9);
  });
});

describe('coupler — physics, warnings and errors', () => {
  it('microstrip directivity is finite and improves as the coupling tightens; stripline is ideal', () => {
    const d20 = res(run({ c: 20 }), 'dir');
    const d10 = res(run({ c: 10 }), 'dir');
    expect(d20).toBeGreaterThan(2);
    expect(d10).toBeGreaterThan(d20);
    expect(res(run({ structure: 'sl', c: 20 }), 'dir')).toBeGreaterThan(150);
  });
  it('coupling peaks at f₀ (λ/4) for the ideal stripline coupler', () => {
    const r = run({ structure: 'sl' });
    const d = r.details as any;
    const at = (f: number) => abs(coupledResponse(d.eo, 50, d.len, f).s31);
    expect(at(2.4e9)).toBeGreaterThan(at(2.2e9));
    expect(at(2.4e9)).toBeGreaterThan(at(2.6e9));
  });
  it('warnings: tight gap, poor directivity, mismatched analysed pair, branch arm beyond microstrip', () => {
    expect(run({ c: 6 }).warnings.some((w) => /finer than most PCB processes/.test(w))).toBe(true);
    expect(run({}).warnings.some((w) => /Directivity is only 5.1 dB/.test(w))).toBe(true);
    expect(run({ solveFor: 'c', w: 0.8e-3, s: 0.3e-3 }).warnings.some((w) => /is not the system’s 50 Ω/.test(w))).toBe(true);
    expect(run({ type: 'branch', c: 20 }).warnings[0]).toBe('Shunt arms: no microstrip width between 1 µm and 1 m gives 497.5 Ω. Use a thicker or lower-permittivity dielectric, or a coupling nearer 3 dB.');
    expect(run({ structure: 'sl', c: 20, b: 1.6e-3 }).warnings).toEqual([]);
    // regression (harness): Cohn's thickness correction steps at S = 5T; the design must say so, not claim 10 dB
    expect(run({ structure: 'sl', c: 10, f0: 1e9, er: 4.4, material: 'Custom' }).warnings[0]).toMatch(/^This coupling falls in the step .* couples 10.18 dB, not 10 dB/);
  });
  it('errors (exact wording)', () => {
    expect(run({ c: 3 }).error).toBe('A coupling of 3 dB needs a gap below 38.1 µm: edge-coupled lines cannot couple this tightly on this substrate.');
    expect(run({ z0: 300 }).error).toBe('No trace width gives a 300 Ω coupled pair on this substrate.');
    expect(run({ c: 60 }).error).toBe('A coupling of 60 dB needs a gap above 15.2 mm: the lines would hardly be coupled at all.');
    expect(run({ solveFor: 'c', structure: 'sl', s: 8e-3, w: 1e-3, b: 1.6e-3, t: 0 }).error).toBe('These traces couple too weakly for this page: the coupling would be 147.0 dB.');
    expect(run({ solveFor: 'c', s: 0.02, w: 1e-3 }).error).toBe('The gap (20 mm) is 26.2 times the substrate height, outside what the coupled-microstrip model covers.');
    expect(run({ solveFor: 'c', s: 1e-6, w: 0.1, h: 1e-5 }).error).toBe('The trace width (100 mm) is 10000 times the substrate height, outside what the coupled-microstrip model covers.');
    expect(run({ solveFor: 'c', structure: 'sl', s: 32e-3, w: 1e-3, b: 1.6e-3, t: 0 }).error).toBe('These traces couple too weakly for this page: the coupling would be immeasurably small.');
    expect(run({ structure: 'sl', b: 0.1e-3, t: 35e-6 }).error).toBe('The copper (35 µm) is too thick for the plane spacing (100 µm).');
    expect(def.compute({ ...st(), c: NaN }).error).toBe('Coupling is not a number.');
  });
});

describe('coupler — review regressions', () => {
  it('BUG (review): branch-line bandwidth is bisected, not a 0.002 grid (C = 2.3 dB, f₀ = 4.37 GHz)', () => {
    const r = run({ type: 'branch', c: 2.3, f0: 4.37e9 });
    const c = 10 ** (-2.3 / 20);
    const { za, zb } = branchArms(50, c);
    const ok = (x: number) => { const p = branchResponse(50, za, zb, x); return abs(p.s11) < 0.1 && abs(p.s41) < 0.1; };
    let a = 1;
    let b = 1.5;
    for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; }
    expect(rel(res(r, 'bw'), 2 * (a - 1) * 4.37e9)).toBeLessThan(1e-6);
  });
  it('BUG (review): an unprintable shunt arm writes 0 into the W_b box instead of leaving a stale width', () => {
    const s = st({ type: 'branch', c: 20, wb: 1e-3 });
    const r = runCompute(def, s);
    expect(r.ok).toBe(true);
    expect(s.wb).toBe(0);
  });
  it('SPEC (review): stripline analysis refuses widths and gaps outside the model range', () => {
    expect(run({ solveFor: 'c', structure: 'sl', b: 1.6e-3, t: 0, w: 50e-3, s: 1e-6 }).error).toBe('The trace width (50 mm) is 31.3 times the plane spacing, outside what the coupled-stripline model covers.');
    expect(run({ solveFor: 'c', structure: 'sl', b: 1.6e-3, t: 0, w: 1e-3, s: 0.5e-3 }).ok).toBe(true);
  });
});

describe('coupler — fuzz and examples', () => {
  it('320 random states through runCompute: no throw, finite, clean text', () => {
    const ok = fuzz(def, 320, 7, (s, rnd) => {
      if (rnd() < 0.6) {
        // realistic stack-ups so most states solve
        s.h = 0.2e-3 + 1.4e-3 * rnd();
        s.b = 2 * s.h;
        s.t = 35e-6 * rnd();
        s.c = 8 + 20 * rnd();
        s.z0 = 35 + 40 * rnd();
        s.w = s.h * (0.3 + 2 * rnd());
        s.s = s.h * (0.1 + 1.5 * rnd());
        s.f0 = 1e8 + 5e9 * rnd();
      }
    });
    expect(ok).toBeGreaterThan(150);
  });
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, st(ex.state)).ok, ex.id).toBe(true);
  });
});
