import { describe, expect, it } from 'vitest';
import { def, type FftState } from '@/calculators/fft-bin-resolution/def';
import { coherentCycles, windowProps } from '@/calculators/fft-bin-resolution/model';
import { runCompute } from '@/core/calc/page';

const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const st = (p: Partial<FftState>): FftState => ({ ...def.defaults(), ...p });
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('fft: window figures vs Heinzel, Rüdiger & Schilling 2002, Table 2 (NENBW, 3 dB width, emax, PSLL)', () => {
  const rows: [string, number, number, number, number][] = [
    ['rect', 1.0, 0.8845, -3.9224, 13.3],
    ['hann', 1.5, 1.4382, -1.4236, 31.5],
    ['hamming', 1.3628, 1.3008, -1.7514, 42.7],
    ['bh4', 2.0044, 1.8962, -0.8256, 92.0],
    ['hft95', 3.8112, 3.759, 0.0044, 95.0],
  ];
  for (const [k, enbw, w3, emax, psll] of rows)
    it(k, () => {
      const p = windowProps(k as any);
      expect(p.enbw).toBeCloseTo(enbw, 4);
      expect(p.bw3).toBeCloseTo(w3, 3);
      expect(p.emax).toBeCloseTo(emax, 4);
      expect(-p.psll).toBeCloseTo(psll, 1);
    });
});

describe('fft: window figures vs Harris 1978, Table I (2 digits)', () => {
  // [coherent gain, ENBW, 3 dB BW, scallop, worst-case processing loss, 6 dB BW, highest sidelobe]; null = cell where Harris differs from a direct DFT and Heinzel (see NOTES)
  const rows: [string, (number | null)[]][] = [
    ['rect', [1.0, 1.0, 0.89, 3.92, 3.92, 1.21, -13]],
    ['hann', [0.5, 1.5, 1.44, 1.42, 3.18, 2.0, -32]],
    ['hamming', [0.54, 1.36, 1.3, null, 3.1, 1.81, -43]],
    ['blackman', [0.42, 1.73, null, 1.1, 3.47, null, -58]],
    ['bh4', [0.36, 2.0, 1.9, 0.83, 3.85, null, -92]],
  ];
  for (const [k, v] of rows)
    it(k, () => {
      const p = windowProps(k as any);
      const got = [p.cg, p.enbw, p.bw3, p.scallop, p.wcpl, p.bw6, p.psll];
      v.forEach((x, i) => {
        if (x == null) return;
        expect(Math.abs(got[i] - x), `${k} column ${i}`).toBeLessThanOrEqual(i === 6 ? 0.55 : 0.006); // Harris's 3 dB widths are at half power (3.01 dB); this page uses 3.0 dB like Heinzel
      });
    });
});

describe('fft: independent Python re-implementation (finite N = 1024 DFT of each window)', () => {
  it('6 dB widths and worst-case processing losses', () => {
    const py: [string, number, number][] = [
      ['rect', 1.205, 3.9224],
      ['hann', 1.9968, 3.1845],
      ['hamming', 1.8123, 3.0958],
      ['blackman', 2.295, 3.4712],
      ['bh4', 2.662, 3.8453],
      ['hft95', 4.6182, 5.8145],
    ];
    for (const [k, bw6, wcpl] of py) {
      expect(windowProps(k as any).bw6, k).toBeCloseTo(bw6, 2);
      expect(windowProps(k as any).wcpl, k).toBeCloseTo(wcpl, 4);
    }
  });
  it('default: Δf 244.140625 Hz, noise floor −104.0935 dBFS, coherent tone 41 cycles = 10.009765625 kHz', () => {
    const r = def.compute(def.defaults());
    expect(val(r, 'df')).toBe(244.140625);
    expect(val(r, 'floor')).toBeCloseTo(-74 - 10 * Math.log10(2048) + 10 * Math.log10(2.0044), 3);
    expect(val(r, 'mCoh')).toBe(41);
    expect(val(r, 'fCoh')).toBe(10009.765625);
  });
  it('coherent cycles: nearest prime that does not divide N', () => {
    expect(coherentCycles(40.96, 4096)).toBe(41);
    expect(coherentCycles(5.2, 1000)).toBe(3); // 5 divides 1000, so 3 (lower on the tie with 7)
  });
});

describe('fft: ADI MT-001 processing gain', () => {
  it('a 4096-point FFT lowers the per-bin floor by 10·log10(2048) = 33.1 dB', () => {
    expect(val(def.compute(st({ win: 'rect' })), 'pg')).toBeCloseTo(33.11, 2);
    expect(val(def.compute(st({ win: 'rect' })), 'floor')).toBeCloseTo(-107.11, 2);
  });
});

describe('fft: solves', () => {
  it('N for 1 Hz bins at 48 kHz: 65 536 as a power of 2, 48 000 otherwise', () => {
    const s = st({ solveFor: 'n', targetAs: 'df', df: 1, fs: 48e3 });
    expect(val(def.compute(s), 'n')).toBe(65536);
    expect(val(def.compute({ ...s, pow2: false }), 'n')).toBe(48000);
  });
  it('f_s for a 10 ms record of 8192 points is 819.2 kHz, and analysing it gives the record time back', () => {
    const s = st({ solveFor: 'fs', targetAs: 'tRec', tRec: 10e-3, n: 8192 });
    const fs = val(def.compute(s), 'fs');
    expect(fs).toBeCloseTo(819200, 6);
    expect(val(def.compute(st({ fs, n: 8192 })), 'tRec')).toBeCloseTo(10e-3, 15);
  });
  it('N round trip: the solved N meets the target and N − 1 does not', () => {
    const s = st({ solveFor: 'n', targetAs: 'df', df: 7.3, pow2: false });
    const n = val(def.compute(s), 'n');
    expect(1e6 / n).toBeLessThanOrEqual(7.3);
    expect(1e6 / (n - 1)).toBeGreaterThan(7.3);
  });
});

describe('fft: errors (§5b)', () => {
  const err = (p: FftState, msg: string) => {
    const r = runCompute(def, p as any);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail!.length).toBeGreaterThan(1);
  };
  it('too many points', () => err(st({ solveFor: 'n', df: 1e-6, fs: 1e6 }), 'The FFT would need 1 T points, more than this calculator accepts (2³⁰).'));
  it('input errors', () => {
    err(st({ fs: NaN }), 'Sample rate is not a number.');
    err(st({ fin: -5 }), 'Tone frequency cannot be negative.');
    err(st({ n: 1 }), 'FFT length must be at least 2 points.');
  });
});

describe('fft: warnings, physics, examples', () => {
  it('tone above f_s/2 and tone near DC warn', () => {
    expect(def.compute(st({ fin: 700e3 })).warnings[0]).toBe('The tone (700 kHz) is above f_s/2 and appears at its alias, 300 kHz.');
    expect(def.compute(st({ fin: 500 })).warnings.some((w) => w.includes('main lobe overlaps the DC bin'))).toBe(true);
  });
  it('a tone half-way between bins loses the scallop loss; a coherent one loses nothing', () => {
    const half = def.compute(st({ win: 'hann', fin: 40.5 * (1e6 / 4096) }));
    expect(val(half, 'ampErr')).toBeCloseTo(-1.4236, 4);
    expect(val(def.compute(st({ win: 'hann', fin: 41 * (1e6 / 4096) })), 'ampErr')).toBeCloseTo(0, 9);
  });
  it('longer records give finer bins and a lower floor', () => {
    const a = def.compute(st({ n: 1024 }));
    const b = def.compute(st({ n: 8192 }));
    expect(val(b, 'df')).toBeLessThan(val(a, 'df'));
    expect(val(b, 'floor')).toBeLessThan(val(a, 'floor'));
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) } as any);
      expect(r.ok, ex.id + ' ' + r.error).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${ex.id} ${g.id}`).toBe(true);
    }
  });
  it('compute stays fast (all six windows, first call)', () => {
    const t0 = performance.now();
    for (const w of ['rect', 'hann', 'hamming', 'blackman', 'bh4', 'hft95'] as const) def.compute(st({ win: w }));
    expect(performance.now() - t0).toBeLessThan(300);
  });
});

describe('fft: fuzz', () => {
  it('400 random states: no plain errors, finite values, no NaN text', () => {
    const r = rng(9);
    const lu = (a: number, b: number) => a * (b / a) ** r();
    const opts = ['df', 'n', 'fs'] as const;
    const wins = ['rect', 'hann', 'hamming', 'blackman', 'bh4', 'hft95'] as const;
    for (let i = 0; i < 400; i++) {
      const s = st({
        solveFor: opts[i % 3],
        targetAs: r() < 0.5 ? 'df' : 'tRec',
        fs: lu(1e-3, 1e15),
        n: 2 + Math.floor(lu(1, 2 ** 30 - 2)),
        pow2: r() < 0.5,
        df: lu(1e-12, 1e15),
        tRec: lu(1e-15, 1e12),
        win: wins[i % 6],
        snr: -100 + 400 * r(),
        fin: r() * lu(1, 1e15),
      });
      const rep = runCompute(def, s as any);
      if (!rep.ok) {
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        expect(rep.error, JSON.stringify(s)).not.toMatch(/could not be calculated/);
        continue;
      }
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key + JSON.stringify(s)).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const se of g.series ?? []) expect(se.y.every(Number.isFinite), g.id + JSON.stringify(s)).toBe(true);
    }
  });
});

describe('fft: review regressions (2026-11-29)', () => {
  it('the slowest sample rate with the longest FFT analyses inside the bin-width and record-time ranges', () => {
    const fsField = (def.fields[0] as any).fields.find((f: any) => f.key === 'fs');
    const r = runCompute(def, st({ fs: fsField.min, n: 2 ** 30 }) as any);
    expect(r.ok, r.error).toBe(true);
    expect(val(r, 'df')).toBeCloseTo(1e-3 / 2 ** 30, 20);
  });
});
