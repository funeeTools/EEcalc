import { describe, expect, it } from 'vitest';
import { def, type PatchState } from '@/calculators/patch-antenna/def';
import { calcPatch, feedPosition, freqFor, i1, lengthFor, widthOpt } from '@/calculators/patch-antenna/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults();

/** Independent Python re-implementation (scratch, not in the repo): G1 by Simpson on the slot integral (not the
 *  Si closed form), G12 with J0 from its Bessel integral, D2 by the full 2-D (θ, φ) integral of the two-slot
 *  pattern, Jackson CAD formulas typed from the lecture slides. Agreement over 60 random patches: ≤ 1.3e-8. */
const PY: [number[], Record<string, number>][] = [
  [[2.45e9, 37.23e-3, 28.81e-3, 1.6e-3, 4.4, 0.02], { g1: 0.00096975, g12: 0.00058646, rEdge: 321.29336277, d2: 4.0597842, bw: 0.02629008, effRad: 0.39514528, dCad: 4.23738017 }],
  [[10e9, 11.86e-3, 9.06e-3, 1.588e-3, 2.2, 0.0009], { g1: 0.00157584, g12: 0.00061694, rEdge: 228.02090197, d2: 5.44178951, bw: 0.07680455, effRad: 0.82144659, dCad: 5.9343261 }],
  [[1.5e9, 60e-3, 50e-3, 1.524e-3, 3.55, 0.0027], { g1: 0.00094557, g12: 0.00053025, rEdge: 338.79541487, d2: 4.13308194, bw: 0.00963301, effRad: 0.68160065, dCad: 4.45537366 }],
];

describe('patch antenna: model against the independent Python reference', () => {
  it('slot conductances, edge resistance, directivity and Jackson CAD values', () => {
    for (const [[f, w, l, h, er, tanD], ref] of PY) {
      const o = calcPatch({ f, w, l, h, er, tanD });
      for (const [k, v] of Object.entries(ref)) expect((o as any)[k] / v).toBeCloseTo(1, 4); // reference rounded to 8 decimals
    }
  });
  it('I1 closed form tends to (k0W)²/3·… small-slot limit: G1 → W²/(90λ²) for W ≪ λ (Balanis)', () => {
    const lam = 1;
    const w = 0.01;
    const x = (2 * Math.PI * w) / lam;
    // G1 = I1/(πη) and I1 → X²·(2/3)·… : Balanis gives G1 ≈ (1/90)(W/λ0)² for W ≪ λ0 (η = 120π)
    expect((i1(x) / (120 * Math.PI ** 2)) / ((w / lam) ** 2 / 90)).toBeCloseTo(1, 3);
  });
  it('L for f and f for L are exact inverses', () => {
    for (const [f, w, h, er] of [[2.45e9, 0.037, 1.6e-3, 4.4], [10e9, 0.0119, 1.588e-3, 2.2], [400e6, 0.3, 3e-3, 1]]) {
      expect(freqFor(lengthFor(f, w, h, er), w, h, er) / f).toBeCloseTo(1, 12);
    }
  });
});

describe('patch antenna: Balanis worked example (εr 2.2, h 0.1588 cm, 10 GHz)', () => {
  // Balanis ch. 14 examples (3rd ed. numbering 14.1 and 14.3/14.4; values recalled, see NOTES):
  // W = 1.186 cm, εreff = 1.972, ΔL = 0.081 cm, L = 0.906 cm, R_in = 228 Ω with G12, y0 ≈ 0.3126 cm for 50 Ω.
  it('reproduces W, εreff, ΔL, L, R_in and the 50 Ω inset depth', () => {
    const r = def.compute({ ...D, ...def.examples!.find((e) => e.id === 'balanis-10g')!.state } as PatchState);
    expect(r.ok).toBe(true);
    expect(res(r, 'w') * 100).toBeCloseTo(1.186, 2);
    expect(res(r, 'ee')).toBeCloseTo(1.972, 3);
    expect(res(r, 'dL') * 100).toBeCloseTo(0.081, 3);
    expect(res(r, 'l') * 100).toBeCloseTo(0.906, 2);
    expect(res(r, 'g1')).toBeCloseTo(0.00157, 5);
    expect(res(r, 'rEdgeSlot')).toBeCloseTo(228, 0);
    // Balanis's inset depth uses the lossless slot resistance and cos²; the page itself designs with the
    // loss-including resistance and cos⁴ (review 2026-11-30), so his number is checked at model level.
    expect(feedPosition(50, res(r, 'rEdgeSlot'), res(r, 'l'), 2) * 100).toBeCloseTo(0.3126, 3);
  });
});

describe('patch antenna: physics sanity', () => {
  it('a lossless patch on air has the hed efficiency 1 and the thin-substrate directivity 3/(p·c1)', () => {
    const o = calcPatch({ f: 1e9, w: 0.15, l: 0.14, h: 1e-3, er: 1, tanD: 0, sigma: 1e30 });
    expect(o.eHed).toBe(1);
    expect(o.effRad).toBeCloseTo(1, 9);
    expect(o.dCad / (3 / (o.p * o.c1))).toBeCloseTo(1, 3);
  });
  it('bandwidth grows and the inset depth stays inside the patch as the substrate thickens', () => {
    const at = (h: number) => def.compute({ ...D, h });
    expect(res(at(0.8e-3), 'bw')).toBeLessThan(res(at(1.6e-3), 'bw'));
    expect(res(at(1.6e-3), 'bw')).toBeLessThan(res(at(3.2e-3), 'bw'));
    const r = at(1.6e-3);
    expect(res(r, 'y0')).toBeLessThan(res(r, 'l') / 2);
  });
  it('the efficient-radiator width matches c/(2f)·√(2/(εr+1))', () => {
    expect(widthOpt(2.45e9, 4.4)).toBeCloseTo((299792458 / 4.9e9) * Math.sqrt(2 / 5.4), 12);
  });
});

describe('patch antenna: solve round trips', () => {
  it('design W, L → analysis gives back f; L for f → f', () => {
    for (const ex of def.examples!) {
      const st: any = { ...D, ...ex.state };
      if (st.solveFor === 'f') continue;
      const r = runCompute(def, st);
      expect(r.ok).toBe(true);
      const f = st.f;
      st.solveFor = 'f';
      const back = runCompute(def, st);
      expect(res(back, 'f') / f).toBeCloseTo(1, 9);
      st.solveFor = 'l';
      const l = st.l;
      st.f = f;
      expect(res(runCompute(def, st), 'l') / l).toBeCloseTo(1, 9);
    }
  });
  it('feed position ↔ input resistance', () => {
    for (const feed of ['inset', 'probe'] as const) {
      const st: any = { ...D, feed, rin: 42 };
      runCompute(def, st);
      const y0 = st.y0;
      st.feedSolve = 'rin';
      const r = runCompute(def, st);
      expect(res(r, 'rin')).toBeCloseTo(42, 9);
      st.feedSolve = 'y0';
      runCompute(def, st);
      expect(st.y0 / y0).toBeCloseTo(1, 9);
    }
  });
});

describe('patch antenna: examples, warnings, notes', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(D);
    for (const ex of def.examples!) expect(runCompute(def, { ...D, ...ex.state }).ok).toBe(true);
  });
  it('validity warnings trigger at their limits', () => {
    const w = (st: Partial<PatchState>) => def.compute({ ...D, ...st } as PatchState).warnings.join(' ');
    expect(w({ f: 10e9, h: 1.588e-3, er: 2.2 })).toMatch(/thick substrate/);
    expect(w({})).not.toMatch(/thick substrate/);
    expect(w({ solveFor: 'l', w: 1.2e-3 })).toMatch(/W\/h = /);
    expect(w({ solveFor: 'l', w: 70e-3 })).toMatch(/W ≥ 2L/);
    expect(w({ solveFor: 'l', w: 2.5e-3, z0: 20 })).toMatch(/wider than the patch/);
    expect(w({ feed: 'qw', z0: 200, er: 2.2, tanD: 0.0009, h: 0.25e-3, solveFor: 'w' })).toMatch(/hard to etch/);
    expect(w({ feed: 'probe', h: 5e-3, solveFor: 'w', rin: 20 })).toMatch(/probe reactance/);
    expect(def.compute({ ...D, feedSolve: 'rin', y0: 20e-3 }).notes.join(' ')).toMatch(/past the centre/);
    const notes = def.compute({ ...D, h: 0.2e-3, feed: 'qw' }).notes.join(' ');
    expect(notes).toMatch(/very thin substrate/);
  });
});

describe('patch antenna: error messages (style guide §5b)', () => {
  const err = (st: Partial<PatchState>) => {
    const r = runCompute(def, { ...D, ...st });
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ solveFor: 'f', l: 0 })).toBe('Length must be more than 0.');
    expect(err({ solveFor: 'l', w: 0 })).toBe('Width must be more than 0.');
    expect(err({ h: 0 })).toBe('Substrate thickness must be more than 0.');
    expect(err({ er: 0.5 })).toBe('Relative permittivity must be at least 1.');
    expect(err({ f: 50e9, h: 0.05, er: 1 })).toBe('The substrate (50 mm) is too thick for 50 GHz: the fringing at the edges alone is longer than the patch can be.');
    expect(err({ rin: 400 })).toBe('The input resistance (400 Ω) cannot be more than the resistance at the radiating edge (131 Ω).');
    expect(err({ feedSolve: 'rin', y0: 40e-3 })).toBe('The feed position (40 mm) is beyond the far edge of the patch (length 28.81 mm).');
  });
});

describe('patch antenna: review regressions (2026-11-30)', () => {
  it('feed design uses the loss-including edge resistance: thin FR-4 cannot reach 50 Ω with an inset', () => {
    const r = runCompute(def, { ...D, h: 0.2e-3 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The input resistance (50 Ω) cannot be more than the resistance at the radiating edge (21.5 Ω).');
    expect((r.errorDetail ?? []).join(' ')).toMatch(/λ\/4 transformer/);
    const d = def.compute(D);
    expect(res(d, 'rEdge')).toBeCloseTo(calcPatch({ f: D.f, w: res(d, 'w'), l: res(d, 'l'), h: D.h, er: D.er, tanD: D.tanD }).rEdgeCad, 9);
  });
  it('inset feeds follow cos⁴, probes cos² (Basilio et al. 2001)', () => {
    const ins = def.compute(D);
    const R = res(ins, 'rEdge');
    const L = res(ins, 'l');
    expect(res(ins, 'y0')).toBeCloseTo((L / Math.PI) * Math.acos((50 / R) ** 0.25), 12);
    const pr = def.compute({ ...D, feed: 'probe' });
    expect(res(pr, 'y0')).toBeCloseTo((L / Math.PI) * Math.acos((50 / R) ** 0.5), 12);
    expect(ins.notes.join(' ')).not.toMatch(/underestimates/);
  });
  it('a thick probe warns and shows a negative reactance with a proper sign', () => {
    const r = def.compute({ ...D, f: 20e9, er: 10.2, dProbe: 2e-3, feed: 'probe', h: 0.635e-3 });
    expect(r.results.find((x) => x.key === 'xProbe')!.display).toBe('−j2.81 Ω');
    expect(r.warnings.join(' ')).toMatch(/outside its validity/);
  });
});

describe('patch antenna: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite values, clean text, errors explained', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    let ok = 0;
    for (let i = 0; i < 360; i++) {
      const st: any = {
        ...D,
        solveFor: pick(['w', 'l', 'f'] as const),
        f: lu(1e8, 3e11),
        w: lu(1e-5, 3),
        l: lu(1e-5, 3),
        er: 1 + rnd() * 29,
        tanD: rnd() * 0.1,
        h: lu(1e-5, 0.05),
        t: rnd() * 5e-4,
        feed: pick(['inset', 'qw', 'probe'] as const),
        feedSolve: pick(['y0', 'rin'] as const),
        y0: rnd() * 0.05,
        rin: rnd() * 400,
        z0: 10 + rnd() * 190,
        dProbe: lu(1e-5, 0.02),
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
      expect(runCompute(def, { ...st }).results.map((x) => x.value)).toEqual(r.results.map((x) => x.value));
    }
    expect(ok).toBeGreaterThan(100);
  });
});
