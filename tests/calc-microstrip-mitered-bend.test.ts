import { describe, expect, it } from 'vitest';
import { type BendState, def } from '@/calculators/microstrip-mitered-bend/def';
import { WH_LNEG, WH_M100, bendLC, bendS11, miterGeometry, optimumMiter } from '@/calculators/microstrip-mitered-bend/model';
import { microstripStatic } from '@/calculators/microstrip/model';
import { abs } from '@/calculators/wilkinson-power-divider/network';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const st = (p: Partial<BendState> = {}): BendState => ({ ...def.defaults(), ...p });
const run = (p: Partial<BendState>) => def.compute(st(p));

describe('mitered bend — published fit and its geometry', () => {
  // No worked numerical example was available from Douville & James; the fit and its limits were checked
  // against two secondary transcriptions (Wikipedia "Microstrip", Altium chamfered-routing notes), and the
  // bend circuits against the Qucs technical documentation and source (mscorner.cpp, msmbend.cpp).
  it('Douville & James 1978: M = 52 + 65·exp(−1.35 W/h) %, tending to 52 % for wide lines, 100 % at W/h ≈ 0.225', () => {
    expect(optimumMiter(1)).toBeCloseTo((52 + 65 * Math.exp(-1.35)) / 100, 14);
    expect(optimumMiter(20)).toBeCloseTo(0.52, 6);
    expect(optimumMiter(WH_M100)).toBeCloseTo(1, 12);
    expect(WH_M100).toBeCloseTo(0.2246, 4);
  });
  it('cut geometry: d = W√2, x = M·d, a = x√2, and the cut at M = 50 % meets the outer edges W from the corner', () => {
    const g = miterGeometry(3e-3, 0.5);
    expect(g.d).toBeCloseTo(3e-3 * Math.SQRT2, 15);
    expect(g.a).toBeCloseTo(3e-3, 15);
    expect(g.rest).toBeCloseTo(g.d / 2, 15);
  });
  it('Qucs bend equivalent circuits (eqs. 11.84–11.87) for W = 3 mm, h = 1.6 mm, εr = 4.4', () => {
    const un = bendLC(3e-3, 1.6e-3, 4.4, false);
    const mi = bendLC(3e-3, 1.6e-3, 4.4, true);
    // by hand: C = 3e-3·((10.35·4.4 + 2.5)·1.875 + (2.6·4.4 + 5.64)) pF
    expect(un.c).toBeCloseTo(3e-3 * ((10.35 * 4.4 + 2.5) * 1.875 + (2.6 * 4.4 + 5.64)) * 1e-12, 20);
    expect(rel(un.c, 3.21465e-13)).toBeLessThan(1e-12);
    expect(rel(un.l, 4.326888844974097e-11)).toBeLessThan(1e-12);
    expect(rel(mi.c, 2.12475e-13)).toBeLessThan(1e-12);
    expect(rel(mi.l, 1.61638933068237e-10)).toBeLessThan(1e-12);
  });
});

describe('mitered bend — Python references (scratch R4/ref.py: Z-matrix → S, H&J width)', () => {
  it('bend reflection and the 50 Ω width', () => {
    expect(abs(bendS11(bendLC(3e-3, 1.6e-3, 4.4, false), 50, 2.4e9))).toBeCloseTo(0.10753332735868962, 8);
    expect(abs(bendS11(bendLC(3e-3, 1.6e-3, 4.4, true), 50, 2.4e9))).toBeCloseTo(0.031526713610925274, 8);
    expect(rel(res(run({}), 'w'), 0.0030168603855359223)).toBeLessThan(1e-9);
  });
});

describe('mitered bend — solve-for', () => {
  it('W, H and Z₀ round trips to 1e-6', () => {
    for (const p of [{}, { h: 0.508e-3, er: 3.66, material: 'RO4350B' }, { z0: 75, h: 0.8e-3 }]) {
      const a = st({ ...p, solveFor: 'w' });
      expect(runCompute(def, a).ok).toBe(true);
      const b = st({ ...a, solveFor: 'z0', z0: 10 });
      expect(runCompute(def, b).ok).toBe(true);
      expect(rel(b.z0, p.z0 ?? 50)).toBeLessThan(1e-6);
      const c = st({ ...b, solveFor: 'h', h: 5e-3 });
      expect(runCompute(def, c).ok).toBe(true);
      expect(rel(c.h, a.h)).toBeLessThan(1e-6);
      expect(rel(microstripStatic(c.w, c.h, c.t, c.er).z0, p.z0 ?? 50)).toBeLessThan(1e-9);
    }
  });
});

describe('mitered bend — warnings and errors', () => {
  const has = (p: Partial<BendState>, re: RegExp) => run(p).warnings.some((w) => re.test(w)) || run(p).notes.some((w) => re.test(w));
  it('each limit triggers its warning or note', () => {
    expect(has({ z0: 120 }, /below 0.25, the lower limit/)).toBe(true);
    expect(has({ z0: 25 }, /above 2.75, the widest bend/)).toBe(true);
    expect(has({ er: 30, z0: 20, material: 'Custom' }, /above 25, the limit of the miter fit/)).toBe(true);
    expect(has({ er: 2.2, material: 'Custom' }, /below 2.5, the lowest permittivity/)).toBe(true);
    expect(has({ f: 20e9 }, /fitted for 0.2 ≤ W\/H ≤ 6/)).toBe(true);
    expect(has({ f: 30e9 }, /wavelengths thick/)).toBe(true);
    expect(has({ h: 0.635e-3, er: 9.9, material: 'Alumina 99.6 %' }, /inductance is negative/)).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
  it('errors (exact wording)', () => {
    expect(run({ z0: 150 }).error).toBe('This trace is too narrow for a miter: at W/H = 0.0872 the fit asks for a cut of 109.8 % of the diagonal, past the inner corner.');
    expect(run({ z0: 300 }).error).toBe('A line impedance of 300 Ω needs a trace width below 1 µm on this substrate.');
    expect(run({ solveFor: 'h', z0: 200, w: 10e-3 }).error).toBe('A line impedance of 200 Ω needs a substrate height above 20 mm with this trace.');
    expect(run({ solveFor: 'h', z0: 5, w: 1e-6 }).error).toBe('A line impedance of 5 Ω needs a substrate height below 1 µm with this trace.');
    expect(run({ solveFor: 'z0', w: 5e-3, h: 1e-6 }).error).toBe('This trace and substrate give a line impedance of 35.9 mΩ, outside the 1 to 300 Ω this page handles.');
    expect(def.compute({ ...st(), h: NaN }).error).toBe('Substrate height is not a number.');
  });
});

describe('mitered bend — review regressions', () => {
  it('ERROR-TEXT (review): negative fitted L thresholds are W/H 1.44 (unmitered) and 0.32 (50 % miter), each with a note', () => {
    expect(WH_LNEG.un).toBeCloseTo(1.4445, 3);
    expect(WH_LNEG.mi).toBeCloseTo(0.3199, 3);
    expect(bendLC(1.3e-3, 1e-3, 4.4, false).l).toBeLessThan(0);
    expect(bendLC(0.23e-3, 1e-3, 4.4, true).l).toBeLessThan(0);
    const r = run({ solveFor: 'z0', w: 0.3e-3, h: 1e-3 });
    expect(r.notes.some((n) => /unmitered bend’s fitted series inductance is negative here \(W\/H below 1.44\)/.test(n))).toBe(true);
    expect(r.notes.some((n) => /50 %-mitered bend’s fitted series inductance is negative here \(W\/H below 0.32\)/.test(n))).toBe(true);
    expect(run({}).notes.some((n) => /reflects less/.test(n))).toBe(false);
  });
  it('SPEC (review): the bend circuits are limited by f·h ≤ 12 MHz·m (qucsator), 7.5 GHz on 1.6 mm', () => {
    expect(run({ f: 7e9 }).warnings).toEqual([]);
    expect(run({ f: 8e9 }).warnings.some((w) => /f·H ≤ 12 MHz·m \(here f ≤ 7.5 GHz\)/.test(w))).toBe(true);
  });
});

describe('mitered bend — fuzz and examples', () => {
  it('330 random states through runCompute: no throw, finite, clean text', () => {
    const ok = fuzz(def, 330, 5, (s, rnd) => {
      if (rnd() < 0.6) {
        s.h = 0.1e-3 + 2e-3 * rnd();
        s.w = s.h * (0.3 + 4 * rnd());
        s.z0 = 25 + 70 * rnd();
        s.er = 2 + 10 * rnd();
      }
    });
    expect(ok).toBeGreaterThan(150);
  });
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, st(ex.state)).ok, ex.id).toBe(true);
  });
});
