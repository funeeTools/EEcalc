import { describe, expect, it } from 'vitest';
import { def, type HelixState } from '@/calculators/helical-antenna/def';
import { C0, emersonDbi, gainDbi } from '@/calculators/helical-antenna/model';
import { runCompute } from '@/core/calc/page';
import { helixDiagram } from '@/calculators/helical-antenna/diagram';

const D = def.defaults();
const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (st: Partial<HelixState>) => def.compute({ ...D, ...st } as HelixState);

/** Independent Python re-implementation (scratch): [f, D, S, N] → gains (dBi), HPBW (°), R (Ω), AR. 120 random points agree to 1e-15. */
const PY: [number[], { kraus: number; kw: number; em: number | null; hp: number; R: number; AR: number }][] = [
  [[2.4e9, 40e-3, 29e-3, 10], { kraus: 15.470806, kw: 11.905527, em: 12.691056, hp: 33.924126, R: 140.840785, AR: 1.05 }],
  [[1.7e9, 56e-3, 41e-3, 15], { kraus: 17.165268, kw: 13.078479, em: 13.621679, hp: 27.911653, R: 139.667112, AR: 1.033333 }],
  [[435e6, 0.2413, 0.1655, 21], { kraus: 19.615286, kw: 16.535523, em: 14.55609, hp: 21.051579, R: 153.993994, AR: 1.02381 }],
];

describe('helix: against the Python reference', () => {
  it('Kraus, King & Wong, Emerson, beamwidth, resistance, axial ratio', () => {
    for (const [[f, dia, s, n], ref] of PY) {
      const r = run({ solveFor: 'gain', f, dia, s, n, wire: 1e-3, gp: 1 });
      expect(res(r, 'gainKraus')).toBeCloseTo(ref.kraus, 5);
      expect(res(r, 'gainKW')).toBeCloseTo(ref.kw, 5);
      expect(res(r, 'gainEmerson')).toBeCloseTo(ref.em!, 5);
      expect(res(r, 'hpbw')).toBeCloseTo(ref.hp, 5);
      expect(res(r, 'rin')).toBeCloseTo(ref.R, 5);
      expect(res(r, 'ar')).toBeCloseTo(ref.AR, 5);
    }
  });
});

describe('helix: published values', () => {
  it('Ghoreishian 1999 §4.2.1: 10 turns, 12° pitch, C = 1.15λ — eq. 2.9 gives 14.08 dB (the thesis text says 14.3 dB, which eq. 2.9 does not reproduce; reviewer confirmed)', () => {
    const r = def.compute({ ...D, ...def.examples!.find((e) => e.id === 'thesis-12deg')!.state } as HelixState);
    expect(res(r, 'gainKW')).toBeCloseTo(14.081, 3);
    expect(res(r, 'alpha')).toBeCloseTo(12, 9);
    expect(res(r, 'cl')).toBeCloseTo(1.15, 9);
  });
  it('Emerson 1995: the fit at its ends and its stated range', () => {
    expect(emersonDbi(2)).toBeCloseTo(10.25 + 2.44 - 0.2904, 12);
    expect(emersonDbi(7)).toBeCloseTo(10.25 + 8.54 - 3.5574, 12);
    expect(emersonDbi(1.9)).toBeNull();
    expect(emersonDbi(7.1)).toBeNull();
  });
  it('Kraus: C = λ, S = λ/4, 10 turns → D = 37.5 (15.74 dBi), θ_HP = 52/√2.5 = 32.9°', () => {
    const f = 1e9;
    const lam = C0 / f;
    const r = run({ solveFor: 'gain', f, dia: lam / Math.PI, s: lam / 4, n: 10, wire: 1e-3, gp: 1 });
    expect(res(r, 'gainKraus')).toBeCloseTo(10 * Math.log10(37.5), 10);
    expect(res(r, 'hpbw')).toBeCloseTo(52 / Math.sqrt(2.5), 10);
    expect(res(r, 'rin')).toBeCloseTo(140, 10);
  });
});

describe('helix: solve round trips', () => {
  it('a non-monotonic gain returns the turns nearest the entered value (harness round trip)', () => {
    const st: any = { ...D, model: 'kw', solveFor: 'gain', f: 2e9, n: 4 };
    runCompute(def, st);
    st.solveFor = 'n';
    runCompute(def, st);
    expect(st.n).toBeCloseTo(4, 6);
  });
  it('N for a target gain, for every model', () => {
    for (const model of ['kraus', 'kw', 'emerson'] as const) {
      const st: any = { ...D, model, solveFor: 'gain', n: 17.3 };
      runCompute(def, st);
      const g = st.gain;
      st.solveFor = 'n';
      st.n = 5;
      expect(runCompute(def, st).ok).toBe(true);
      expect(st.n).toBeCloseTo(17.3, 6);
      st.solveFor = 'gain';
      runCompute(def, st);
      expect(st.gain).toBeCloseTo(g, 9);
    }
  });
  it('gain rises with turns (all models in their range)', () => {
    const g = { dia: D.dia, s: D.s, f: D.f };
    for (const m of ['kraus', 'kw', 'emerson'] as const) for (let n = 10; n < 30; n++) expect(gainDbi({ ...g, n: n + 1 }, m)!).toBeGreaterThan(gainDbi({ ...g, n }, m)!);
  });
});

describe('helix: examples and warnings', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(D);
    for (const ex of def.examples!) expect(runCompute(def, { ...D, ...ex.state }).ok).toBe(true);
  });
  it('validity warnings and notes trigger', () => {
    const w = (st: Partial<HelixState>) => run(st).warnings.join(' ');
    expect(w({})).toBe('');
    expect(w({ dia: 25e-3 })).toMatch(/not in the axial/);
    expect(w({ s: 40e-3 })).toMatch(/Pitch angle/);
    expect(w({ n: 2 })).toMatch(/more than 3 turns/);
    expect(w({ gp: 40e-3 })).toMatch(/smaller than λ\/2/);
    expect(run({ n: 30 }).notes.join(' ')).toMatch(/optimistic/);
    // Emerson outside 2–7λ: no error after the model switch, King & Wong's gain with a warning
    const e = runCompute(def, { ...D, model: 'emerson', n: 4 });
    expect(e.ok).toBe(true);
    expect(e.warnings.join(' ')).toMatch(/so the gain shown is King & Wong’s/);
    expect(res(e, 'gain')).toBeCloseTo(res(e, 'gainKW'), 12);
    expect(run({ ...def.examples!.find((e) => e.id === 'emerson-long')!.state }).notes.join(' ')).toMatch(/safer estimate/);
  });
});

describe('helix: error messages (style guide §5b)', () => {
  const err = (st: Partial<HelixState>) => {
    const r = runCompute(def, { ...D, ...st });
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ dia: 0 })).toBe('Helix diameter must be more than 0.');
    expect(err({ s: 0 })).toBe('Turn spacing must be more than 0.');
    expect(err({ n: 0.5 })).toBe('Turns must be at least 1.');
    expect(err({ wire: 0 })).toBe('Wire diameter must be more than 0.');
    expect(err({ gp: -1 })).toBe('Ground plane cannot be negative.');
    expect(err({ dia: 10e-3 })).toBe('The circumference (0.252 wavelengths) is far from the one wavelength an axial-mode helix needs.');
    expect(err({ s: 2.5e-3, wire: 1e-3 })).toBe('The pitch angle (1.14°) is far outside the 12° to 14° of an axial-mode helix.');
    expect(err({ wire: 25e-3 })).toBe('The wire diameter (25 mm) is too thick for a helix of 40 mm diameter.');
    expect(err({ wire: 15e-3, s: 12e-3 })).toBe('The wire diameter (15 mm) is not smaller than the turn spacing (12 mm): the turns would touch.');
    expect(err({ solveFor: 'n', model: 'emerson', gain: 20 })).toBe('Emerson\'s fit cannot reach a gain of 20 dBi: it covers 12.4 to 15.2 dBi.');
    expect(err({ solveFor: 'n', model: 'kw', gain: 45 })).toMatch(/^No number of turns gives 45 dBi with this helix: from 1 to 200 turns the King & Wong gain runs from /);
  });
});

describe('helix: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite values, clean text, errors explained', () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const f = lu(1e6, 1e11);
      const lam = C0 / f;
      const dia = rnd() < 0.7 ? (lam / Math.PI) * lu(0.5, 1.6) : lu(1e-5, 100);
      const st: any = {
        ...D,
        solveFor: pick(['gain', 'n'] as const),
        model: pick(['kraus', 'kw', 'emerson'] as const),
        gain: -50 + 110 * rnd(),
        f,
        dia,
        s: rnd() < 0.7 ? Math.PI * dia * Math.tan(lu(0.1, 0.4)) : lu(1e-6, 100),
        n: rnd() < 0.7 ? lu(3, 30) : lu(1, 200),
        wire: rnd() < 0.8 ? dia * lu(1e-3, 0.1) : lu(1e-6, 1),
        gp: lu(1e-4, 1000),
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

describe('helix: review fixes 2026-11-30', () => {
  it('#3 the S/α label starts right of the ground-plane bar in every example', () => {
    const mk = (tag: string): any => {
      const n: any = { tag, attrs: {}, children: [], text: '' };
      n.setAttribute = (k: string, v: string) => (n.attrs[k] = String(v));
      n.getAttribute = (k: string) => n.attrs[k];
      n.appendChild = (c: any) => (n.children.push(c), c);
      n.append = (...cs: any[]) => cs.forEach((c) => n.children.push(c));
      n.insertBefore = (c: any) => (n.children.unshift(c), c);
      n.prepend = (c: any) => n.children.unshift(c);
      Object.defineProperty(n, 'textContent', { get: () => n.text + n.children.map((c: any) => c.textContent ?? '').join(''), set: (v: string) => (n.text = v) });
      return n;
    };
    (globalThis as any).document = { createElementNS: (_ns: string, tag: string) => mk(tag), createTextNode: (t: string) => ({ tag: '#text', textContent: t, children: [] }) };
    const texts = (n: any): any[] => [...(n.tag === 'text' ? [n] : []), ...(n.children ?? []).flatMap(texts)];
    try {
      for (const ex of def.examples!) {
        const st = { ...D, ...ex.state } as HelixState;
        const t = texts(helixDiagram(st, def.compute(st))).find((x) => x.textContent.startsWith('S = '))!;
        expect(t.attrs['text-anchor']).toBe('start');
        expect(+t.attrs.x).toBeGreaterThan(70); // ground-plane bar is at x = 56…60
      }
    } finally {
      delete (globalThis as any).document;
    }
  });
});
