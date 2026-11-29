import { describe, expect, it } from 'vitest';
import { def, type SnrState } from '@/calculators/snr-calculator/def';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<SnrState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);
const bare: Partial<SnrState> = { others: [], ts: 290, r: 50, rb: 1e6, bps: 1, bw: 1e6 };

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

describe('snr calculator: published values', () => {
  it('Pozar §10.2: kT₀ at 290 K is −173.98 dBm/Hz, so 0 dB NF in 1 MHz gives −113.98 dBm', () => {
    const r = run({ ...bare, sigAs: 'dbm', sDbm: -100, noiseAs: 'nf', nf: 0 });
    expect(res(r, 'n0')).toBeCloseTo(-173.975187, 5); // Python: −173.97518719
    expect(res(r, 'noiseDbm')).toBeCloseTo(-113.975187, 5);
    expect(res(r, 'snr')).toBeCloseTo(13.975187, 5);
  });
  it('Sklar §4.3 / Table 9.x: BPSK needs Eb/N0 = 9.6 dB at BER 1e-5 → sensitivity −109.38 dBm at 100 kb/s with NF 5 dB', () => {
    const ex = def.examples!.find((e) => e.id === 'sens')!;
    const r = run(ex.state);
    // S = Eb/N0 + 10·log10(R_b) + kT₀F = 9.6 + 50 + (−173.975 + 5)
    expect(res(r, 'sDbm')).toBeCloseTo(9.6 + 50 - 173.975187 + 5, 6);
  });
  it('GPS L1 C/A at −130 dBm with a 2 dB NF gives C/N0 = 41.98 dB-Hz (Python)', () => {
    const r = run(def.examples!.find((e) => e.id === 'gps')!.state);
    expect(res(r, 'cn0')).toBeCloseTo(41.975187, 5);
  });
  it('Shannon limit: Eb/N0 below −1.59 dB is flagged', () => {
    const r = run({ ...bare, sDbm: -140, noiseAs: 'nf', nf: 3, rb: 1e6 });
    expect(r.warnings.some((w) => w.includes('Shannon limit of −1.59 dB'))).toBe(true);
  });
});

describe('snr calculator: independent Python re-implementation', () => {
  it('default receiver: SNR 14.9148 dB with three noise sources (Python 14.914795)', () => {
    const r = run({});
    expect(res(r, 'snr')).toBeCloseTo(14.914795, 5);
    expect(res(r, 'limitedBy')).toBe('Receiver (NF)' as unknown as number);
    expect(res(r, 'ebn0')).toBeCloseTo(14.914795 - 10 * Math.log10(1.5), 5);
    expect(res(r, 'esn0')).toBeCloseTo(14.914795 - 10 * Math.log10(1.5) + 10 * Math.log10(2), 5);
  });
  it('a cold source: N = kB(T_s + (F − 1)T₀), not kT₀BF', () => {
    const r = run({ ...bare, noiseAs: 'nf', nf: 1, ts: 50 });
    const n = 1.380649e-23 * 1e6 * (50 + (10 ** 0.1 - 1) * 290);
    expect(res(r, 'noiseDbm')).toBeCloseTo(10 * Math.log10(n / 1e-3), 9);
  });
  it('voltages: 1 V over 4 nV/√Hz + 4.07 nV/√Hz + 2 µV in 20 kHz is 113.32 dB, independent of R', () => {
    const ex = def.examples!.find((e) => e.id === 'audio')!;
    const a = res(run(ex.state), 'snr');
    const b = res(run({ ...ex.state, r: 600 }), 'snr');
    const n = (16e-18 + 4.07e-9 ** 2) * 2e4 + 4e-12;
    expect(a).toBeCloseTo(10 * Math.log10(1 / n), 9);
    expect(b).toBeCloseTo(a, 9);
  });
});

describe('snr calculator: solve round trips', () => {
  const opts = ['sig', 'noise', 'bw'] as const;
  for (const forms of [
    { sigAs: 'dbm', noiseAs: 'nf', targetAs: 'snr' },
    { sigAs: 'v', noiseAs: 'vhz', targetAs: 'ebn0' },
    { sigAs: 'w', noiseAs: 'dbmhz', targetAs: 'cn0' },
    { sigAs: 'dbm', noiseAs: 'v', targetAs: 'esn0' },
  ] as const)
    for (const k of opts) {
      it(`${k} with ${forms.sigAs}/${forms.noiseAs}, target ${forms.targetAs}`, () => {
        const base = { ...def.defaults(), ...forms } as SnrState;
        const a = runCompute(def, structuredClone(base) as any);
        const value = res(a, forms.targetAs);
        const tgt = value + (k === 'bw' && forms.targetAs === 'snr' ? 3 : -3);
        const st = { ...structuredClone(base), solveFor: k, [forms.targetAs]: tgt } as any;
        const r = runCompute(def, st);
        expect(r.ok, r.error).toBe(true);
        const back = runCompute(def, { ...st, solveFor: 'snr' });
        expect(res(back, forms.targetAs)).toBeCloseTo(tgt, 6);
      });
    }
});

describe('snr calculator: given-as switches keep the answer', () => {
  it('signal dBm → W → V and noise forms → same SNR', () => {
    const s = def.defaults() as any;
    const ref = res(runCompute(def, s), 'snr');
    for (const f of ['w', 'v', 'dbm']) {
      s.sigAs = f;
      expect(res(runCompute(def, s), 'snr')).toBeCloseTo(ref, 9);
    }
    for (const f of ['dbm', 'v', 'dbmhz', 'vhz', 'nf']) {
      s.noiseAs = f;
      expect(res(runCompute(def, s), 'snr'), f).toBeCloseTo(ref, 9);
    }
    s.others[0].form = 'vhz';
    expect(res(runCompute(def, s), 'snr')).toBeCloseTo(ref, 9);
  });
});

describe('snr calculator: sanity', () => {
  it('two equal sources are 3.01 dB worse; one 10 dB lower adds 0.41 dB', () => {
    const one = res(run({ ...bare, noiseAs: 'dbm', nDbm: -100, sDbm: -80 }), 'snr');
    const two = res(run({ ...bare, noiseAs: 'dbm', nDbm: -100, sDbm: -80, others: [{ name: 'b', form: 'dbm', p: -100, v: 0, d: -160, e: 0 }] }), 'snr');
    const tenth = res(run({ ...bare, noiseAs: 'dbm', nDbm: -100, sDbm: -80, others: [{ name: 'b', form: 'dbm', p: -110, v: 0, d: -170, e: 0 }] }), 'snr');
    expect(one - two).toBeCloseTo(10 * Math.log10(2), 9);
    expect(one - tenth).toBeCloseTo(10 * Math.log10(1.1), 9);
  });
  it('SNR falls 10 dB per decade of B for density noise; C/N0 stays', () => {
    const a = run({ ...bare, noiseAs: 'dbmhz', nD: -170, bw: 1e5 });
    const b = run({ ...bare, noiseAs: 'dbmhz', nD: -170, bw: 1e6 });
    expect(res(a, 'snr') - res(b, 'snr')).toBeCloseTo(10, 9);
    expect(res(a, 'cn0')).toBeCloseTo(res(b, 'cn0'), 9);
  });
  it('ENOB equivalent = (SNR − 1.76)/6.02', () => {
    const r = run({});
    expect(res(r, 'enob')).toBeCloseTo((res(r, 'snr') - 10 * Math.log10(1.5)) / (20 * Math.log10(2)), 9);
  });
  it('bit rate above the Shannon capacity is warned', () => {
    const r = run({ ...bare, sDbm: -100, noiseAs: 'nf', nf: 0, rb: 10e6 });
    expect(r.warnings.some((w) => w.includes('above the Shannon capacity'))).toBe(true);
  });
  it('symbol rate above B gives a note', () => {
    const r = run({ ...bare, rb: 4e6, bps: 2 });
    expect(r.notes.some((w) => w.includes('symbol rate'))).toBe(true);
  });
});

describe('snr calculator: errors (§5b)', () => {
  const err = (p: Partial<SnrState>, msg: string) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('no-solution paths', () => {
    err({ solveFor: 'noise', targetAs: 'snr', snr: 30 }, 'The other noise sources (−107.9 dBm) already use up the noise the target allows (−120.0 dBm).');
    err({ ...bare, solveFor: 'noise', targetAs: 'snr', snr: 20, sDbm: -100, noiseAs: 'nf', ts: 290 }, 'Even a noiseless receiver gets more noise from the source (−114.0 dBm at 290 K) than the target leaves for it (−120.0 dBm).');
    err({ ...bare, solveFor: 'bw', targetAs: 'snr', snr: 10, noiseAs: 'dbm', nDbm: -110 }, 'The SNR does not depend on the bandwidth here: every noise source is given as a fixed power.');
    err({ ...bare, solveFor: 'bw', targetAs: 'cn0', cn0: 60, noiseAs: 'nf' }, 'The C/N0 does not depend on the bandwidth here: every noise source is a density.');
    err({ ...bare, solveFor: 'bw', targetAs: 'snr', snr: 30, sDbm: -100, noiseAs: 'nf', nf: 3, others: [{ name: 'x', form: 'dbm', p: -125, v: 0, d: 0, e: 0 }] }, 'The SNR target (30.00 dB) is above what these noise sources allow even in a 1 Hz bandwidth (25.00 dB).');
    err({ ...bare, solveFor: 'bw', targetAs: 'snr', snr: -50, sDbm: -10, noiseAs: 'nf', nf: 3 }, 'The SNR target (−50.00 dB) is already met at every bandwidth from 1 Hz to 1 THz (it is at least 40.98 dB).');
    err({ ...bare, noiseAs: 'nf', nf: 0, ts: 0 }, 'The total noise is zero, so the signal-to-noise ratio is infinite.');
  });
  it('input errors', () => {
    err({ bw: 0 }, 'Noise bandwidth must be more than 0.');
    err({ rb: -1 }, 'Bit rate must be more than 0.');
    err({ sigAs: 'v', sV: 0, r: 50 }, 'Signal voltage (rms) must be more than 0.');
    err({ noiseAs: 'v', nV: 0, sigAs: 'dbm' }, 'Noise voltage (rms) must be more than 0.');
    err({ nf: -1 }, 'Noise figure cannot be below 0 dB.');
    err({ ts: -5 }, 'Source temperature cannot be below 0 K.');
    err({ bps: 1.5 }, 'Bits per symbol must be a whole number of at least 1.');
    err({ sDbm: NaN }, 'Signal power is not a number.');
    err({ others: [{ name: 'x', form: 'v', p: 0, v: -1, d: 0, e: 0 }] }, 'Noise source 2 (x) cannot be negative.');
  });
});

describe('snr calculator: examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = run(ex.state);
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
      checkReport(r, ex.id);
    }
  });
  it('fuzz: 400 random states over every field range and option', () => {
    const f = fuzz(def, 400, 7, (st, a, rnd) => (st[st.targetAs] = res(a, st.targetAs) + (rnd() - 0.5) * 20));
    expect(f.byOpt.snr).toBe(100); // analysis of in-range inputs always has an answer
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(4);
  });
  it('compute is fast (< 50 ms) for the bandwidth solve', () => {
    const t = performance.now();
    run({ solveFor: 'bw', targetAs: 'snr', snr: 12 });
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('snr calculator: mode-switch regressions', () => {
  const field = (k: string): any => {
    const walk = (fs: FieldSpec[]): any => {
      for (const f of fs) {
        if ((f as any).key === k && f.kind === 'number') return f;
        if (f.kind === 'section' || f.kind === 'group') {
          const x = walk(f.fields);
          if (x) return x;
        }
      }
    };
    return walk(def.fields);
  };
  it('◎ bandwidth with only densities and an Eb/N0 target switches the target to SNR (harness: error after switch)', () => {
    const st = { ...def.defaults(), ...structuredClone(def.examples!.find((e) => e.id === 'sens')!.state) } as any;
    runCompute(def, st);
    field('bw').onSolve(st, st);
    expect(st.targetAs).toBe('snr');
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'bw')).toBeCloseTo(200e3, 3);
  });
  it('clicking the green C/N0 row while solving B with only densities moves the solve to the signal', () => {
    const st = { ...def.defaults(), ...bare, noiseAs: 'nf', solveFor: 'bw', targetAs: 'snr', snr: 10 } as any;
    field('cn0').onUnsolve(st, st);
    expect(st.targetAs).toBe('cn0');
    expect(st.solveFor).toBe('sig');
    expect(runCompute(def, st).ok).toBe(true);
  });
  it('a form that another box cannot show is clamped to that box (2.97 V of noise across 50 Ω is +52 dBm, fine; 1 MV across 1 mΩ is not)', () => {
    const st = { ...def.defaults(), sigAs: 'v', sV: 1e6, r: 1e-3, rUnit: 'mΩ' } as any;
    runCompute(def, st);
    expect(st.sDbm).toBe(100);
    expect(st.sW).toBe(1e7);
  });
});

describe('snr calculator: harness regressions (2)', () => {
  it('bandwidth solve sees a tiny density next to a large fixed power (it was lost in a subtraction)', () => {
    const st = { ...def.defaults(), ...bare, noiseAs: 'v', nV: 0.27, sigAs: 'dbm', sDbm: 30, others: [{ name: 'adc', form: 'vhz', p: 0, v: 0, d: 0, e: 1e-12 }] } as any;
    const a = runCompute(def, structuredClone(st));
    const r = runCompute(def, { ...st, solveFor: 'bw', targetAs: 'snr', snr: res(a, 'snr') });
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'bw')).toBeCloseTo(1e6, 0);
  });
  it('◎ main noise when it is far below the others keeps it, instead of "the others use up the budget"', () => {
    const st = { ...def.defaults(), ...bare, noiseAs: 'dbm', nDbm: -250, others: [{ name: 'x', form: 'dbm', p: -100, v: 0, d: 0, e: 0 }] } as any;
    const a = runCompute(def, structuredClone(st));
    const r = runCompute(def, { ...st, solveFor: 'noise', targetAs: 'snr', snr: res(a, 'snr') });
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'nDbm')).toBeCloseTo(-250, 6);
  });
});

describe('snr calculator: review regressions (2026-11-29)', () => {
  it('no section note on the target section (§4)', () => {
    const sec = def.fields.find((f) => f.kind === 'section' && f.title === 'Signal-to-noise') as any;
    expect(sec.note).toBeUndefined();
  });
  it('the correlated-noise note is unambiguous: 3 dB above the power sum, 6 dB above one source', async () => {
    const { theory } = await import('@/calculators/snr-calculator/theory');
    const note = run({}).notes.find((n) => n.includes('correlated'))!;
    for (const t of [note, theory.sections.map((x) => x.html).join(' ')]) {
      expect(t).toMatch(/3 dB above their power sum/);
      expect(t).not.toMatch(/up to 6 dB/);
    }
  });
});
