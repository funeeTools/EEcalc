import { describe, expect, it } from 'vitest';
import { def, type LoopState } from '@/calculators/loop-antenna/def';
import { MU0, calcLoop, ellipKE, mCircles, mParallel } from '@/calculators/loop-antenna/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults();

/** Independent Python re-implementation (scratch, not in the repo): inductances by numerical Neumann integrals
 *  (coaxial circles; parallel sides of squares), R_r from Balanis's 20π²(C/λ)⁴N² form, skin-effect loss. The
 *  self-inductance there is the mutual of the axis filament and a filament one conductor radius away, which
 *  differs from μ0a[ln(8a/b) − 2] by O((b/a)²): ≤ 0.3 % at a/b = 10. */
const PY: [Partial<LoopState>, number, { L: number; Rr: number; Rl: number }][] = [
  [{ shape: 'circle', size: 1, d: 22e-3, n: 1, prox: 0 }, 7.1e6, { L: 2.4490515e-6, Rr: 0.0060447628, Rl: 0.031598929 }],
  [{ shape: 'square', size: 0.6, d: 1e-3, n: 12, pitch: 5e-3, prox: 0 }, 1e6, { L: 0.00021503775, Rr: 7.1967033e-5, Rl: 2.3917098 }],
  [{ shape: 'circle', size: 0.3, d: 2e-3, n: 3, pitch: 6e-3, prox: 0.5 }, 7.1e6, { L: 6.3574683e-6, Rr: 0.00044066321, Rl: 0.4692441 }],
];

describe('loop: model against the independent Python reference', () => {
  it('inductance, radiation and loss resistance', () => {
    for (const [st, f, ref] of PY) {
      const s = { ...D, ...st } as LoopState;
      const o = calcLoop({ f, shape: s.shape, size: s.size, d: s.d, n: s.n, pitch: s.pitch, sigma: s.sigma, prox: s.prox });
      expect(o.lTot / ref.L).toBeCloseTo(1, 3);
      expect(o.rr / ref.Rr).toBeCloseTo(1, 7);
      expect(o.rLoss / ref.Rl).toBeCloseTo(1, 7);
    }
  });
  it('elliptic integrals and filament mutual inductances: known values and limits', () => {
    const { K, E } = ellipKE(Math.SQRT1_2); // K(1/√2) = 1.8540746773, E(1/√2) = 1.3506438810 (A&S table 17.1)
    expect(K).toBeCloseTo(1.8540746773, 9);
    expect(E).toBeCloseTo(1.350643881, 9);
    // close coaxial circles approach μ0·a·[ln(8a/z) − 2]
    expect(mCircles(1, 1e-4) / (MU0 * (Math.log(8e4) - 2))).toBeCloseTo(1, 6);
    // far apart, the dipole–dipole limit μ0πa⁴/(2z³)
    expect(mCircles(0.01, 1) / ((MU0 * Math.PI * 1e-8) / 2)).toBeCloseTo(1, 3);
    // the square-loop constant: 4[M(s, b) − M(s, s)] → (2μ0s/π)[ln(s/b) − 0.774]
    const s = 1;
    const b = 1e-5;
    expect((4 * (mParallel(s, b) - mParallel(s, s))) / (((2 * MU0 * s) / Math.PI) * (Math.log(s / b) - 0.77401))).toBeCloseTo(1, 4);
  });
});

describe('loop: Balanis small-loop example (f = 100 MHz, a = λ/25, b = 1e-4 λ, copper 5.7e7 S/m)', () => {
  // Balanis §5.2 example (values recalled, see NOTES): R_r ≈ 0.788 Ω, efficiency ≈ 42.8 % for one turn; with
  // 8 turns spaced 4e-4 λ and R_p/R0 = 0.38, ≈ 81.3 %. The page itself refuses the 8-turn loop (2 λ of
  // conductor), so the model is checked directly.
  const lam = 299792458 / 100e6;
  const base = { f: 100e6, shape: 'circle' as const, size: (2 * lam) / 25, d: 2e-4 * lam, pitch: 4e-4 * lam, sigma: 5.7e7 };
  it('single turn', () => {
    const o = calcLoop({ ...base, n: 1, prox: 0 });
    expect(o.rr).toBeCloseTo(0.788, 2);
    expect(o.rr / (o.rr + o.rLoss)).toBeCloseTo(0.428, 2);
  });
  it('eight turns with proximity factor 0.38', () => {
    const o = calcLoop({ ...base, n: 8, prox: 0.38 });
    expect(o.rr / (o.rr + o.rLoss)).toBeCloseTo(0.813, 2);
  });
});

describe('loop: physics and solve', () => {
  it('R_r grows with the fourth power of size and as N²; loss grows as N', () => {
    const at = (st: Partial<LoopState>) => def.compute({ ...D, ...st } as LoopState);
    expect(res(at({ size: 0.5 }), 'rr') * 16).toBeCloseTo(res(at({ size: 1 }), 'rr'), 12);
    const one = calcLoop({ f: 1e6, shape: 'circle', size: 0.5, d: 1e-3, n: 1, pitch: 3e-3, sigma: 5.8e7, prox: 0 });
    const four = calcLoop({ f: 1e6, shape: 'circle', size: 0.5, d: 1e-3, n: 4, pitch: 3e-3, sigma: 5.8e7, prox: 0 });
    expect(four.rr / one.rr).toBeCloseTo(16, 9);
    expect(four.rLoss / one.rLoss).toBeCloseTo(4, 9);
  });
  it('matched SWR-2 bandwidth is f/(√2 Q); capacitor voltage is √2·I·X_C', () => {
    const r = def.compute(D);
    const q = res(r, 'q');
    expect(res(r, 'bw2')).toBeCloseTo(D.f / (Math.SQRT2 * q), 6);
    expect(res(r, 'vcPk')).toBeCloseTo(Math.SQRT2 * res(r, 'iRms') * (1 / (2 * Math.PI * D.f * res(r, 'c'))), 6);
  });
  it('round trip C ↔ f', () => {
    for (const ex of def.examples!) {
      const st: any = { ...D, ...ex.state };
      runCompute(def, st);
      const { c, f } = st;
      st.solveFor = st.solveFor === 'c' ? 'f' : 'c';
      runCompute(def, st);
      expect(st.c / c).toBeCloseTo(1, 7);
      expect(st.f / f).toBeCloseTo(1, 7);
    }
  });
});

describe('loop: examples and warnings', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(D);
    for (const ex of def.examples!) expect(runCompute(def, { ...D, ...ex.state }).ok).toBe(true);
  });
  it('validity warnings and notes trigger', () => {
    const at = (st: Partial<LoopState>) => def.compute({ ...D, ...st } as LoopState);
    expect(at({ size: 2, f: 14.2e6 }).warnings.join(' ')).toMatch(/above λ\/10/);
    expect(at({}).warnings.join(' ')).not.toMatch(/above λ\/10/);
    expect(at({ f: 1e3, d: 1e-4, size: 1 }).warnings.join(' ')).toMatch(/Skin depth/);
    expect(at({ size: 0.1, d: 0.02 }).warnings.join(' ')).toMatch(/fat conductor/);
    expect(at({ n: 3, pitch: 0.07 }).notes.join(' ')).toMatch(/Proximity loss is ignored/);
    expect(at({ f: 1e6, size: 0.3 }).notes.join(' ')).toMatch(/Less than 1 %/);
  });
});

describe('loop: error messages (style guide §5b)', () => {
  const err = (st: Partial<LoopState>) => {
    const r = runCompute(def, { ...D, ...st });
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ size: 0 })).toBe('Diameter or side must be more than 0.');
    expect(err({ d: 0 })).toBe('Conductor diameter must be more than 0.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ solveFor: 'f', c: 0 })).toBe('Tuning capacitor must be more than 0.');
    expect(err({ sigma: 0 })).toBe('Conductivity must be more than 0.');
    expect(err({ n: 0 })).toBe('Turns must be a whole number of at least 1.');
    expect(err({ d: 0.3 })).toBe('The conductor diameter (300 mm) must be much smaller than the loop size (1 m).');
    expect(err({ n: 2, pitch: 0.01 })).toBe('The turn spacing (10 mm) cannot be less than the conductor diameter (22 mm).');
    expect(err({ f: 60e6 })).toBe('The loop is too large for 60 MHz: its conductor is 0.629 wavelengths long.');
  });
});

describe('loop: review regressions (2026-11-30)', () => {
  it('a too-small capacitor with f solved names the capacitor and the smallest usable value, not a frequency', () => {
    const r = runCompute(def, { ...D, solveFor: 'f', c: 1e-12 });
    expect(r.ok).toBe(false);
    expect(r.status?.text).toBe('NO SOLUTION');
    const m = r.error!.match(/^The tuning capacitor \(1 pF\) is too small for this loop: use at least (.+)\.$/);
    expect(m).not.toBeNull();
    // the suggested minimum is usable: it tunes the loop to exactly half a wavelength of conductor
    const st: any = { ...D, solveFor: 'f', c: 1.01 * Number(r.errorDetail!.join(' ').match(/at least ([\d.]+) pF/)![1]) * 1e-12 };
    expect(runCompute(def, st).ok).toBe(true);
  });
  it('the too-large-loop fix gives a diameter (or side), not a per-turn perimeter', () => {
    const r = runCompute(def, { ...D, f: 60e6 });
    const txt = (r.errorDetail ?? []).filter((x) => typeof x === 'string').join(' ');
    expect(txt).toMatch(/a diameter below 795\.2 mm with 1 turn/);
    expect(txt).toMatch(/self-resonance/);
    const sq = runCompute(def, { ...D, shape: 'square', f: 60e6 });
    expect((sq.errorDetail ?? []).join(' ')).toMatch(/a side below 624\.6 mm/);
  });
  it('the loop current is labelled rms', () => {
    expect(def.compute(D).results.find((x) => x.key === 'vcPk')!.note).toMatch(/A \(rms\)/);
  });
});

describe('loop: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite values, clean text, errors explained', () => {
    let seed = 4242;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const st: any = {
        ...D,
        solveFor: pick(['c', 'f'] as const),
        shape: pick(['circle', 'square'] as const),
        size: lu(1e-3, 100),
        f: lu(1, 1e10),
        d: lu(1e-5, 1),
        n: pick([1, 1, 2, 5, 20, 100]),
        pitch: lu(1e-5, 10),
        prox: rnd() * 10,
        sigma: lu(1e4, 1e9),
        c: lu(1e-15, 1e-3),
        qc: lu(1, 1e7),
        p: rnd() * 1e5,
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
    expect(ok).toBeGreaterThan(60);
  });
});
