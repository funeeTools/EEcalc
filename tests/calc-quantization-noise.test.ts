import { describe, expect, it } from 'vitest';
import { def, type QnState } from '@/calculators/quantization-noise/def';
import { errorMoments, meanRipple, overloadPower } from '@/calculators/quantization-noise/model';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<QnState>) => runCompute(def, { ...def.defaults(), ...structuredClone(p) } as any);
const ideal = (n: number) => 20 * Math.log10(2) * n + 10 * Math.log10(1.5);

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

describe('quantization noise: published values', () => {
  it('ADI MT-001: 12-bit full-scale sine SQNR = 6.02·12 + 1.76 = 74.0 dB; q = 3.3 V/4096, rms q/√12 (Python)', () => {
    const r = run({});
    expect(res(r, 'snr')).toBeCloseTo(74.0, 1);
    expect(res(r, 'snr')).toBeCloseTo(ideal(12), 9);
    expect(res(r, 'lsb')).toBeCloseTo(0.0008056640625, 15);
    expect(res(r, 'vq')).toBeCloseTo(0.00023257518168039125, 15);
    expect(res(r, 'nsd')).toBeCloseTo(1.0401078322334372e-6, 15); // q/√12 over √(f_s/2), f_s = 100 kHz
  });
  it('Lipshitz, Wannamaker & Vanderkooy 1992: RPDF dither costs 3.01 dB, TPDF 4.77 dB (total q²/4)', () => {
    expect(res(run({ dither: 'rpdf' }), 'ditherPenalty')).toBeCloseTo(10 * Math.log10(2), 9);
    expect(res(run({ dither: 'tpdf' }), 'ditherPenalty')).toBeCloseTo(10 * Math.log10(3), 9);
  });
  it('Lipshitz et al. 1992: RPDF zeroes the mean error, TPDF also makes the error power constant (q²/4)', () => {
    const xs = [0, 0.1, 0.25, 0.5, 0.8, 1.3];
    const r = errorMoments(xs, 'rpdf', 0);
    xs.forEach((x, i) => {
      const f = x - Math.floor(x);
      expect(r.mean[i]).toBeCloseTo(0, 12);
      expect(r.rms[i] ** 2).toBeCloseTo(f * (1 - f), 12); // noise modulation 0 … q²/4
    });
    const t = errorMoments(xs, 'tpdf', 0);
    xs.forEach((_, i) => {
      expect(t.mean[i]).toBeCloseTo(0, 12);
      expect(t.rms[i] ** 2).toBeCloseTo(0.25, 12);
    });
  });
  it('Gaussian dither: mean-error ripple (1/π)·exp(−2π²σ²) (Python exact level sums: 2.2892e-3 at σ = 0.5)', () => {
    expect(meanRipple('gauss', 0.5)).toBeCloseTo(0.0022892475724402145, 15);
    expect(-errorMoments([0.25], 'gauss', 0.5).mean[0]).toBeCloseTo(0.002289247572440214, 13);
    expect(meanRipple('gauss', 0.3)).toBeCloseTo(0.053865832781762685, 7); // first harmonic only; the exact sum adds 1e-8
  });
  it('crest factor (Jayant & Noll ch. 4): square 6.02N + 4.77, triangle 6.02N, peaks at full scale', () => {
    expect(res(run({ type: 'square' }), 'sqnrPeak')).toBeCloseTo(20 * Math.log10(2) * 12 + 10 * Math.log10(3), 9);
    expect(res(run({ type: 'triangle' }), 'sqnrPeak')).toBeCloseTo(20 * Math.log10(2) * 12, 9);
    expect(res(run({ type: 'triangle' }), 'lClip')).toBeCloseTo(20 * Math.log10(Math.SQRT2 / Math.sqrt(3)), 9);
  });
});

describe('quantization noise: independent Python re-implementation', () => {
  it('Gaussian overload at k = 4: 6.18042e-6 σ² (Python Simpson of the density)', () => {
    expect(overloadPower('gauss', 1, 4, 1) / 6.180417576601311e-6).toBeCloseTo(1, 6);
  });
  it('sine 3 dB over full scale, 10 bits: 13.4923 dB (Python time average of the clipped sine)', () => {
    expect(res(run({ n: 10, vfs: 2, level: 3, type: 'sine' }), 'snr')).toBeCloseTo(13.492345539048873, 7);
  });
  it('OFDM / Gaussian into 10 bits: the best loading is near −10 dBFS, 51.56 dB (Python scan)', () => {
    const r = run(def.examples!.find((e) => e.id === 'ofdm-loading')!.state);
    expect(res(r, 'snr')).toBeCloseTo(51.55637476146239, 5);
    for (const l of [-13, -7]) expect(res(run({ n: 10, vfs: 1, type: 'gauss', level: l }), 'snr')).toBeLessThan(res(r, 'snr'));
  });
});

describe('quantization noise: solve round trips', () => {
  it('bits: solved N meets the target, N − 1 does not', () => {
    const s = { ...def.defaults(), solveFor: 'n', snr: 80, level: -6 } as any;
    const r = runCompute(def, s);
    const n = res(r, 'n');
    expect(n).toBe(14);
    expect(res(run({ ...s, solveFor: 'snr', n }), 'snr')).toBeGreaterThanOrEqual(80);
    expect(res(run({ ...s, solveFor: 'snr', n: n - 1 }), 'snr')).toBeLessThan(80);
  });
  for (const p of [{ type: 'sine', dither: 'tpdf' }, { type: 'gauss', dither: 'none' }, { type: 'square', dither: 'gauss', sigmaD: 0.7 }, { type: 'custom', cf: 3, dither: 'rpdf' }] as const)
    it(`level ${JSON.stringify(p)}: the solved level reproduces the target`, () => {
      const st = { ...def.defaults(), ...p, solveFor: 'level', snr: 50 } as any;
      const r = runCompute(def, st);
      expect(r.ok, r.error).toBe(true);
      expect(res(run({ ...st, solveFor: 'snr' }), 'snr')).toBeCloseTo(50, 7);
    });
});

describe('quantization noise: warnings and limits', () => {
  it('a tiny signal without dither warns about distortion', () => {
    const r = run(def.examples!.find((e) => e.id === 'tiny-signal')!.state);
    expect(r.warnings.some((w) => w.includes('Add dither'))).toBe(true);
  });
  it('a sine above full scale warns about clipping', () => {
    expect(run({ level: 2 }).warnings.some((w) => w.startsWith('Clipping'))).toBe(true);
  });
  it('a custom crest factor above its clipping point warns that the distortion is not modelled', () => {
    expect(run({ type: 'custom', cf: 4, level: 0 }).warnings.some((w) => w.includes('not modelled'))).toBe(true);
  });
  it('SQNR rises 1 dB per dB below clipping and 6.02 dB per bit', () => {
    expect(res(run({ level: -10 }), 'snr')).toBeCloseTo(ideal(12) - 10, 9);
    expect(res(run({ n: 13 }), 'snr') - res(run({}), 'snr')).toBeCloseTo(20 * Math.log10(2), 9);
  });
});

describe('quantization noise: errors (§5b)', () => {
  const err = (p: Partial<QnState>, msg: string) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('no-solution paths', () => {
    err({ solveFor: 'n', snr: 40, type: 'square', level: 6 }, 'The target (40.00 dB) is above what the clipping distortion allows at any resolution (10.72 dB).');
    err({ solveFor: 'n', snr: 300 }, 'The resolution would be 49.54 bits, more than the largest value this calculator accepts (32 bits).');
    err({ solveFor: 'level', snr: -500 }, 'The target (−500.00 dB) is below the SNR even at the lowest level this calculator accepts (−225.99 dB at −300 dBFS).');
    err({ solveFor: 'level', snr: 90 }, 'The target (90.00 dB) is above the best this quantizer reaches at any level (74.01 dB at 0.0 dBFS).');
  });
  it('input errors', () => {
    err({ vfs: 0 }, 'Full-scale range (p-p) must be more than 0.');
    err({ fs: 0 }, 'Sample rate must be more than 0.');
    err({ n: 0 }, 'Resolution must be a whole number of at least 1 bit.');
    err({ type: 'custom', cf: 0.5 }, 'Crest factor (0.5) cannot be below 1.');
    err({ dither: 'gauss', sigmaD: -1 }, 'Dither rms cannot be negative.');
    err({ level: NaN }, 'Input level (rms) is not a number.');
  });
});

describe('quantization noise: examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = run(ex.state);
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
      checkReport(r, ex.id);
    }
  });
  it('fuzz: 360 random states over every field range and option', () => {
    const f = fuzz(def, 360, 5, (st, a, rnd) => (st.snr = res(a, 'snr') + (rnd() - 0.5) * 20));
    expect(f.byOpt.snr).toBe(120);
    for (const o of def.solve!.options) expect(f.byOpt[o.key] ?? 0, o.key).toBeGreaterThan(4);
  });
  it('compute is fast (< 50 ms) for the level solve', () => {
    const t = performance.now();
    run({ solveFor: 'level', snr: 200, type: 'gauss' });
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('quantization noise: mode-switch regressions', () => {
  it('a vanishing Gaussian-dither ripple is shown in words, not as 1.53e-297 (harness bad-text)', () => {
    const r = run({ dither: 'gauss', sigmaD: 5.88 });
    expect(r.results.find((x) => x.key === 'ripple')!.display).toBe('below 10⁻⁹ LSB');
  });
  it('custom crest factor above its clipping point: ◎ level from the analysed SNR is met, not "above the best" (harness)', () => {
    const a = run({ type: 'custom', cf: 4, level: 0 });
    const r = run({ type: 'custom', cf: 4, level: 0, solveFor: 'level', snr: res(a, 'snr') });
    expect(r.ok, r.error).toBe(true);
  });
  it('heavy clipping: ◎ bits from the analysed SNR never asks for more bits than it has (was 17 for 16)', () => {
    const p = { n: 16, vfs: 2, fs: 48e3, type: 'sine', level: 30, dither: 'tpdf' } as const;
    const a = run(p);
    const r = run({ ...p, solveFor: 'n', snr: res(a, 'snr') });
    // clipping owns the error, so fewer bits meet the target to rounding (1e-9 relative)
    expect(res(r, 'n')).toBeLessThanOrEqual(16);
    expect(res(r, 'snrAchieved')).toBeCloseTo(res(a, 'snr'), 6);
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

describe('quantization noise: review regressions (2026-11-29)', () => {
  it('theory: the Gaussian-dither ripple at σ = 0.5 LSB is 0.23 % of an LSB, (1/π)·exp(−2π²σ²), not 0.7 %', async () => {
    const { theory } = await import('@/calculators/quantization-noise/theory');
    const html = theory.sections.map((x) => x.html).join(' ');
    expect(html).toMatch(/0\.23 % of an LSB/);
    expect(html).not.toMatch(/0\.7 % of an LSB/);
    expect(100 * meanRipple('gauss', 0.5)).toBeCloseTo(0.229, 3);
  });
  it('diagram: the equivalent model carries the clipping error c, red in the OFDM loading example', async () => {
    const { qnDiagram } = await import('@/calculators/quantization-noise/diagram');
    const st = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'ofdm-loading')!.state } as QnState;
    const t = svgTexts(drawWithFakeDom(() => qnDiagram(st, def.compute(st))));
    expect(t.some((x) => x.s === 'y = x + ν + e + c')).toBe(true);
    expect(t.find((x) => x.s.startsWith('c '))!.cls).toMatch(/hl/);
    const t0 = svgTexts(drawWithFakeDom(() => qnDiagram(def.defaults(), def.compute(def.defaults()))));
    expect(t0.find((x) => x.s.startsWith('c '))!.s).toBe('c none');
  });
});
