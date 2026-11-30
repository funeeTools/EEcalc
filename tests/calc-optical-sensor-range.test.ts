import { describe, expect, it } from 'vitest';
import { def, type OsrState } from '@/calculators/optical-sensor-range/def';
import { beamOrder, received, totalPower } from '@/calculators/optical-sensor-range/model';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<OsrState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);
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

describe('optical sensor range: textbook radiometry (McCluney ch. 2–3)', () => {
  it('a Lambertian emitter (φ½ = 60°, m = 1) radiates Φ = π·I₀', () => {
    expect(beamOrder(Math.PI / 3)).toBeCloseTo(1, 12);
    expect(totalPower(0.1, 1)).toBeCloseTo(Math.PI * 0.1, 14);
  });
  it('small target: P_r → ρ·A_r·I₀·A_t/(π·d⁴); large target, narrow beam: P_r → ρ·A_r·P_e/(π·d²)', () => {
    const at = Math.PI * 0.001 ** 2;
    const l = { i0: 0.5, m: beamOrder((5 * Math.PI) / 180), rho: 0.5, diam: 0.002, ar: 1e-5, fov: Math.PI / 2 };
    expect(received(l, 2) / ((0.5 * 1e-5 * 0.5 * at) / (Math.PI * 16))).toBeCloseTo(1, 4); // O((m+5)·α²) correction
    const w = { ...l, m: 2000, diam: Infinity };
    expect(received(w, 2) / ((0.5 * 1e-5 * totalPower(0.5, 2000)) / (Math.PI * 4))).toBeCloseTo(1, 2);
  });
});

describe('optical sensor range: independent Python re-implementation (brute-force disc integral, bisection)', () => {
  it('defaults (TSAL6200 100 mA, BPW34, white wall at 0.5 m): I_s 101.587 nA, SNR 59.533 dB, I_req 1.05684 nA, P_e 27.394 mW', () => {
    const r = run({});
    expect(res(r, 'is') / 1.0158728317618128e-7).toBeCloseTo(1, 6);
    expect(res(r, 'snr')).toBeCloseTo(59.53310841723819, 4);
    expect(res(r, 'ireq') / 1.0568410576333217e-9).toBeCloseTo(1, 10);
    expect(res(r, 'pe') / 0.027394186642185365).toBeCloseTo(1, 6);
  });
  it('grey card, 1 A pulses: maximum range 5.28053 m', () => {
    expect(res(run(ex('grey-range')), 'd') / 5.280527805115763).toBeCloseTo(1, 6);
  });
  it('2 cm target, ±3° beam at 1 m: I_s 214.323 pA', () => {
    expect(res(run(ex('small-target')), 'is') / 2.1432274107991546e-10).toBeCloseTo(1, 5);
  });
  it('intensity for a grey card at 5 m: 537.943 mW/sr', () => {
    expect(res(run(ex('ie-needed')), 'ie') / 0.5379434098407523).toBeCloseTo(1, 6);
  });
});

describe('optical sensor range: physics', () => {
  it('a wall falls as 1/d², a small target as 1/d⁴ far away', () => {
    const w = (d: number) => res(run({ d }), 'is');
    expect(w(1) / w(2)).toBeCloseTo(4, 9);
    const t = (d: number) => res(run({ diam: 0.001, d }), 'is');
    expect(t(5) / t(10)).toBeCloseTo(16, 3);
  });
  it('range scales as √ρ on a wall when noise is set by the amplifier', () => {
    const r = (rho: number) => res(run({ solveFor: 'range', rho, eamb: 0, idark: 0, crit: 'current', imin: 1e-9 }), 'd');
    expect(r(90) / r(18)).toBeCloseTo(Math.sqrt(5), 9);
  });
  it('a narrower field of view collects less ambient light', () => {
    expect(res(run({ fov: 10 }), 'ia')).toBeLessThan(res(run({}), 'ia'));
  });
});

describe('optical sensor range: solve round trips', () => {
  it('range → analysis at that distance gives a margin of 1; intensity → analysis gives a margin of 1', () => {
    const a = run(ex('grey-range'));
    expect(Math.abs(res(run({ ...ex('grey-range'), solveFor: 'signal', d: res(a, 'd') }), 'margin') - 1)).toBeLessThan(1e-6);
    const b = run(ex('ie-needed'));
    expect(Math.abs(res(run({ ...ex('ie-needed'), solveFor: 'signal', ie: res(b, 'ie') }), 'margin') - 1)).toBeLessThan(1e-6);
    // the analysed margin as the target of the range solve gives back the distance (harness round trip)
    const c = run({});
    expect(Math.abs(res(run({ solveFor: 'range', margin: res(c, 'margin') }), 'd') / 0.5 - 1)).toBeLessThan(1e-6);
    // and solving the range from that state returns the distance already entered
    expect(Math.abs(res(run({ ...ex('ie-needed'), solveFor: 'range', ie: res(b, 'ie') }), 'd') / 5 - 1)).toBeLessThan(1e-6);
  });
});

describe('optical sensor range: errors and warnings', () => {
  it('too weak at any distance', () => {
    const r = run({ solveFor: 'range', ie: 1e-9, crit: 'current', imin: 1e-3 });
    expect(r.error).toBe('The signal is too weak at any distance: even at 0.1 mm it is 35.3 nA, below the 1.5 mA needed for 1 mA of signal.');
    expect(r.errorDetail!.length).toBeGreaterThan(2);
  });
  it('still detects at 10 km', () => {
    const r = run({ solveFor: 'range', ie: 1e4, ar: 1, crit: 'current', imin: 1e-15, eamb: 0 });
    expect(r.error).toBe('The signal still meets the criterion at 10 km (4.7 µA against 1.5 fA needed), farther than this page models.');
  });
  it('intensity beyond any emitter', () => {
    const r = run({ solveFor: 'ie', d: 1e4, rho: 0.01, ar: 1e-10 });
    expect(r.error).toBe('Detection at 10 km would need a radiant intensity of 287 TW/sr, beyond any LED or laser diode (this page accepts up to 10 kW/sr).');
  });
  it('a non-number from the API is an input error', () => {
    expect(def.compute({ ...def.defaults(), ie: NaN }).error).toBe('Radiant intensity is not a number.');
  });
  it('warns when short of margin, at centimetre range and under strong ambient light', () => {
    expect(run(ex('small-target')).warnings[0]).toMatch(/^At 1 m the signal/);
    expect(run({ d: 0.01 }).warnings.some((w) => w.startsWith('At a few centimetres'))).toBe(true);
    expect(run(ex('sunlight')).warnings.some((w) => w.startsWith('Ambient light gives'))).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('optical sensor range: examples and fuzz', () => {
  it('first example is the defaults and every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      checkReport(r, e.id);
    }
  });
  it('fuzz: 330 random states over every field range and option', () => {
    const f = fuzz(def, 330, 9, (st, a, rnd) => {
      const dm = res(a, 'dMax');
      if (st.solveFor === 'ie' && Number.isFinite(dm)) st.d = Math.min(1e4, Math.max(1e-4, dm * 10 ** ((rnd() - 0.5) * 2)));
      if (st.solveFor === 'range') st.margin = res(a, 'margin') * 10 ** ((rnd() - 0.5) * 2);
      if (st.solveFor === 'ie') st.margin = 1 + rnd();
    });
    // random parts often need more than 10 kW/sr for the intensity solve (a legitimate error), so fewer pass there
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(10);
  });
});
