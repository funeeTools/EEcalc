import { describe, expect, it } from 'vitest';
import { def, type SabState } from '@/calculators/sensor-accuracy-budget/def';
import { type Term, normalCoverage } from '@/calculators/sensor-accuracy-budget/model';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<SabState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const T = (value: number, unit: Term['unit'], dist: Term['dist'] = 'rect', name = 't'): Term => ({ name, stage: 'sensor', value, unit, dist });

type Scope = Record<string, any>;
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function randomize(fields: FieldSpec[], scope: Scope, rnd: () => number): void {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') randomize(f.fields, f.at ? scope[f.at] : scope, rnd);
    else if (f.kind === 'list') {
      const n = Math.max(f.minItems ?? 0, Math.floor(rnd() * Math.min(f.maxItems ?? 4, 4)));
      const items: Scope[] = [];
      for (let i = 0; i < n; i++) {
        const it = structuredClone(f.create(items[i - 1]));
        randomize(f.fields, it, rnd);
        items.push(it);
      }
      scope[f.key] = items;
    } else if (f.kind === 'number') {
      const lo = f.min ?? -1e3;
      const hi = f.max ?? 1e3;
      let v = lo > 0 && hi / lo > 100 ? lo * (hi / lo) ** rnd() : lo + (hi - lo) * rnd();
      if (f.integer) v = Math.round(v);
      scope[f.key] = v;
    } else if (f.kind === 'select') {
      const o = f.options[Math.floor(rnd() * f.options.length)];
      scope[f.key] = typeof o === 'string' ? o : o.value;
    }
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;
function checkReport(r: CalcReport, tag: string): void {
  if (!r.ok) {
    expect(typeof r.error, tag).toBe('string');
    expect(r.error, tag).not.toBe('These inputs could not be calculated.'); // a plain Error escaped
    expect(BAD.test(r.error!), `${tag} error text: ${r.error}`).toBe(false);
    expect(r.errorDetail?.length, `${tag} errorDetail`).toBeGreaterThan(0);
    return;
  }
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${tag} ${x.key}=${x.value}`).toBe(true);
    expect(BAD.test(x.display), `${tag} ${x.key} display "${x.display}"`).toBe(false);
    if (x.note) expect(BAD.test(x.note), `${tag} ${x.key} note "${x.note}"`).toBe(false);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(BAD.test(v), `${tag} table ${t.id} "${v}"`).toBe(false);
  for (const s of [r.summary ?? '', ...r.warnings, ...r.notes]) expect(BAD.test(s), `${tag} text "${s}"`).toBe(false);
  for (const g of r.graphs)
    for (const s of g.series ?? []) {
      expect(s.x.length, `${tag} ${g.id}`).toBe(s.y.length);
      expect(s.x.every(Number.isFinite) && s.y.every(Number.isFinite), `${tag} ${g.id}/${s.label}`).toBe(true);
    }
}
/** retarget: on every other solve case, set the typed target near the analysed value so most solves have an answer. */
function fuzz(def: CalcDef<any>, n: number, seed: number, retarget?: (st: Scope, analysed: CalcReport, rnd: () => number) => void): { ok: number; fail: number; byOpt: Record<string, number> } {
  const rnd = rng(seed);
  let ok = 0;
  let fail = 0;
  const byOpt: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const st: Scope = def.defaults();
    randomize(def.fields, st, rnd);
    const opts = def.solve!.options;
    st.solveFor = opts[i % opts.length].key;
    if (retarget && st.solveFor !== def.solve!.analysis && i % 2) {
      const a = runCompute(def, { ...structuredClone(st), solveFor: def.solve!.analysis });
      if (a.ok) retarget(st, a, rnd);
    }
    const r = runCompute(def, st);
    checkReport(r, `case ${i} (${st.solveFor})`);
    if (r.ok) {
      ok++;
      byOpt[st.solveFor] = (byOpt[st.solveFor] ?? 0) + 1;
      // recomputing the written-back state gives the same answer
      const r2 = runCompute(def, st);
      expect(r2.ok, `case ${i} recompute: ${r2.error}`).toBe(true);
      for (const x of r.results) {
        const y = r2.results.find((z) => z.key === x.key);
        if (typeof x.value === 'number' && typeof y?.value === 'number') expect(Math.abs(y.value - x.value), `case ${i} stability ${x.key}`).toBeLessThanOrEqual(1e-6 * Math.max(Math.abs(x.value), 1e-30) + 1e-12);
      }
    } else fail++;
  }
  return { ok, fail, byOpt };
}

describe('accuracy budget: published examples', () => {
  it('JCGM 100 §4.3.3 example: 240 µg “at the three standard deviation level” → u = 80 µg', () => {
    const r = run({ mu: 'µg', fs: 1000, reading: 1000, k: 1, terms: [T(240, 'abs', 'norm3')] });
    expect(res(r, 'U')).toBeCloseTo(80, 12);
    expect(res(r, 'uc')).toBeCloseTo(80, 12);
  });
  it('JCGM 100 §4.3.4: a 95 % normal interval divides by 1.96; §6.3.3: k = 2 ≈ 95 %, k = 3 ≈ 99 %', () => {
    expect(res(run({ k: 1, terms: [T(1.96, 'abs', 'conf95')] }), 'U')).toBeCloseTo(1, 12);
    expect(normalCoverage(1.96)).toBeCloseTo(0.95, 4);
    expect(normalCoverage(2)).toBeCloseTo(0.9544997361, 9);
    expect(normalCoverage(3)).toBeCloseTo(0.9973002039, 9);
  });
  it('ideal quantization: ±½ LSB rectangular gives q/√12 (Kester, Data Conversion Handbook)', () => {
    const r = run({ fs: 1, bits: 12, k: 1, terms: [T(0.5, 'lsb')] });
    expect(res(r, 'U')).toBeCloseTo(2 ** -12 / Math.sqrt(12), 15);
  });
  it('IEC 60751 class A at 100 °C: ±(0.15 + 0.002·100) = ±0.35 °C as a worst case', () => {
    const r = run({ ...ex('rtd'), terms: [T(0.15, 'abs'), T(0.2, 'pctRdg')] });
    expect(res(r, 'wcAbs')).toBeCloseTo(0.35, 12);
  });
});

describe('accuracy budget: independent Python re-implementation', () => {
  it('default pressure chain: U = 0.334516 % FS, worst case 0.740681 % FS', () => {
    const r = run({});
    expect(res(r, 'uFs')).toBeCloseTo(0.33451579209518534, 12);
    expect(res(r, 'wcFs')).toBeCloseTo(0.74068115234375, 12);
  });
  it('turn-down: lowest reading for ±1 % of reading 30.7798 kPa; largest ΔT for 0.5 % FS 35.0277 °C', () => {
    expect(res(run(ex('turndown')), 'reading')).toBeCloseTo(30.779755763729845, 6);
    expect(res(run(ex('temp-range')), 'dt')).toBeCloseTo(35.027720830514, 8);
  });
  it('Pt100 chain at 100 °C: U = 0.296873 °C', () => {
    expect(res(run(ex('rtd')), 'U')).toBeCloseTo(0.2968725877094976, 12);
  });
});

describe('accuracy budget: physics', () => {
  it('worst case ≥ RSS bound; independent equal limits add as √n', () => {
    const one = res(run({ k: 1, terms: [T(1, 'pctFs')] }), 'uFs');
    const four = res(run({ k: 1, terms: [T(1, 'pctFs'), T(1, 'pctFs'), T(1, 'pctFs'), T(1, 'pctFs')] }), 'uFs');
    expect(four / one).toBeCloseTo(2, 12);
    const r = run({});
    expect(res(r, 'wcFs')).toBeGreaterThan(res(r, 'uFs'));
  });
  it('% of reading grows at low readings; the tempco terms scale with ΔT', () => {
    expect(res(run({ reading: 5 }), 'uRdg')).toBeGreaterThan(res(run({ reading: 50 }), 'uRdg'));
    expect(res(run({ dt: 40 }), 'uFs')).toBeGreaterThan(res(run({ dt: 0 }), 'uFs'));
    expect(res(run({ terms: [T(0.01, 'pctFsC')], dt: 0 }), 'uFs')).toBe(0);
  });
  it('a reading of 0 gives no % of reading but a valid % FS', () => {
    const r = run({ reading: 0 });
    expect(r.ok).toBe(true);
    expect(res(r, 'uRdg')).toBeNull();
  });
});

describe('accuracy budget: solve round trips', () => {
  it('reading → analysis recovers the % of reading target; ΔT → analysis recovers the % FS target', () => {
    const a = run(ex('turndown'));
    expect(Math.abs(res(run({ ...ex('turndown'), solveFor: 'total', reading: res(a, 'reading') }), 'uRdg') - 1)).toBeLessThan(1e-6);
    const b = run(ex('temp-range'));
    expect(Math.abs(res(run({ ...ex('temp-range'), solveFor: 'total', dt: res(b, 'dt') }), 'uFs') - 0.5)).toBeLessThan(1e-6);
  });
});

describe('accuracy budget: errors and warnings', () => {
  it('reading solve: the proportional terms alone exceed the target', () => {
    expect(run({ solveFor: 'reading', uRdg: 0.1 }).error).toBe('The reading-proportional terms alone give 0.332 % of reading, more than the 0.1 % target at any reading.');
  });
  it('reading solve: every term proportional to the reading', () => {
    expect(run({ solveFor: 'reading', uRdg: 1, terms: [T(0.2, 'pctRdg')] }).error).toBe('Every term is proportional to the reading, so the accuracy is 0.231 % of reading at any reading.');
  });
  it('reading solve: a target met at every reading', () => {
    expect(run({ solveFor: 'reading', uRdg: 1e25 }).error).toBe('The target (1e+25 % of reading) is met even at a reading of 10⁻¹⁵ of the span, so there is no lowest reading.');
  });
  it('reading solve: zero target', () => {
    expect(run({ solveFor: 'reading', uRdg: 0 }).error).toBe('Expanded, % reading must be more than 0 when it is the target.');
  });
  it('ΔT solve: no tempco terms, budget used up at ΔT = 0, still fine at 1000 °C', () => {
    expect(run({ solveFor: 'dt', uFs: 1, terms: [T(0.1, 'pctFs')] }).error).toBe('None of the error terms depends on temperature, so no temperature change can be solved for.');
    expect(run({ solveFor: 'dt', uFs: 0.1 }).error).toBe('Even with no temperature change the total is 0.212 % of FS, above the 0.1 % target.');
    expect(run({ solveFor: 'dt', uFs: 50, terms: [T(0.1, 'pctFs'), T(1, 'ppmFsC')] }).error).toBe('The total stays below the 50 % target even 1000 °C from calibration (0.163 % of FS), farther than this page models.');
  });
  it('API inputs: no terms, a non-number', () => {
    expect(def.compute({ ...def.defaults(), terms: [] }).error).toBe('The budget has no error terms.');
    expect(def.compute({ ...def.defaults(), fs: NaN }).error).toBe('Full-scale span is not a number.');
  });
  it('warns over range and when % of reading explodes', () => {
    expect(run({ reading: 150 }).warnings[0]).toMatch(/^The reading \(150 kPa\) is larger than the full-scale span/);
    expect(run({ reading: 1 }).warnings.some((w) => w.startsWith('At this reading the uncertainty is'))).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('accuracy budget: examples and fuzz', () => {
  it('first example is the defaults and every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      checkReport(r, e.id);
    }
  });
  it('fuzz: 330 random states over every field range and option', () => {
    const f = fuzz(def, 330, 21, (st, a, rnd) => {
      if (st.solveFor === 'reading' && res(a, 'uRdg') != null) st.uRdg = res(a, 'uRdg') * (1 + rnd());
      if (st.solveFor === 'dt') st.uFs = res(a, 'uFs') * (1 + rnd());
    });
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(20);
  });
});
