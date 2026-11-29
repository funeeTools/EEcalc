import { describe, expect, it } from 'vitest';
import { def, type OsState } from '@/calculators/oversampling-snr/def';
import { bandFraction, sqnr, sqnrExact, sqnrTextbook } from '@/calculators/oversampling-snr/model';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<OsState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);

// ── fuzz helpers (same shape in the four S2 noise pages) ──────────────────────────────────────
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

describe('oversampling snr: published values', () => {
  it('ADI MT-001: 4× oversampling of a 12-bit converter gains 6.02 dB (one bit)', () => {
    const r = run(def.examples!.find((e) => e.id === 'plain-4x')!.state);
    expect(res(r, 'sqnr')).toBeCloseTo(80.02871146319193, 9); // Python
    expect(res(r, 'enob')).toBeCloseTo(13, 9);
  });
  it('Schreier & Temes §2: each OSR doubling gains (2L + 1)·3.01 dB; penalty 5.17 dB (L = 1), 12.90 dB (L = 2)', () => {
    for (const l of [0, 1, 2, 3, 4]) expect(sqnr(1, l, 256) - sqnr(1, l, 128)).toBeCloseTo((2 * l + 1) * 10 * Math.log10(2), 9);
    expect(res(run({ l: 1 }), 'penalty')).toBeCloseTo(10 * Math.log10(Math.PI ** 2 / 3), 9);
    expect(10 * Math.log10(Math.PI ** 2 / 3)).toBeCloseTo(5.17, 2);
    expect(res(run({}), 'penalty')).toBeCloseTo(12.9, 2);
  });
  it('Schreier & Temes binary-quantizer forms: MOD1 = 30·log OSR − 3.41 dB, MOD2 = 50·log OSR − 11.14 dB (DAC full scale)', () => {
    for (const osr of [16, 64, 256]) {
      expect(sqnr(1, 1, osr) - 30 * Math.log10(osr)).toBeCloseTo(-3.41, 2);
      expect(sqnr(1, 2, osr) - 50 * Math.log10(osr)).toBeCloseTo(-11.14, 2);
    }
  });
});

describe('oversampling snr: review regressions (2026-11-29)', () => {
  it('0 dBFS is the feedback DAC reference with a loop: −6.02 dB (1 bit), −2.50 (2), −1.16 (3) vs the textbook form', () => {
    expect(sqnr(1, 2, 128) - sqnrTextbook(1, 2, 128)).toBeCloseTo(-6.0206, 4);
    expect(sqnr(2, 2, 128) - sqnrTextbook(2, 2, 128)).toBeCloseTo(-2.4988, 4);
    expect(sqnr(3, 2, 128) - sqnrTextbook(3, 2, 128)).toBeCloseTo(-1.1598, 4);
    expect(sqnr(12, 0, 4)).toBe(sqnrTextbook(12, 0, 4)); // plain oversampling: no loop, ADC full scale
  });
  it('no section note on the SQNR target section (§4)', () => {
    const sec = def.fields.find((f) => f.kind === 'section' && f.title === 'In-band SQNR') as any;
    expect(sec.note).toBeUndefined();
  });
  it('bits solve with the DAC term: the solved N meets the target, N − 1 does not', () => {
    const st = { ...def.defaults(), solveFor: 'n', targetAs: 'sqnr', sqnr: 110, l: 2, osr: 64 } as any;
    const n = res(runCompute(def, st), 'n');
    expect(sqnr(n, 2, 64)).toBeGreaterThanOrEqual(110);
    expect(sqnr(n - 1, 2, 64)).toBeLessThan(110);
  });
});

describe('oversampling snr: independent Python re-implementation', () => {
  it('MOD2, 1-bit, OSR 128, 0 dBFS at the DAC levels: 94.2251 dB; exact NTF integral 94.2254 dB (textbook form 100.2457)', () => {
    const r = run({});
    expect(res(r, 'sqnr')).toBeCloseTo(94.22511620854507, 9);
    expect(res(r, 'sqnrExact')).toBeCloseTo(94.22542766530273, 6);
    expect(res(r, 'sqnrTextbook')).toBeCloseTo(100.24571612182469, 9);
    expect(res(r, 'fs')).toBeCloseTo(5.12e6, 3);
  });
  it('MOD1, 1-bit, OSR 64: 50.7745 dB (exact 50.7751)', () => {
    const r = run(def.examples!.find((e) => e.id === 'mod1')!.state);
    expect(res(r, 'sqnr')).toBeCloseTo(50.774526903387375, 9);
    expect(sqnrExact(1, 1, 64)).toBeCloseTo(50.77505013938034, 6);
  });
  it('low OSR: the small-angle formula is 0.32 dB off at OSR 4, L = 2 (Python exact 19.2868 dB)', () => {
    expect(sqnr(1, 2, 4)).toBeCloseTo(18.967617292549768, 9);
    expect(sqnrExact(1, 2, 4)).toBeCloseTo(19.28676460858255, 6);
  });
  it('the shaped noise over 0…f_s/2 is all the noise: Σ |NTF|² = (2L choose L)', () => {
    // mean of (2 sin u)^{2L} over 0…π/2 is C(2L, L)
    expect(bandFraction(2, 1, 0, 0.5)).toBeCloseTo(6, 8);
    expect(bandFraction(0, 1, 0, 0.5)).toBeCloseTo(1, 12);
  });
});

describe('oversampling snr: solve round trips', () => {
  it('OSR for a target reproduces it exactly; the clock follows', () => {
    const st = { ...def.defaults(), solveFor: 'osr', targetAs: 'enob', enob: 16 } as any;
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    const back = run({ ...st, solveFor: 'sqnr' });
    expect(res(back, 'enob')).toBeCloseTo(16, 9);
    expect(res(r, 'fs')).toBeCloseTo(2 * res(r, 'osr') * 20e3, 3);
  });
  it('order and bits: the solved whole number meets the target, one less does not', () => {
    for (const k of ['l', 'n'] as const) {
      const st = { ...def.defaults(), solveFor: k, targetAs: 'sqnr', sqnr: 120, n: 3, l: 3, osr: 64 } as any;
      const r = runCompute(def, st);
      expect(r.ok, r.error).toBe(true);
      const v = res(r, k);
      expect(res(run({ ...st, solveFor: 'sqnr', [k]: v }), 'sqnr')).toBeGreaterThanOrEqual(120);
      expect(res(run({ ...st, solveFor: 'sqnr', [k]: v - 1 }), 'sqnr')).toBeLessThan(120);
    }
  });
  it('band from the clock: f_B = f_s/(2·OSR)', () => {
    const r = run(def.examples!.find((e) => e.id === 'bw-from-clock')!.state);
    expect(res(r, 'bw')).toBeCloseTo(100e6 / 64, 3);
  });
});

describe('oversampling snr: warnings and tables', () => {
  it('1-bit, order ≥ 3 warns that the pure NTF is unstable', () => {
    expect(run({ l: 3 }).warnings.some((w) => w.includes('unstable'))).toBe(true);
  });
  it('low OSR warns that the small-angle formula is off', () => {
    expect(run({ osr: 2, l: 3, n: 4 }).warnings.some((w) => w.includes('small-angle formula is off'))).toBe(true);
  });
  it('the alias-band table lists k·f_out ± f_B with rising shaped noise', () => {
    const t = run({}).tables[0];
    expect(t.rows.length).toBe(8);
    expect(t.rows[0].f1).toBeCloseTo(20e3, 6);
    expect(t.rows[1].rel as number).toBeGreaterThan(t.rows[0].rel as number);
  });
  it('no order up to 8 helps at OSR 2', () => {
    const r = run({ solveFor: 'l', targetAs: 'sqnr', sqnr: 60, osr: 2 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The target (60.00 dB) is above what any order up to 8 reaches at OSR 2 (10.79 dB at order 0).');
  });
});

describe('oversampling snr: errors (§5b)', () => {
  const err = (p: Partial<OsState>, msg: string) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('no-solution and input errors', () => {
    err({ solveFor: 'osr', targetAs: 'sqnr', sqnr: 300, l: 0 }, 'The target (300.00 dB) would need an oversampling ratio of 1.67 × 10²⁹, more than this calculator accepts (1 000 000).');
    err({ solveFor: 'n', targetAs: 'sqnr', sqnr: 300 }, 'The quantizer would need 34.18 bits, more than this calculator accepts (24 bits).');
    err({ solveFor: 'osr', targetAs: 'enob', enob: 500 }, 'The target (3012.06 dB, 500 bits) is outside the range this calculator handles.');
    err({ osr: 1e6, bw: 1e9 }, 'The modulator clock would be 2.00 × 10¹⁵ Hz, more than this calculator accepts (10 THz).');
    err({ n: 0 }, 'Quantizer bits must be a whole number of at least 1.');
    err({ l: 1.5 }, 'Noise-shaping order must be a whole number, 0 or more.');
    err({ osr: 0.5 }, 'Oversampling ratio (0.5) must be at least 1.');
    err({ bw: 0 }, 'Signal bandwidth must be more than 0.');
    err({ rateAs: 'fs', fs: 0 }, 'Modulator clock must be more than 0.');
    err({ ain: 1 }, 'Input level (1 dBFS) cannot be above 0 dBFS.');
    err({ osr: NaN }, 'Oversampling ratio is not a number.');
  });
});

describe('oversampling snr: examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = run(ex.state);
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
      checkReport(r, ex.id);
    }
  });
  it('fuzz: 400 random states over every field range and option', () => {
    const f = fuzz(def, 400, 9, (st, a, rnd) => (st[st.targetAs] = res(a, st.targetAs) + (rnd() - 0.5) * (st.targetAs === 'sqnr' ? 20 : 3)));
    expect(f.byOpt.sqnr).toBeGreaterThan(80); // the rest: a clock above 10 THz (huge band × OSR), refused with its own message
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(4);
  });
});
