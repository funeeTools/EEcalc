import { describe, expect, it } from 'vitest';
import { def, type SnState } from '@/calculators/sampling-nyquist/def';
import { alias, bandpassZones, fsCentred } from '@/calculators/sampling-nyquist/model';
import { runCompute } from '@/core/calc/page';

const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const st = (p: Partial<SnState>): SnState => ({ ...def.defaults(), ...p });
const bp = (p: Partial<SnState>): SnState => st({ mode: 'bandpass', solveFor: 'zone', ...p });
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('sampling: aliasing and zones (Oppenheim & Schafer §4.2, ADI MT-002)', () => {
  it('a tone folds about multiples of f_s/2; even zones are inverted', () => {
    expect(alias(930e3, 1e6)).toEqual({ fa: 70e3, zone: 2, inverted: true });
    expect(alias(1.07e6, 1e6).fa).toBeCloseTo(70e3, 6);
    expect(alias(1.07e6, 1e6).zone).toBe(3);
    expect(alias(30e3, 1e6)).toEqual({ fa: 30e3, zone: 1, inverted: false });
  });
});

describe('sampling: Vaughan, Scott & White (1991) bandpass ranges', () => {
  it('60–80 MHz band: zone 1 ≥ 160, zone 2 80–120, zone 3 53.3–60, zone 4 exactly 40 MSPS', () => {
    const z = bandpassZones(60e6, 80e6);
    expect(z.length).toBe(4);
    expect(z[0].fsMin).toBe(160e6);
    expect(z[0].fsMax).toBe(Infinity);
    expect([z[1].fsMin, z[1].fsMax]).toEqual([80e6, 120e6]);
    expect(z[2].fsMin).toBeCloseTo(53.333333e6, 0);
    expect(z[2].fsMax).toBe(60e6);
    expect([z[3].fsMin, z[3].fsMax]).toEqual([40e6, 40e6]);
  });
  it('the centred rate 4f_c/(2n − 1) (Lyons §2.3) gives 56 MSPS in zone 3 with 4 MHz guard bands', () => {
    expect(fsCentred(60e6, 80e6, 3)).toBe(56e6);
    const r = def.compute(bp({ solveFor: 'fsBp', zone: 3 }));
    expect(val(r, 'fsBp')).toBe(56e6);
    expect(val(r, 'guardLo')).toBeCloseTo(4e6, 3);
    expect(val(r, 'guardHi')).toBeCloseTo(4e6, 3);
    expect(r.results.find((x) => x.key === 'aliasBand')!.display).toBe('4 MHz – 24 MHz');
  });
});

describe('sampling: independent Python re-implementation', () => {
  it('default: order-4 Butterworth, 3 dB at 100 kHz, gives 76.31878 dB at 900 kHz', () => {
    expect(val(def.compute(def.defaults()), 'ast')).toBeCloseTo(76.31877645723233, 9);
  });
  it('48 kHz audio, 0.1 dB at 20 kHz, 96 dB at 28 kHz: exact order 38.43 → 39', () => {
    const r = def.compute(def.examples!.find((e) => e.id === 'audio-48k')!.state as SnState);
    expect(val(r, 'n')).toBe(39);
    expect(r.results.find((x) => x.key === 'nExact')!.value).toBeCloseTo(38.43470099694946, 9);
  });
  it('lowest sample rate for 74 dB with a 6th-order filter: 513.8458 kHz (Python bisection)', () => {
    expect(val(def.compute(st({ solveFor: 'fs', n: 6, ast: 74 })), 'fs')).toBeCloseTo(513845.7839818342, 4);
  });
});

describe('sampling: solve round trips', () => {
  it('f_s and f_max reproduce the attenuation; n meets it and n − 1 does not', () => {
    const t = st({ ast: 70 });
    const fs = val(def.compute({ ...t, solveFor: 'fs' }), 'fs');
    expect(val(def.compute({ ...t, solveFor: 'ast', fs }), 'ast')).toBeCloseTo(70, 9);
    const fmax = val(def.compute({ ...t, solveFor: 'fmax' }), 'fmax');
    expect(val(def.compute({ ...t, solveFor: 'ast', fmax }), 'ast')).toBeCloseTo(70, 9);
    const n = val(def.compute({ ...t, solveFor: 'n', ast: 90 }), 'n');
    expect(val(def.compute({ ...t, n }), 'ast')).toBeGreaterThanOrEqual(90);
    expect(val(def.compute({ ...t, n: n - 1 }), 'ast')).toBeLessThan(90);
  });
  it('bandpass: the centred rate analysed gives the zone back', () => {
    for (const zone of [1, 2, 3, 4]) {
      const fs = val(def.compute(bp({ solveFor: 'fsBp', zone })), 'fsBp');
      expect(val(def.compute(bp({ fsBp: fs })), 'zone')).toBe(zone);
    }
  });
});

describe('sampling: errors (§5b)', () => {
  const err = (p: SnState, msg: string) => {
    const r = runCompute(def, p as any);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail!.length).toBeGreaterThan(1);
  };
  it('no-solution paths', () => {
    err(st({ fs: 150e3 }), 'The sample rate (150 kHz) is not more than twice the signal bandwidth (200 kHz).');
    err(st({ solveFor: 'n', ast: 2 }), 'The attenuation at f_s − f_max (2 dB) must be more than the loss at f_max (3 dB).');
    err(st({ solveFor: 'n', fs: 205e3, ast: 120 }), 'The filter would need order 284, more than this calculator accepts (100).');
    err(st({ solveFor: 'fs', ast: 1e5 }), 'The sample rate would have to be above 1000 THz, more than this calculator accepts.');
    err(bp({ solveFor: 'fsBp', zone: 5 }), 'Zone 5 is too high for this band: a 20 MHz wide band up to 80 MHz fits only in zones 1 to 4.');
  });
  it('input errors', () => {
    err(bp({ fh: 50e6 }), 'The upper band edge (50 MHz) must be above the lower band edge (60 MHz).');
    err(st({ fs: NaN }), 'Sample rate is not a number.');
    err(st({ fin: -1 }), 'Input frequency cannot be negative.');
  });
});

describe('sampling: warnings and status', () => {
  it('a tone that aliases into the band is flagged', () => {
    expect(def.compute(def.defaults()).warnings[0]).toBe('The tone at 930 kHz aliases to 70 kHz, inside the band, attenuated 77.46 dB by the filter.');
  });
  it('low oversampling and very high orders warn', () => {
    const w = def.compute(def.examples!.find((e) => e.id === 'audio-48k')!.state as SnState).warnings;
    expect(w.some((x) => x.startsWith('The sample rate is only 1.20×'))).toBe(true);
    expect(w.some((x) => x.startsWith('A 39th-order analog filter'))).toBe(true);
  });
  it('a band split across a zone edge is ALIASING, not an error', () => {
    const r = def.compute(bp({ fsBp: 70e6 }));
    expect(r.ok).toBe(true);
    expect(r.status?.text).toBe('ALIASING');
    expect(r.warnings[0]).toMatch(/^The band crosses 2·f_s\/2 = 70 MHz/);
  });
  it('small guard bands and narrow valid ranges warn', () => {
    expect(def.compute(bp({ fsBp: 53.6e6 })).warnings.some((w) => w.includes('guard band is only'))).toBe(true);
    expect(def.compute(bp({ fl: 60e6, fh: 79e6, fsBp: 39.6e6 })).warnings.some((w) => w.includes('the clock must be very accurate'))).toBe(true);
  });
  it('attenuation rises with order and with sample rate', () => {
    let p = 0;
    for (const n of [1, 2, 4, 8]) {
      const a = val(def.compute(st({ n })), 'ast');
      expect(a).toBeGreaterThan(p);
      p = a;
    }
    expect(val(def.compute(st({ fs: 2e6 })), 'ast')).toBeGreaterThan(val(def.compute(st({ fs: 1e6 })), 'ast'));
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) } as any);
      expect(r.ok, ex.id + ' ' + r.error).toBe(true);
      expect(r.status?.text, ex.id).not.toBe('ALIASING');
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${ex.id} ${g.id}`).toBe(true);
    }
  });
});

describe('sampling: fuzz', () => {
  it('400 random states in both modes: no plain errors, finite values, no NaN text', () => {
    const r = rng(3);
    const lu = (a: number, b: number) => a * (b / a) ** r();
    const opts = ['ast', 'n', 'fs', 'fmax', 'zone', 'fsBp'] as const;
    for (let i = 0; i < 400; i++) {
      const solveFor = opts[i % 6];
      const s = st({
        mode: solveFor === 'zone' || solveFor === 'fsBp' ? 'bandpass' : 'baseband',
        solveFor,
        fs: lu(1e-3, 1e15),
        fmax: lu(1e-3, 1e15),
        n: 1 + Math.floor(r() * 100),
        ap: lu(0.001, 20),
        ast: lu(0.001, 400),
        fin: r() * lu(1, 1e15),
        fl: lu(1e-3, 1e15),
        fh: lu(1e-3, 1e15),
        fsBp: lu(1e-3, 1e15),
        zone: 1 + Math.floor(lu(1, 1e6)),
        finBp: r() * lu(1, 1e15),
      });
      const rep = runCompute(def, s as any);
      if (!rep.ok) {
        expect(rep.errorDetail?.length, JSON.stringify(s)).toBeGreaterThan(0);
        expect(rep.error, JSON.stringify(s) + JSON.stringify(rep.errorDetail)).not.toMatch(/could not be calculated/);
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

describe('sampling: review regressions (2026-11-29)', () => {
  it('dynamic range in bits keeps the 1.76 dB term in the analysis: (76.32 − 1.76)/6.02 = 12.39', () => {
    expect(val(def.compute(def.defaults()), 'bits')).toBeCloseTo((76.31877645723233 - 1.76) / 6.02, 9);
    expect(val(def.compute(st({ solveFor: 'n', ast: 74 })), 'bits')).toBeCloseTo((74 - 1.76) / 6.02, 9);
  });
  it('the theory’s 250 kSPS figure is what the page computes (14 dB)', async () => {
    const { theory } = await import('@/calculators/sampling-nyquist/theory');
    const a = val(def.compute(st({ fs: 250e3 })), 'ast');
    expect(a).toBeCloseTo(14.23, 2);
    expect(theory.sections.map((x) => x.html).join(' ')).toContain(`about ${Math.round(a)} dB`);
  });
  it('a band that fits only zone 1 says so (no “zones 1 to 1”)', () => {
    const r = runCompute(def, bp({ solveFor: 'fsBp', zone: 2, fl: 60e6, fh: 200e6 }) as any);
    expect(r.error).toBe('Zone 2 is too high for this band: a 140 MHz wide band up to 200 MHz fits only in zone 1.');
  });
});
