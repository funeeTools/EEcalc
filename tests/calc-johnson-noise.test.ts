import { describe, expect, it } from 'vitest';
import { def, type JnState } from '@/calculators/johnson-noise/def';
import { debye1, planckFactor } from '@/calculators/johnson-noise/model';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<JnState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);
const K = 1.380649e-23;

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

describe('johnson noise: published values', () => {
  it('Johnson 1928 / Nyquist 1928: 1 kΩ at 300 K is 4.07 nV/√Hz, 4.07 µV rms in 1 MHz (Python 4.0703548e-6)', () => {
    const r = run({});
    expect(res(r, 'vn')).toBeCloseTo(4.070354775692163e-6, 15);
    expect(res(r, 'en')).toBeCloseTo(4.070354775692163e-9, 18);
  });
  it('Pozar §10.1: available power kTB at 290 K is −173.98 dBm/Hz, −113.98 dBm in 1 MHz, independent of R', () => {
    const r = run(def.examples!.find((e) => e.id === 'ktb-50')!.state);
    expect(res(r, 'pAvailDbm')).toBeCloseTo(-113.975187, 5);
    expect(res(r, 'n0')).toBeCloseTo(-173.975187, 5);
    expect(res(r, 'vn')).toBeCloseTo(Math.sqrt(4 * K * 290 * 50 * 1e6) / 2, 15);
  });
  it('Gray, Hurst, Lewis & Meyer ch. 11: kT/C of 1 pF at 300 K is 64.4 µV rms (Python 6.4357960e-5)', () => {
    const r = run(def.examples!.find((e) => e.id === 'ktc-1p')!.state);
    expect(res(r, 'ktc')).toBeCloseTo(6.435795988065502e-5, 13);
    expect(res(r, 'vn') / res(r, 'ktc')).toBeGreaterThan(0.9999); // B ≫ 1/(4RC)
  });
});

describe('johnson noise: independent Python re-implementation', () => {
  it('resistor for 1 nV/√Hz at 300 K: 60.358 Ω', () => {
    const r = run(def.examples!.find((e) => e.id === 'r-for-density')!.state);
    expect(res(r, 'r1')).toBeCloseTo(60.35808763366601, 8);
  });
  it('Planck factor D(X)/X against brute-force Simpson (Python)', () => {
    const py: [number, number][] = [[0.01, 0.9975027777750082], [0.5, 0.8819271567906085], [1, 0.7775046341122508], [2, 0.6069472846098103], [24, 0.06853891941268066]];
    for (const [x, v] of py) expect(debye1(x) / x).toBeCloseTo(v, 12);
    expect(planckFactor(1e6, 300)).toBeCloseTo(1, 6); // 1 − X/4, X = 1.6e-7
  });
  it('20 mK, 50 Ω, 10 GHz matched: classical 371.57 nV, Planck −11.64 dB (Python X = 23.996)', () => {
    const r = run(def.examples!.find((e) => e.id === 'cryo')!.state);
    expect(res(r, 'vn')).toBeCloseTo(3.715708546159131e-7, 15);
    expect(res(r, 'xB')).toBeCloseTo(23.996215366831102, 9);
    expect(res(r, 'vnPlanck') / res(r, 'vn')).toBeCloseTo(Math.sqrt(debye1(23.996215366831102) / 23.996215366831102), 12);
    expect(r.warnings[0]).toMatch(/^Quantum regime/);
  });
});

describe('johnson noise: physics', () => {
  it('series and parallel pairs have the noise of the equivalent resistor', () => {
    const p = run({ net: 'parallel', r1: 10e3, r2: 10e3 });
    const s = run({ net: 'single', r1: 5e3 });
    expect(res(p, 'vn')).toBeCloseTo(res(s, 'vn'), 15);
    const q = run({ net: 'series', r1: 2e3, r2: 3e3 });
    expect(res(q, 'vn')).toBeCloseTo(res(s, 'vn'), 15);
  });
  it('the RC load tends to kT/C as B → ∞, whatever R', () => {
    for (const r1 of [10, 1e4, 1e7]) {
      const r = run({ load: 'cap', c: 10e-12, r1, b: 1e15 });
      expect(res(r, 'vn') / Math.sqrt((K * 300) / 10e-12)).toBeCloseTo(1, 4);
    }
  });
  it('the Planck correction is not shown at room temperature and radio frequencies', () => {
    const r = run({ b: 10e9 });
    expect(r.results.some((x) => x.key === 'vnPlanck')).toBe(false);
    expect(r.warnings).toEqual([]);
  });
  it('the matched load halves the voltage and delivers kTB', () => {
    const r = run({ load: 'matched' });
    expect(res(r, 'vn')).toBeCloseTo(res(run({}), 'vn') / 2, 15);
  });
});

describe('johnson noise: solve round trips', () => {
  const cases: [string, Partial<JnState>][] = [
    ['r1', { targetAs: 'vn', vn: 2e-6 }],
    ['r1', { targetAs: 'en', en: 3e-9, net: 'series', r2: 100 }],
    ['r1', { targetAs: 'vn', vn: 1e-6, net: 'parallel', r2: 1e4 }],
    ['b', { targetAs: 'vn', vn: 1e-6 }],
    ['t', { targetAs: 'en', en: 2e-9 }],
    ['c', { targetAs: 'vn', vn: 100e-6, load: 'cap', b: 1e12 }],
    ['r1', { targetAs: 'vn', vn: 20e-6, load: 'cap', b: 1e6, c: 1e-12 }],
  ];
  for (const [k, p] of cases)
    it(`${k} ${JSON.stringify(p)}`, () => {
      const st = { ...def.defaults(), ...p, solveFor: k } as any;
      const r = runCompute(def, st);
      expect(r.ok, r.error).toBe(true);
      const back = runCompute(def, { ...st, solveFor: 'vn' });
      const key = st.targetAs;
      expect(res(back, key) / (p as any)[key]).toBeCloseTo(1, 9);
    });
});

describe('johnson noise: errors (§5b)', () => {
  const err = (p: Partial<JnState>, msg: string) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('no-solution paths', () => {
    err({ solveFor: 'r1', targetAs: 'vn', vn: 1e-3, load: 'cap', c: 1e-12 }, 'The target (1 mV) is at or above the total kT/C noise of the capacitor (64.36 µV).');
    err({ solveFor: 'r1', targetAs: 'en', en: 1e-9, net: 'series', r2: 1e3 }, 'The target (1 nV/√Hz) is below the noise of the second resistor alone (4.07 nV/√Hz).');
    err({ solveFor: 'r1', targetAs: 'en', en: 1e-8, net: 'parallel', r2: 1e3 }, 'The target (10 nV/√Hz) is above the noise of the second resistor alone (4.07 nV/√Hz).');
    err({ solveFor: 't', targetAs: 'vn', vn: 1, r1: 1, b: 1 }, 'The target (1 V) is above what any temperature from 0.001 K to 100,000 K gives (2.35 nV).');
  });
  it('input errors', () => {
    err({ r1: 0 }, 'Resistance must be more than 0.');
    err({ net: 'series', r2: 0 }, 'Second resistor must be more than 0.');
    err({ t: 0 }, 'Temperature must be more than 0.');
    err({ b: -1 }, 'Bandwidth must be more than 0.');
    err({ load: 'cap', c: 0 }, 'Capacitance must be more than 0.');
    err({ solveFor: 'r1', targetAs: 'vn', vn: 0 }, 'Noise voltage (rms) must be more than 0.');
    err({ t: NaN }, 'Temperature is not a number.');
  });
});

describe('johnson noise: examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = run(ex.state);
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
      checkReport(r, ex.id);
    }
  });
  it('fuzz: 400 random states over every field range and option', () => {
    const f = fuzz(def, 400, 11, (st, a, rnd) => {
      if (st.solveFor === 'b' || st.solveFor === 'c') st.targetAs = 'vn';
      st[st.targetAs] = res(a, st.targetAs) * 10 ** ((rnd() - 0.5) * 2);
    });
    expect(f.byOpt.vn).toBe(80);
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(4);
  });
  it('compute is fast (< 50 ms) in the quantum regime with a capacitor', () => {
    const t = performance.now();
    run({ load: 'cap', t: 0.05, b: 1e11, c: 1e-15, r1: 50 });
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('johnson noise: review regressions (2026-11-29)', () => {
  it('available power uses the Planck form kTB·D(X)/X in the quantum regime: 20 mK, 10 GHz → −127.23 dBm, not −115.59', () => {
    const r = run(def.examples!.find((e) => e.id === 'cryo')!.state);
    const ktb = K * 0.02 * 10e9;
    const p = ktb * debye1(23.996215366831102) / 23.996215366831102;
    expect(res(r, 'pAvailDbm')).toBeCloseTo(10 * Math.log10(p / 1e-3), 6);
    expect(res(r, 'pAvailDbm')).toBeCloseTo(-127.23, 2);
    expect(res(r, 'pAvail')).toBeCloseTo(p, 25);
  });
  it('the zero-point term is not in any power or load voltage, only in the labelled symmetrized density', () => {
    const r = run(def.examples!.find((e) => e.id === 'cryo')!.state);
    expect(r.results.some((x) => x.key === 'vnCW')).toBe(false);
    const sym = r.results.find((x) => x.key === 'enSym')!;
    // 2R·hf·coth(hf/2kT) at f = 10 GHz, 20 mK, 50 Ω
    const h = 6.62607015e-34;
    const x = (h * 10e9) / (K * 0.02);
    expect(sym.value as number).toBeCloseTo(Math.sqrt((2 * 50 * h * 10e9) / Math.tanh(x / 2)), 18);
    expect(sym.note).toMatch(/no power/);
  });
  it('outside the quantum regime the Planck form equals kTB to rounding', () => {
    expect(res(run({}), 'pAvailDbm')).toBeCloseTo(10 * Math.log10((K * 300 * 1e6) / 1e-3), 5);
  });
});

/** Minimal DOM stand-in so a diagram can be drawn in node (as in calc-horn-antenna.test.ts). */
function fakeDocument() {
  const mk = (tag: string): any => {
    const n: any = { tag, attrs: {} as Record<string, string>, children: [] as any[], text: '' };
    n.setAttribute = (k: string, v: string) => (n.attrs[k] = String(v));
    n.getAttribute = (k: string) => n.attrs[k];
    n.appendChild = (c: any) => (n.children.push(c), c);
    n.append = (...cs: any[]) => cs.forEach((c) => n.children.push(c));
    n.insertBefore = (c: any) => (n.children.unshift(c), c);
    n.querySelector = (sel: string) => {
      const [t, c] = sel.split('.');
      const walk = (x: any): any => {
        for (const ch of x.children ?? []) {
          if (ch.tag === t && (ch.attrs?.class ?? '').split(' ').includes(c)) return ch;
          const r = walk(ch);
          if (r) return r;
        }
        return null;
      };
      return walk(n);
    };
    Object.defineProperty(n, 'textContent', { get: () => n.text + n.children.map((c: any) => c.textContent ?? '').join(''), set: (v: string) => (n.text = v) });
    return n;
  };
  return { createElementNS: (_ns: string, tag: string) => mk(tag), createTextNode: (t: string) => ({ tag: '#text', textContent: t, children: [] }) };
}
const svgTexts = (n: any): { cls: string; s: string }[] => [...(n.tag === 'text' ? [{ cls: n.attrs.class ?? '', s: n.textContent }] : []), ...(n.children ?? []).flatMap(svgTexts)];
function drawWithFakeDom<T>(draw: () => T): T {
  (globalThis as any).document = fakeDocument();
  try {
    return draw();
  } finally {
    delete (globalThis as any).document;
  }
}

describe('johnson noise: review regressions, drawing', () => {
  it('the diagram footer shows the Planck-form available power (−127.2 dBm at 20 mK, 10 GHz)', async () => {
    const { jnDiagram } = await import('@/calculators/johnson-noise/diagram');
    const st = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'cryo')!.state } as JnState;
    const t = svgTexts(drawWithFakeDom(() => jnDiagram(st, def.compute(st))));
    expect(t.some((x) => x.s.startsWith('Pav') && x.s.endsWith(' −127.2 dBm'))).toBe(true); // Pav + subscript separator
  });
});
