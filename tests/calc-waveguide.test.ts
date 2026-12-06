import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { def, type WaveguideState } from '@/calculators/waveguide/def';
import { besselZero, circModeCount, lowestModes, rectModeCount } from '@/calculators/waveguide/model';

const run = (p: Partial<WaveguideState>) => def.compute({ ...def.defaults(), ...p } as WaveguideState);
const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const det = (r: CalcReport) => r.details as any;
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);
const NP = 20 / Math.LN10;
const BAD = /NaN|undefined|Infinity|\[object/;

describe('waveguide — published worked examples', () => {
  it('Pozar ex. 3.1: PTFE-filled 1.07 × 0.43 cm K-band guide — first cutoffs, α_d and α_c (copper 5.8e7 S/m) at 15 GHz', () => {
    const r = run(def.examples!.find((e) => e.id === 'pozar-3-1')!.state);
    expect(r.ok).toBe(true);
    const low = det(r).lowest as { name: string; fc: number }[];
    // Pozar (c = 3e8): TE10 9.72, TE20 19.44, TE01 24.19, TE11/TM11 26.06, TE30 29.16 GHz
    const k = 299792458 / 3e8;
    expect(low.slice(0, 6).map((x) => x.name)).toEqual(['TE₁₀', 'TE₂₀', 'TE₀₁', 'TE₁₁', 'TM₁₁', 'TE₃₀']);
    expect((low[0].fc / 1e9 / k)).toBeCloseTo(9.72, 2);
    expect((low[1].fc / 1e9 / k)).toBeCloseTo(19.44, 1);
    expect((low[2].fc / 1e9 / k)).toBeCloseTo(24.19, 1);
    expect((low[5].fc / 1e9 / k)).toBeCloseTo(29.16, 1);
    // α_d = 0.119 Np/m = 1.03 dB/m; α_c = 0.050 Np/m = 0.434 dB/m
    expect(res(r, 'alphaD') / NP).toBeCloseTo(0.119, 3);
    expect(res(r, 'alphaC') / NP).toBeCloseTo(0.05, 3);
    expect(res(r, 'beta')).toBeCloseTo(345.1, 0);
  });

  it('Pozar ex. 3.2: PTFE-filled round guide a = 0.5 cm — TE11 12.2 GHz, TM01 15.9 GHz, single mode at 14 GHz', () => {
    const r = run(def.examples!.find((e) => e.id === 'pozar-3-2')!.state);
    expect(r.ok).toBe(true);
    expect(res(r, 'fcTE11') / 1e9).toBeCloseTo(12.18, 2);
    expect(res(r, 'fcTM01') / 1e9).toBeCloseTo(15.91, 2);
    expect(res(r, 'nModes')).toBe(1);
    expect(res(r, "beta")).toBeCloseTo(208.5, 0);
    // α_d = k² tanδ / 2β = 0.172 Np/m; α_c (eq. 3.133, gold) ≈ 0.067 Np/m
    expect(res(r, 'alphaD') / NP).toBeCloseTo(0.172, 3);
    expect(res(r, 'alphaC') / NP).toBeCloseTo(0.0671, 3);
  });

  it('A&S Table 9.5 / Pozar Tables 3.4–3.5 Bessel zeros', () => {
    const tab: [('TE' | 'TM'), number, number, number][] = [
      ['TE', 1, 1, 1.841183781], ['TM', 0, 1, 2.404825558], ['TE', 2, 1, 3.054236928], ['TE', 0, 1, 3.831705970], ['TM', 1, 1, 3.831705970],
      ['TE', 3, 1, 4.201188941], ['TM', 2, 1, 5.135622302], ['TE', 4, 1, 5.317553126], ['TE', 1, 2, 5.331442774], ['TM', 0, 2, 5.520078110],
      ['TM', 0, 3, 8.653727913], ['TE', 0, 2, 7.015586670], ['TM', 3, 1, 6.380161896], ['TE', 5, 1, 6.415616376],
    ];
    for (const [t, n, m, v] of tab) expect(besselZero(t, n, m), `${t}${n}${m}`).toBeCloseTo(v, 8);
  });

  it('WR-90 TE10 at 10 GHz, copper, air: textbook numbers', () => {
    const r = run({});
    expect(res(r, 'fc') / 1e9).toBeCloseTo(6.557, 3);
    expect(res(r, 'lg') * 1e3).toBeCloseTo(39.71, 2);
    expect(res(r, "zw")).toBeCloseTo(499.0, 0);
    // matched TE10 rating at 3 MV/m: a·b·E²/(4 Z_TE) ≈ 1.05 MW
    expect(res(r, 'pmax') / 1e6).toBeCloseTo(1.046, 2);
    expect(r.status?.text).toBe('SINGLE MODE');
  });
});

describe('waveguide — independent Python re-implementation (field integration, scanned Bessel zeros)', () => {
  it('reference values', () => {
    // py/wg_ref.py: conductor loss from the wall integral of |H_tan|² over the Poynting flux
    expect(res(run({}), 'alphaC')).toBeCloseTo(0.10826407407686836, 11);
    const te01 = run(def.examples!.find((e) => e.id === 'te01')!.state);
    expect(res(te01, 'alphaC') * 100).toBeCloseTo(7.343774050015971, 9);
    const p32 = run(def.examples!.find((e) => e.id === 'pozar-3-2')!.state);
    expect(res(p32, 'alphaC')).toBeCloseTo(0.582717497896581, 10);
    // exact mode counts (brute-force zero enumeration in Python)
    expect(circModeCount(10)).toMatchObject({ te: 16, tm: 12 });
    expect(circModeCount(50)).toMatchObject({ te: 332, tm: 310 });
    expect(rectModeCount(22.86e-3, 10.16e-3, 1, 16e9)).toMatchObject({ te: 3, tm: 0 });
  });

  it('a large pipe: exact count tends to Weyl’s (ka)²/2 field patterns; counts agree with the sorted mode list', () => {
    const c = circModeCount(1000);
    expect(Math.abs(c.patterns / 5e5 - 1)).toBeLessThan(0.01);
    const low = lowestModes('circ', { a: 1 }, 1, 16);
    for (let i = 0; i < 15; i++) {
      const x = 0.5 * (low[i].p! + low[i + 1].p!);
      if (low[i + 1].p! - low[i].p! < 1e-9) continue;
      expect(circModeCount(x).total, `x = ${x}`).toBe(i + 1);
    }
  });
});

describe('waveguide — solve round trips', () => {
  const shapes: Partial<WaveguideState>[] = [
    { shape: 'rect', wr: 'Custom', a: 19.3e-3, b: 8.1e-3, m: 2, n: 1, mode: 'TM', f: 30e9, er: 2.2, fill: 'Custom' },
    { shape: 'rect', wr: 'Custom', a: 30e-3, b: 12e-3, m: 1, n: 0, mode: 'TE', f: 7e9 },
    { shape: 'circ', rad: 7.1e-3, cn: 2, cm: 1, mode: 'TE', f: 25e9 },
    { shape: 'circ', rad: 13.5e-3, cn: 0, cm: 1, mode: 'TM', f: 9.4e9 },
  ];
  for (const base of shapes) {
    it(`${base.shape} ${base.mode}${base.m ?? base.cn}${base.n ?? base.cm}: size ← f_c, f ← λg, size ← λg`, () => {
      const a0 = run({ ...base, solveFor: 'fc' });
      expect(a0.ok).toBe(true);
      const fc = res(a0, 'fc');
      const lg = res(a0, 'lg');
      const sk = base.shape === 'rect' ? 'a' : 'rad';
      const size = (base as any)[sk];
      const r1 = run({ ...base, solveFor: 'size', fc, [sk]: size * 2 });
      expect(rel(res(r1, sk), size)).toBeLessThan(1e-9);
      expect(rel(res(r1, 'lg'), lg)).toBeLessThan(1e-9);
      const r2 = run({ ...base, solveFor: 'f', lg, f: 1e9 });
      expect(rel(res(r2, 'f'), base.f!)).toBeLessThan(1e-9);
      expect(rel(res(r2, 'fc'), fc)).toBeLessThan(1e-9);
      const r3 = run({ ...base, solveFor: 'sizeLg', lg, [sk]: size / 3 });
      expect(rel(res(r3, sk), size)).toBeLessThan(1e-9);
      expect(rel(res(r3, 'fc'), fc)).toBeLessThan(1e-9);
    });
  }

  it('a solved size typed exactly at the field limit survives its own inverse', () => {
    const fcMin = run({ wr: 'Custom', a: 10, b: 1 }).results.find((x) => x.key === 'fc')!.value as number;
    const st = { ...def.defaults(), wr: 'Custom', solveFor: 'size', b: 1, fc: fcMin * (1 + 1e-12) } as any;
    const r = runCompute(def, st);
    expect(r.ok).toBe(true);
    expect(st.a).toBeLessThanOrEqual(10);
  });
});

describe('waveguide — errors (style guide §5b)', () => {
  const cases: [Partial<WaveguideState>, string][] = [
    [{ f: NaN }, 'Frequency is not a number.'],
    [{ a: 0, wr: 'Custom' }, 'Broad wall must be more than 0.'],
    [{ b: 0, wr: 'Custom' }, 'Narrow wall must be more than 0.'],
    [{ shape: 'circ', rad: 0 }, 'Inner radius must be more than 0.'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ er: 0.5, fill: 'Custom' }, 'Permittivity (0.5) cannot be less than 1.'],
    [{ tanD: -1, fill: 'Custom' }, 'Loss tangent cannot be negative.'],
    [{ sigma: 0, metal: 'Custom' }, 'Conductivity must be more than 0.'],
    [{ len: -1 }, 'Guide length cannot be negative.'],
    [{ ebd: 0 }, 'Breakdown E must be more than 0.'],
    [{ m: 0, n: 0 }, 'There is no TE₀₀ mode.'],
    [{ mode: 'TM', m: 1, n: 0 }, 'There is no TM₁₀ mode.'],
    [{ m: 1.5 }, 'Mode indices must be whole numbers from 0 up.'],
    [{ shape: 'circ', cm: 0 }, 'Mode indices must be whole numbers: 0 to 10 around and 1 to 10 radially.'],
    [{ solveFor: 'size', fc: 0 }, 'Cutoff frequency must be more than 0.'],
    [{ solveFor: 'f', lg: 0 }, 'Guide wavelength must be more than 0.'],
    [{ solveFor: 'size', m: 0, n: 1 }, 'The broad wall cannot be solved for TE₀₁: this mode has no variation across it.'],
    [{ solveFor: 'size', m: 1, n: 1, fc: 10e9 }, 'The target cutoff (10 GHz) is below what the narrow wall alone gives TE₁₁ (14.75 GHz).'],
    [{ solveFor: 'sizeLg', m: 1, n: 1, lg: 40e-3 }, 'The cutoff this guide wavelength needs (6.62 GHz) is below what the narrow wall alone gives TE₁₁ (14.75 GHz).'],
    [{ solveFor: 'sizeLg', lg: 20e-3 }, 'The target guide wavelength (20 mm) must be longer than the wavelength in the filling (29.98 mm).'],
    [{ shape: 'circ', solveFor: 'sizeLg', lg: 20e-3 }, 'The target guide wavelength (20 mm) must be longer than the wavelength in the filling (29.98 mm).'],
    [{ solveFor: 'size', fc: 1e6 }, 'The target cutoff (1 MHz) would need a broad wall of 149.9 m, outside the range this calculator accepts (100 µm to 10 m).'],
    [{ shape: 'circ', solveFor: 'size', fc: 1e5 }, 'The target cutoff (100 kHz) would need an inner radius of 878.5 m, outside the range this calculator accepts (50 µm to 5 m).'],
    [{ solveFor: 'f', lg: 1e-6 }, 'The target guide wavelength (1 µm) would need a frequency of 299.8 THz, outside the range this calculator accepts (1 MHz to 3 THz).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('waveguide — physics sanity and warnings', () => {
  it('β → k far above cutoff; decay → k_c far below; λg → ∞ at cutoff without NaN', () => {
    const hi = run({ f: 1e12 });
    expect(res(hi, 'beta') / ((2 * Math.PI * 1e12) / 299792458)).toBeCloseTo(1, 4);
    const lo = run({ f: 1e6 });
    expect(det(lo).alphaEv / (Math.PI / (0.9 * 0.0254))).toBeCloseTo(1, 6);
    const fc = det(run({})).fc;
    for (const f of [fc, fc * (1 + 2e-16), fc * (1 - 2e-16)]) {
      const r = run({ f });
      expect(r.ok).toBe(true);
      for (const it of r.results) expect(it.display, it.key).not.toMatch(BAD);
    }
  });

  it('TE10 conductor loss has a minimum above cutoff; TE01 loss keeps falling with f', () => {
    const l = [7, 8, 10, 13, 16, 20].map((g) => res(run({ f: g * 1e9 }), 'alphaC'));
    expect(l[0]).toBeGreaterThan(l[2]);
    expect(l[5]).toBeGreaterThan(l[3]);
    const t = [40, 60, 100, 200].map((g) => res(run({ shape: 'circ', rad: 6e-3, cn: 0, cm: 1, f: g * 1e9 }), 'alphaC'));
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeLessThan(t[i - 1]);
  });

  it('a square guide has no single-mode band and the multimode warning says to make a ≠ b', () => {
    const r = run({ wr: 'Custom', a: 20e-3, b: 20e-3, f: 9e9 });
    expect(r.results.find((x) => x.key === 'smBand')!.display).toBe('none');
    expect(r.warnings.join(' ')).toMatch(/square guide.*make the broad wall differ/);
  });

  it('each validity warning fires', () => {
    const w = (p: Partial<WaveguideState>) => run(p).warnings.join(' | ');
    expect(w({ f: 5e9 })).toMatch(/TE₁₀ is cut off at 5 GHz/);
    expect(w({ f: 6.7e9 })).toMatch(/only 2\.\d+ % above the TE₁₀ cutoff/);
    expect(w({ f: 16e9 })).toMatch(/3 modes propagate \(TE₁₀, TE₂₀, TE₀₁\)/);
    expect(w({ f: 7.5e9 })).toMatch(/1\.\d{4} × the TE₁₀ cutoff, below the recommended 1\.25/);
    expect(w({ f: 12.6e9 })).toMatch(/1\.9\d{3} × the TE₁₀ cutoff, above the recommended 1\.9/);
    expect(w({ f: 13e9 })).toMatch(/outside the WR-90 standard band/);
    expect(w({ wr: 'Custom', a: 10e-3, b: 20e-3, n: 1, m: 0 })).toMatch(/narrow wall .* is larger than the broad wall/);
    expect(run({ wr: 'Custom', b: 12e-3 }).notes.join(' ')).toMatch(/b > a\/2/);
    expect(w({ shape: 'circ', rad: 10.5e-3, f: 10.75e9 })).toMatch(/within 1\.\d+ % of the TM₀₁ cutoff/);
    expect(w({ tanD: 0.1, fill: 'Custom' })).toMatch(/tan δ = 0\.1 is high/);
    expect(w({ sigma: 1e5, metal: 'Custom', wr: 'Custom', a: 1e-3, b: 0.2e-3, f: 200e9 })).toMatch(/skin depth .* more than 1 %/);
  });

  it('cut-off mode: badge, evanescent decay card, reactive impedance', () => {
    const r = run(def.examples!.find((e) => e.id === 'vent')!.state);
    expect(r.status?.text).toBe('TE₁₁ CUT OFF');
    expect(res(r, 'decay') / 1000).toBeCloseTo(5.01, 2);
    expect(r.results.find((x) => x.key === 'zw')!.display).toMatch(/^\+j.*inductive/);
    expect(res(r, 'lg')).toBeNull();
    const tm = run({ mode: 'TM', m: 1, n: 1, f: 10e9 });
    expect(tm.results.find((x) => x.key === 'zw')!.display).toMatch(/^−j.*capacitive/);
  });
});

describe('waveguide — examples and mode switches', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...ex.state });
      expect(r.ok, ex.id).toBe(true);
    }
  });

  it('switching to TM lands on TM₁₁ and drops a target back to the analysis', () => {
    const st: any = { ...def.defaults(), solveFor: 'size', fc: 6e9 };
    const sel = (def.fields.flatMap((f: any) => f.fields ?? []) as any[]).find((f) => f.key === 'mode');
    st.mode = 'TM';
    sel.apply('TM', st, st);
    expect(st.solveFor).toBe('fc');
    expect([st.m, st.n]).toEqual([1, 1]);
    expect(runCompute(def, st).ok).toBe(true);
  });

  it('a WR preset fills a and b; editing a flips it back to Custom', () => {
    const st: any = { ...def.defaults() };
    st.a = 25e-3;
    def.sync!(st);
    expect(st.wr).toBe('Custom');
  });
});

describe('waveguide — regressions carried over from the old rectangular and circular pages', () => {
  it('EIA WR-90: TE10 cutoff 6.557 GHz; the standard band 8.2–12.4 GHz is about 1.25–1.9 f_c', () => {
    const fc = det(run({})).fc;
    expect(fc / 1e9).toBeCloseTo(6.557, 3);
    expect(8.2e9 / fc).toBeCloseTo(1.25, 2);
    expect(12.4e9 / fc).toBeCloseTo(1.89, 2);
  });
  it('valid analyses are never refused: TE10,10 in 1 × 0.5 mm (f_c ≈ 3.35 THz), a high-order mode in a 50 µm pipe, λg near cutoff', () => {
    const a = runCompute(def, { ...def.defaults(), wr: 'Custom', a: 1e-3, b: 0.5e-3, m: 10, n: 10, f: 1e9 } as any);
    expect(a.ok).toBe(true);
    expect(res(a, 'fc') / 1e12).toBeCloseTo(3.352, 2);
    const c = runCompute(def, { ...def.defaults(), shape: 'circ', rad: 5e-5, cn: 10, cm: 10, mode: 'TM', f: 1e9 } as any);
    expect(c.ok).toBe(true);
    const fc = det(run({ wr: 'Custom', a: 10, b: 5 })).fc;
    const n = runCompute(def, { ...def.defaults(), wr: 'Custom', a: 10, b: 5, f: fc * (1 + 1e-12) } as any);
    expect(n.ok).toBe(true);
    expect(n.results.find((x) => x.key === 'lg')!.display).not.toMatch(BAD);
  });
  it('mode-table tones judge single-mode use: WR-90 at 16 GHz has TE20 and TE01 red, TE11 / TM11 yellow', () => {
    const t = run({ f: 16e9 }).tables[0];
    const tone = (name: string) => t.rowTones![t.rows.findIndex((r) => r.mode === name)];
    expect(tone('TE₁₀')).toBe('pass');
    expect(tone('TE₂₀')).toBe('fail');
    expect(tone('TE₀₁')).toBe('fail');
    expect(tone('TE₁₁')).toBe('warn');
    expect(tone('TM₁₁')).toBe('warn');
  });
  it('old-page bug fixed: mode counts are exact beyond index 10 (rect) and beyond the n ≤ 7, m ≤ 5 table (circular)', () => {
    // Python brute force (py/wg_ref.py count_rect, count_circ)
    expect(rectModeCount(0.2478438723040396, 0.1935203799208881, 8.151338934898376, 228735861108.20132).total).toBe(1430016);
    expect(circModeCount(26.55948487576376).total).toBe(184);
  });
});

describe('waveguide — review fixes (2026-12-05)', () => {
  const modeSel = (def.fields.flatMap((f: any) => f.fields ?? []) as any[]).find((f) => f.key === 'mode');
  it('TE₁₀ → TM → TE returns to TE₁₀ (A → B → A); an edited index is kept', () => {
    const st: any = { ...def.defaults() };
    st.mode = 'TM';
    modeSel.apply('TM', st, st);
    expect([st.m, st.n]).toEqual([1, 1]);
    st.mode = 'TE';
    modeSel.apply('TE', st, st);
    expect([st.m, st.n]).toEqual([1, 0]);
    st.mode = 'TM';
    modeSel.apply('TM', st, st);
    st.n = 2;
    st.mode = 'TE';
    modeSel.apply('TE', st, st);
    expect([st.m, st.n]).toEqual([1, 2]);
  });
  it('multimode advice follows the selected mode: TE₀₁ is overmoded by design, TE₁₁ gets the TM₀₁ limit', () => {
    const w = run(def.examples!.find((e) => e.id === 'te01')!.state).warnings.join(' ');
    expect(w).toMatch(/TE₀₁ is not the dominant mode .* the next mode above it, TE₀₂? ?|TE₀₁ is not the dominant mode/);
    expect(w).not.toMatch(/stay below the TM₀₁ cutoff/);
    expect(run({ shape: 'circ', rad: 10.5e-3, f: 12e9 }).warnings.join(' ')).toMatch(/single-mode TE₁₁ operation stay below the TM₀₁ cutoff/);
  });
  it('Bessel-zero label has a subscript for two-digit orders', () => {
    expect(run({ shape: 'circ', cn: 10, cm: 1, f: 300e9 }).results.find((x) => x.key === 'p')!.label).toBe('Zero of J₁₀′');
  });
  it('published TM cutoffs: Pozar ex. 3.1 TM₁₁ 26.06 GHz; Pozar ex. 3.2 TM₀₁ 15.92 GHz (c = 3e8 in the book)', () => {
    const k = 299792458 / 3e8;
    const r1 = run({ ...def.examples!.find((e) => e.id === 'pozar-3-1')!.state, mode: 'TM', m: 1, n: 1 });
    expect(res(r1, 'fc') / 1e9 / k).toBeCloseTo(26.06, 1);
    const r2 = run({ ...def.examples!.find((e) => e.id === 'pozar-3-2')!.state, mode: 'TM', cn: 0, cm: 1 });
    expect(res(r2, 'fc') / 1e9 / k).toBeCloseTo(15.92, 1);
  });
});

describe('waveguide — fuzz (400 random states via runCompute)', () => {
  it('never throws; finite values; clean text; refused only with an explanation; analysis never refused', () => {
    let x = 4242;
    const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const shape = i % 2 ? 'rect' : 'circ';
      const mode = pick(['TE', 'TM'] as const);
      const s: any = {
        ...def.defaults(),
        shape,
        solveFor: pick(['fc', 'fc', 'size', 'f', 'sizeLg']),
        wr: pick(['Custom', 'WR-90', 'WR-10', 'WR-650']),
        a: lu(1e-4, 10), b: lu(1e-5, 10), rad: lu(5e-5, 5),
        mode, m: Math.floor(rnd() * 11), n: Math.floor(rnd() * 11), cn: Math.floor(rnd() * 11), cm: 1 + Math.floor(rnd() * 10),
        f: lu(1e6, 3e12), fc: lu(1e5, 1e15), lg: lu(1e-6, 1e6), len: rnd() < 0.2 ? 0 : lu(1e-3, 1e5),
        fill: pick(['Custom', 'Air', 'PTFE (Teflon)']), er: 1 + 99 * rnd() ** 3, tanD: rnd() < 0.3 ? 0 : lu(1e-6, 1),
        metal: pick(['Custom', 'Copper']), sigma: lu(1e5, 1e9), ebd: lu(1e3, 1e10),
      };
      if (shape === 'rect' && mode === 'TM') {
        s.m = Math.max(1, s.m);
        s.n = Math.max(1, s.n);
      }
      if (shape === 'rect' && s.m + s.n === 0) s.m = 1;
      const analysis = s.solveFor === 'fc';
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (!r.ok) {
        expect(analysis, `${JSON.stringify(s)} → ${r.error}`).toBe(false);
        expect(r.error).not.toMatch(BAD);
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const it of r.results) {
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
        expect(it.display, it.key).not.toMatch(BAD);
      }
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(BAD);
      // plain loops (an expect per point would dominate the run time)
      const badY = r.graphs.flatMap((g) => (g.series ?? []).filter((se) => se.y.some((y) => !Number.isFinite(y)) || se.x.some((v) => !Number.isFinite(v))).map((se) => `${g.id}/${se.label}`));
      expect(badY).toEqual([]);
      const badCells = r.tables.flatMap((t) => (t.display ?? []).flatMap((row) => Object.values(row).filter((v) => BAD.test(v))));
      expect(badCells).toEqual([]);
      const again = runCompute(def, { ...s });
      expect(again.ok).toBe(true);
      expect(det(again).fc / det(r).fc).toBeCloseTo(1, 9);
    }
    expect(ok).toBeGreaterThan(250);
  });
});
