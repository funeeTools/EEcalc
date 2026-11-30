import { describe, expect, it } from 'vitest';
import { def, type YagiState } from '@/calculators/yagi-antenna/def';
import { C0, DESIGNS, DESIGN_KEYS, boomCorrection, curveL, maxElementDl, transpose } from '@/calculators/yagi-antenna/model';
import { runCompute } from '@/core/calc/page';

const D = def.defaults();
const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const det = (st: Partial<YagiState>) => def.compute({ ...D, ...st } as YagiState).details as { refl: number; dirs: number[]; uncDirs: number[]; uncRefl: number; corr: number; overrun: number };
const at = (design: YagiState['design'], dl: number, Dl: number) => {
  const f = 300e6;
  const lam = C0 / f;
  return det({ design, f, d: dl * lam, boomType: 'metal', bd: Dl * lam });
};

describe('yagi: NBS TN 688 worked examples (Sec. 4)', () => {
  it('example 1 — 0.8λ Yagi at 50.1 MHz, d/λ = 0.0042, D/λ = 0.0085', () => {
    const d = at('0.8', 0.0042, 0.0085);
    // TN: uncompensated D1 = D3 = 0.442λ, D2 = 0.438λ, R = 0.485λ, boom correction 0.005λ
    expect(d.uncDirs[0]).toBeCloseTo(0.442, 2);
    expect(Math.abs(d.uncDirs[1] - 0.438)).toBeLessThan(0.0015);
    expect(Math.abs(d.uncRefl - 0.485)).toBeLessThan(0.0015);
    expect(Math.abs(d.corr - 0.005)).toBeLessThan(0.0005);
    // TN cut lengths: 0.447λ, 0.443λ, 0.447λ, R 0.490λ
    expect(Math.abs(d.dirs[0] - 0.447)).toBeLessThan(0.0015);
    expect(Math.abs(d.dirs[1] - 0.443)).toBeLessThan(0.0015);
    expect(Math.abs(d.refl - 0.49)).toBeLessThan(0.0015);
  });
  it('example 2 — 4.2λ Yagi at 827 MHz, d/λ = 0.013, D/λ = 0.035', () => {
    const d = at('4.2', 0.013, 0.035);
    const tn = [0.414, 0.414, 0.409, 0.395, 0.391, 0.385, 0.381, 0.377, 0.377, 0.377, 0.377, 0.377, 0.377];
    d.uncDirs.forEach((x, i) => expect(Math.abs(x - tn[i])).toBeLessThan(0.0015));
    expect(Math.abs(d.uncRefl - 0.473)).toBeLessThan(0.001);
    expect(Math.abs(d.corr - 0.026)).toBeLessThan(0.0005);
    expect(Math.abs(d.refl - 0.499)).toBeLessThan(0.0015);
  });
  it('Table 1 lengths are recovered at d/λ = 0.0085 on a non-conducting boom (except the 0.4λ director, see NOTES)', () => {
    for (const k of DESIGN_KEYS) {
      const t = transpose(k, 0.0085)!;
      expect(Math.abs(t.reflector - DESIGNS[k].reflector)).toBeLessThan(0.0015);
      if (k === '0.4') continue;
      t.directors.forEach((x, i) => expect(Math.abs(x - DESIGNS[k].directors[i])).toBeLessThan(0.0016));
    }
    expect(curveL('A', 0.0085)!).toBeCloseTo(0.4425, 3);
  });
});

/** Independent Python re-implementation of the Sec. 4 procedure (scratch, not in the repo) on the same
 *  digitised curves: [design, d/λ, D/λ] → reflector, first and last director (λ). 80 random points agree to 7e-5λ. */
const PY: [YagiState['design'], number, number, number, number, number][] = [
  ['4.2', 0.010881664009079564, 0.029595942989597227, 0.495574, 0.440659, 0.405198],
  ['2.2', 0.0039640301147237655, 0.022957647517124032, 0.501376, 0.462387, 0.442187],
  ['1.2', 0.0021453344701775462, 0.024124399896306176, 0.505119, 0.467607, 0.467607],
  ['2.2', 0.0059584877052065045, 0.002280037181431598, 0.484131, 0.440277, 0.417294],
];
describe('yagi: against the Python reference', () => {
  it('reflector, first and last director', () => {
    for (const [k, dl, Dl, r, d1, dn] of PY) {
      const d = at(k, dl, Dl);
      expect(d.refl).toBeCloseTo(r, 4);
      expect(d.dirs[0]).toBeCloseTo(d1, 4);
      expect(d.dirs[d.dirs.length - 1]).toBeCloseTo(dn, 4);
    }
  });
});

describe('yagi: physics sanity', () => {
  it('thicker elements are shorter; a thicker boom lengthens every parasitic element', () => {
    for (const k of DESIGN_KEYS) {
      const a = transpose(k, 0.003)!;
      const b = transpose(k, 0.006)!;
      expect(b.reflector).toBeLessThan(a.reflector);
      a.directors.forEach((x, i) => expect(b.directors[i]).toBeLessThan(x));
    }
    expect(boomCorrection(0)).toBe(0);
    for (let D = 0.001; D <= 0.04; D += 0.001) expect(boomCorrection(D)!).toBeGreaterThan(boomCorrection(D - 0.001)!);
    expect(boomCorrection(0.041)).toBeNull();
  });
  it('directors are shorter than the driven element and the reflector is the longest', () => {
    const r = def.compute(D);
    const d = r.details as { refl: number; dirs: number[]; de: number; lam: number };
    expect(Math.max(...d.dirs)).toBeLessThan(d.de / d.lam);
    expect(d.refl).toBeGreaterThan(d.de / d.lam);
  });
  it('the target gain picks the shortest design that reaches it', () => {
    const k = (g: number) => (def.compute({ ...D, design: 'auto', gainTarget: g }).details as { key: string }).key;
    expect(k(5)).toBe('0.4');
    expect(k(9.2)).toBe('0.8');
    expect(k(9.3)).toBe('1.2');
    expect(k(14.2)).toBe('4.2');
  });
  it('dimensions scale with the wavelength', () => {
    const a = def.compute(D);
    const b = def.compute({ ...D, f: D.f * 2, d: D.d / 2, bd: D.bd / 2 });
    expect(res(b, 'reflector') * 2).toBeCloseTo(res(a, 'reflector'), 9);
    expect(res(b, 'boomLength') * 2).toBeCloseTo(res(a, 'boomLength'), 9);
  });
});

describe('yagi: examples, warnings, notes', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(D);
    for (const ex of def.examples!) expect(runCompute(def, { ...D, ...ex.state }).ok).toBe(true);
  });
  it('warnings trigger', () => {
    const w = (st: Partial<YagiState>) => def.compute({ ...D, ...st } as YagiState).warnings.join(' ');
    expect(w({})).toBe('');
    expect(w({ design: '0.4' })).toMatch(/disagrees with itself/);
    expect(w({ bd: 3e-3 })).toMatch(/thinner than the elements/);
    const lam = C0 / D.f;
    expect(w({ design: '4.2', d: maxElementDl('4.2') * lam * 0.999 })).toMatch(/past the drawn end/);
    expect(def.compute({ ...D, boomType: 'insulated' }).notes.join(' ')).toMatch(/No boom correction/);
  });
});

describe('yagi: error messages (style guide §5b)', () => {
  const err = (st: Partial<YagiState>) => {
    const r = runCompute(def, { ...D, ...st });
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ d: 0 })).toBe('Element diameter must be more than 0.');
    expect(err({ bd: -1 })).toBe('Boom diameter cannot be negative.');
    expect(err({ design: 'auto', gainTarget: 15 })).toBe('No TN 688 design reaches a gain of 15 dBd: the longest gives 14.2 dBd.');
    expect(err({ d: 1e-3 })).toBe('The element diameter (1 mm) is too thin for the frequency: 0.00048 wavelengths, below the 0.001 the design curves start at.');
    expect(err({ design: '2.2', d: 30e-3 })).toBe('The element diameter (30 mm) is too thick for the 2.2λ design at this frequency: at most 19.5 mm.');
    expect(err({ d: 80e-3 })).toBe('The element diameter (80 mm) is too thick for the 0.8λ design at this frequency: at most 62 mm.');
    expect(err({ bd: 0.1 })).toBe('The boom diameter (100 mm) is too thick for the frequency: 0.048 wavelengths, beyond the 0.04 the boom correction covers.');
  });
});

describe('yagi: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite values, clean text, errors explained', () => {
    let seed = 4242;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const f = lu(1e5, 1e11);
      const lam = C0 / f;
      const st: any = {
        ...D,
        design: pick(['auto', ...DESIGN_KEYS] as const),
        gainTarget: -10 + 40 * rnd(),
        f,
        d: rnd() < 0.7 ? Math.min(lam * lu(5e-4, 0.05), 1) : lu(1e-5, 1),
        boomType: pick(['metal', 'insulated'] as const),
        bd: rnd() < 0.7 ? Math.min(lam * lu(1e-4, 0.05), 10) : lu(1e-5, 10),
      };
      const r = runCompute(def, st);
      const text = [r.error ?? '', r.summary ?? '', ...r.results.map((x) => x.display + (x.note ?? '')), ...r.warnings, ...r.notes, ...(r.tables[0]?.display ?? []).flatMap((x) => Object.values(x))].join(' ');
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

describe('yagi: mode switches (harness regressions)', () => {
  const field = (key: string) => def.fields.flatMap((s: any) => s.fields ?? []).find((f: any) => f.key === key) as any;
  it('switching to a design that cannot take the entered elements thins them instead of failing', () => {
    const st: any = { ...D, ...def.examples!.find((e) => e.id === 'tn688-ex2')!.state };
    field('design').apply('2.2', st);
    st.design = '2.2';
    const r = runCompute(def, st);
    expect(r.ok).toBe(true);
    expect(st.d).toBeLessThan(4.8e-3);
  });
  it('switching an insulated 23 cm Yagi to a metal boom thins the boom to D/λ ≤ 0.04', () => {
    const st: any = { ...D, ...def.examples!.find((e) => e.id === '23cm-long')!.state };
    field('boomType').apply('metal', st);
    st.boomType = 'metal';
    expect(runCompute(def, st).ok).toBe(true);
    expect(st.bd).toBeLessThanOrEqual(0.04 * (C0 / st.f));
  });
});

describe('yagi: review fixes 2026-11-30', () => {
  it('#1 a too-thick element error names another design only if its curve accepts the elements', () => {
    const lam = C0 / D.f;
    const r = runCompute(def, { ...D, design: 'auto', gainTarget: 12, d: 0.0137 * lam });
    expect(r.ok).toBe(false);
    const fix = String(r.errorDetail![r.errorDetail!.length - 1]);
    expect(fix).not.toMatch(/choose the/);
    expect(fix).toMatch(/No TN 688 design with 12.25 dBd or more takes elements this thick; the most tolerant, the 4.2λ design, takes up to /);
    const r2 = runCompute(def, { ...D, design: '2.2', d: 0.011 * lam });
    expect(String(r2.errorDetail![r2.errorDetail!.length - 1])).toMatch(/or choose the 4\.2λ design \(14\.2 dBd\), whose curve accepts them\.$/);
  });
  it('#2 dBd → dBi uses TN 688’s own 2.16 dB', () => {
    const r = def.compute(D);
    expect(r.results.find((x) => x.key === 'gainDbd')!.note).toMatch(/^11\.36 dBi/);
  });
});
