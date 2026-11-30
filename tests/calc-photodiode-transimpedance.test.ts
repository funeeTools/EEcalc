import { describe, expect, it } from 'vitest';
import { PDS, def, type TiaState } from '@/calculators/photodiode-transimpedance/def';
import { cfButterworth, cfSboa055, coeffs } from '@/calculators/photodiode-transimpedance/model';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<TiaState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;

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

describe('photodiode TIA: published worked example', () => {
  it('TI SBOA268B: R1 = 5 V / 50 µA = 100 kΩ; C1 = 150 pF needs GBW > 11.03 kHz (SBOA055 eq. 5 gives C_f = 150 pF back); f_p ≈ 10.6 kHz', () => {
    const r = run(ex('sboa268'));
    expect(r.ok).toBe(true);
    expect(res(r, 'rf')).toBeCloseTo(100e3, 6);
    expect(cfSboa055(100e3, 6e-12, 11.03e3)).toBeCloseTo(150.06e-12, 13);
    // with a 1.2 MHz op-amp the corner is R_f·C_f: 1/(2π·100 kΩ·150 pF) = 10.61 kHz
    expect(res(r, 'bw') / (1 / (2 * Math.PI * 100e3 * 150e-12))).toBeCloseTo(1, 2);
  });
});

describe('photodiode TIA: independent Python re-implementation (nodal analysis, bisection, Simpson)', () => {
  it('defaults (S5971 + OPA380): R_f 333.33 kΩ, C_f 0.28392 pF, f₋₃dB 2.33465 MHz, φ_m 65.81°, v_n 1.11888 mV, SNR 71.065 dB', () => {
    const r = run({});
    expect(res(r, 'rf')).toBeCloseTo(333333.3333, 3);
    expect(res(r, 'cf') / 2.839196360357266e-13).toBeCloseTo(1, 9);
    expect(res(r, 'bw') / 2334645.0070580915).toBeCloseTo(1, 7);
    expect(res(r, 'pm')).toBeCloseTo(65.80954881201008, 6);
    expect(res(r, 'vn') / 0.001118884193014844).toBeCloseTo(1, 4);
    expect(res(r, 'snr')).toBeCloseTo(71.06549705823204, 3);
  });
  it('BPW34 at 0 V with R_sh = 1 GΩ, 1 MΩ: C_f 0.51365 pF, f₋₃dB 436.689 kHz, v_n 1.00674 mV', () => {
    const r = run(ex('bpw34-pv'));
    expect(res(r, 'cf') / 5.136521953166972e-13).toBeCloseTo(1, 9);
    expect(res(r, 'bw') / 436688.6266819792).toBeCloseTo(1, 7);
    expect(res(r, 'vn') / 0.0010067402531087483).toBeCloseTo(1, 4);
  });
  it('OPA657 at 45° phase margin: C_f 0.45760 pF, f₋₃dB 38.764 MHz, v_n 2.02447 mV', () => {
    const r = run(ex('opa657-fast'));
    expect(res(r, 'pm')).toBeCloseTo(45, 6);
    expect(res(r, 'cf') / 4.576013702433182e-13).toBeCloseTo(1, 7);
    expect(res(r, 'bw') / 38764008.337565996).toBeCloseTo(1, 6);
    expect(res(r, 'vn') / 0.0020244747353357732).toBeCloseTo(1, 4);
  });
  it('GBW for 1 MHz (25 pF, 100 kΩ, Butterworth): 19.9623 MHz', () => {
    const r = run(ex('gbw-for-bw'));
    expect(res(r, 'gbw') / 19962347.76348783).toBeCloseTo(1, 8);
  });
});

describe('photodiode TIA: physics', () => {
  it('Butterworth C_f gives Q = 1/√2 exactly and tends to √(C_i/(π R_f GBW)) for a large C_i', () => {
    for (const [rf, ci, rsh, gbw] of [[1e5, 1e-11, Infinity, 1e7], [1e6, 7e-11, 1e8, 9e7], [1e4, 3e-11, 1e6, 1.6e9]]) {
      const cf = cfButterworth(rf, ci, rsh, gbw);
      expect(coeffs({ rf, cf, ci, rsh, gbw }).q).toBeCloseTo(Math.SQRT1_2, 12);
    }
    expect(cfButterworth(1e6, 1e-9, Infinity, 1e8) / Math.sqrt(1e-9 / (Math.PI * 1e6 * 1e8))).toBeCloseTo(1, 3);
    expect(cfButterworth(1e3, 1e-13, Infinity, 1e5)).toBe(0); // already damped
  });
  it('more diode capacitance: less bandwidth and more output noise', () => {
    const a = run({ solveFor: 'vout', cd: 3e-12 });
    const b = run({ solveFor: 'vout', cd: 30e-12 });
    expect(res(b, 'bw')).toBeLessThan(res(a, 'bw'));
    expect(res(b, 'vn_en')).toBeGreaterThan(res(a, 'vn_en'));
  });
  it('a noise-free op-amp and dark current leave R_f thermal + signal shot noise; a filter cuts it', () => {
    const r = run({ en: 0, inoise: 0, idark: 0 });
    expect(res(r, 'vn_en')).toBe(0);
    const f = run({ en: 0, inoise: 0, idark: 0, fn: 1e3 });
    // well below f₋₃dB the densities are flat: v² = (4kT/R_f + 2qI_p)·R_f²·f_N
    const rf = res(f, 'rf');
    const v = Math.sqrt(((4 * 1.380649e-23 * 298.15) / rf + 2 * 1.602176634e-19 * 12e-6) * rf * rf * 1e3);
    expect(res(f, 'vn') / v).toBeCloseTo(1, 4);
  });
});

describe('photodiode TIA: solve round trips', () => {
  it('R_f → analysis recovers the output swing', () => {
    const a = run({});
    const b = run({ solveFor: 'vout', rf: res(a, 'rf') });
    expect(Math.abs(res(b, 'vout') - 4)).toBeLessThan(1e-6 * 4);
  });
  it('GBW → analysis recovers the target bandwidth', () => {
    for (const mode of ['bw', 'pm45', 'manual'] as const) {
      const a = run({ ...ex('gbw-for-bw'), cfMode: mode, cf: 2e-12, bw: 0.8e6 });
      expect(a.ok, mode).toBe(true);
      const b = run({ ...ex('gbw-for-bw'), cfMode: mode, cf: 2e-12, solveFor: 'vout', gbw: res(a, 'gbw') });
      expect(Math.abs(res(b, 'bw') / 0.8e6 - 1), mode).toBeLessThan(1e-6);
    }
  });
});

describe('photodiode TIA: errors and warnings', () => {
  it('target bandwidth beyond any op-amp with the entered C_f', () => {
    const r = run({ solveFor: 'gbw', cfMode: 'manual', cf: 100e-12, rf: 1e6, bw: 1e6 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The bandwidth you need (1 MHz) is out of reach: no op-amp up to 100 GHz gets above 1.59 kHz.');
    expect(r.errorDetail!.length).toBeGreaterThan(2);
  });
  it('target bandwidth below the slowest op-amp', () => {
    const r = run({ solveFor: 'gbw', rf: 1e3, bw: 1 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The bandwidth you need (1 Hz) is below what even a 1 kHz op-amp gives (1 kHz).');
  });
  it('a non-number from the API is an input error', () => {
    const r = def.compute({ ...def.defaults(), popt: NaN });
    expect(r.error).toBe('Optical power is not a number.');
  });
  it('warns below the minimum stable gain, at low phase margin and near GBW', () => {
    expect(run({ ...ex('opa657-fast'), cfMode: 'manual', cf: 10e-12 }).warnings.some((w) => w.startsWith('The high-frequency noise gain'))).toBe(true);
    expect(run({ solveFor: 'vout', cfMode: 'manual', cf: 0 }).warnings.some((w) => w.startsWith('Phase margin is only'))).toBe(true);
    expect(run({ solveFor: 'vout', rf: 100, cd: 0, ccm: 0, cdiff: 0, cs: 0.1e-12 }).warnings.some((w) => w.startsWith('The bandwidth is close to'))).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('photodiode TIA: examples and fuzz', () => {
  it('first example is the defaults and every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      checkReport(r, e.id);
    }
  });
  it('fuzz: 360 random states over every field range and option', () => {
    const f = fuzz(def, 360, 5, (st, a, rnd) => {
      if (st.solveFor === 'gbw') st.bw = res(a, 'bw') * 10 ** ((rnd() - 0.5) * 1);
    });
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(20);
  });
  it('compute is fast (< 50 ms)', () => {
    const t = performance.now();
    run(ex('bpw34-pv'));
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('photodiode TIA: review regressions (2026-11-30)', () => {
  it('an output beyond the op-amp swing is an error when it is the design target', () => {
    const r = run({ vout: 5 });
    expect(r.error).toBe('Output at max power (5 V) is more than the op-amp’s output swing (4.4 V).');
    expect(r.errorDetail!.length).toBeGreaterThan(2);
  });
  it('1 mW on an OPA380 at 333 kΩ clips: warning, and no SNR from the clipped output', () => {
    const r = run({ solveFor: 'vout', popt: 1e-3, rf: 333.3e3 });
    expect(r.ok).toBe(true);
    expect(r.warnings[0]).toMatch(/^The output at max power \(200 V\) is beyond the op-amp’s swing \(4\.4 V\)/);
    expect(res(r, 'snr')).toBeNull();
    expect(r.results.find((x) => x.key === 'snr')!.display).toBe('— (output clips)');
  });
  it('photodiode presets carry the reverse bias their capacitance is specified at', () => {
    expect(PDS['S5971, 10 V reverse']!.vbias).toBe(10);
    expect(PDS['BPW34, 3 V reverse']!.vbias).toBe(3);
    expect(PDS['BPW34, 0 V (photovoltaic)']!.vbias).toBe(0);
    expect(def.defaults().vbias).toBe(10);
  });
});
