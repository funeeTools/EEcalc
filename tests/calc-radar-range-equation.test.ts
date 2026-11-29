import { describe, expect, it } from 'vitest';
import { RCS_PRESETS, type RadarState, def } from '@/calculators/radar-range-equation/def';
import { K_B, albersheim, albersheimPd, integrationGain } from '@/calculators/radar-range-equation/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<RadarState>) => def.compute({ ...def.defaults(), ...p } as RadarState);
const C = 299792458;

describe('radar range equation — published values', () => {
  it('Albersheim (Proc. IEEE 1981) vs Robertson: P_d 0.9, P_fa 1e-6 needs about 13.2 dB for one pulse (fit within 0.2 dB)', () => {
    expect(Math.abs(albersheim(0.9, 1e-6, 1) - 13.2)).toBeLessThan(0.2);
    // independent Python reference values
    expect(albersheim(0.9, 1e-6, 1)).toBeCloseTo(13.11454449432279, 9);
    expect(albersheim(0.9, 1e-6, 10)).toBeCloseTo(4.9903859594287, 9);
    // the closed-form inverse for P_d
    for (const [pd, pfa, n] of [[0.5, 1e-4, 1], [0.9, 1e-6, 10], [0.2, 1e-7, 100]]) expect(albersheimPd(albersheim(pd, pfa, n), pfa, n)).toBeCloseTo(pd, 10);
    // non-coherent gain of 10 pulses ≈ 8.1 dB (< 10 dB coherent)
    expect(10 * Math.log10(integrationGain('noncoherent', 10, 0.9, 1e-6))).toBeCloseTo(8.124, 3);
    expect(integrationGain('coherent', 10, 0.9, 1e-6)).toBe(10);
  });

  it('Skolnik dB form: kT₀ = −204 dBW/Hz and (4π)³ = 33 dB give the same range (second source)', () => {
    expect(10 * Math.log10(K_B * 290)).toBeCloseTo(-203.98, 2);
    const r = run({});
    const lam = C / 9.41e9;
    const numDb = 10 * Math.log10(25e3) + 60 + 20 * Math.log10(lam) + 0;
    const denDb = 10 * Math.log10((4 * Math.PI) ** 3) + 10 * Math.log10(K_B * 290) + 60 + 5 + 6 + 13;
    expect(res(r, 'R')).toBeCloseTo(10 ** ((numDb - denDb) / 40), 6);
    expect(res(r, 'R')).toBeCloseTo(10618.736003139265, 6); // Python
  });

  it('RCS presets are the values of O’Donnell, Radar Systems Engineering lecture 7 (MIT LL 2010), table “Examples of radar cross sections”', () => {
    const v = Object.fromEntries(RCS_PRESETS.map((p) => [p.id, p.sigma]));
    expect([v.missile, v['small-aircraft'], v['four-jet'], v['large-fighter'], v.airliner, v.jumbo, v.helicopter]).toEqual([0.1, 1, 2, 6, 40, 100, 3]);
    expect([v['open-boat'], v['pleasure-boat'], v['cabin-cruiser'], v.ship, v.car, v.truck, v.bicycle, v.man]).toEqual([0.02, 2, 10, 1e4, 100, 200, 2, 1]);
  });
});

describe('radar range equation — solving', () => {
  it('range, power, cross section round trips recover the SNR to 1e-6 dB', () => {
    const r = rng(23);
    let done = 0;
    for (let i = 0; i < 30; i++) {
      const base: Partial<RadarState> = { pt: 10 ** (2 + 5 * r()), gt: 20 + 20 * r(), f: 1e9 + 2e10 * r(), sigma: 10 ** (-2 + 3 * r()), R: 10 ** (3 + 2 * r()), snr: 5 + 15 * r(), integ: (['none', 'coherent', 'noncoherent'] as const)[i % 3], n: 1 + Math.floor(50 * r()), det: i % 2 ? 'snr' : 'pdpfa' };
      for (const sv of ['R', 'pt', 'sigma'] as const) {
        const s = run({ ...base, solveFor: sv });
        if (!s.ok) continue; // e.g. a power beyond 10 GW for a far, small target
        done++;
        const back = run({ ...base, solveFor: 'snr', [sv]: res(s, sv) });
        expect(Math.abs(res(back, 'snr') - res(s, 'snr'))).toBeLessThan(1e-6);
      }
    }
    expect(done).toBeGreaterThan(70);
  });

  it('physics: R ∝ P_t^¼, σ^¼, G^½; 12 dB more SNR halves the range', () => {
    const R0 = res(run({}), 'R');
    expect(res(run({ pt: 16 * 25e3 }), 'R') / R0).toBeCloseTo(2, 9);
    expect(res(run({ sigma: 16 }), 'R') / R0).toBeCloseTo(2, 9);
    expect(res(run({ gt: 36 }), 'R') / R0).toBeCloseTo(10 ** (6 / 20), 9);
    expect(res(run({ snr: 13 + 40 * Math.log10(2) }), 'R') / R0).toBeCloseTo(0.5, 9);
    expect(res(run({ integ: 'coherent', n: 16 }), 'R') / R0).toBeCloseTo(2, 9);
    expect(res(run({ bwMode: 'bw', bw: 1e6 }), 'R')).toBeCloseTo(R0, 6);
    expect(res(run({ noiseMode: 'ts', ts: 290 * 10 ** 0.5 }), 'R')).toBeCloseTo(R0, 6);
  });
});

describe('radar range equation — warnings and errors (§5b)', () => {
  it('switching the requirement back to a typed SNR restores the typed 13 dB, not a computed SNR (review 2026-11-29)', () => {
    const s: any = { ...def.defaults(), det: 'pdpfa', solveFor: 'snr', R: 20e3 };
    def.sync!(s);
    s.snr = res(def.compute(s), 'snr'); // the page writes the achieved SNR into the box
    (def.fields[3] as any).fields[0].apply('snr', s, s);
    s.det = 'snr';
    expect(s.snr).toBe(13);
    const t: any = { ...def.defaults(), det: 'pdpfa', solveFor: 'R', snr: 13.11 };
    def.sync!(t);
    (def.fields[3] as any).fields[1].onUnsolve(t, t);
    expect([t.det, t.snr]).toEqual(['snr', 13]);
  });

  it('Albersheim validity, eclipsing and below-threshold verdicts', () => {
    expect(run({ det: 'pdpfa', pd: 0.99 }).warnings.some((w) => w.includes('outside 0.1–0.9'))).toBe(true);
    expect(run({ det: 'pdpfa', pfa: 1e-9 }).warnings.some((w) => w.includes('outside 10⁻⁷–10⁻³'))).toBe(true);
    expect(run({ det: 'pdpfa', integ: 'noncoherent', n: 9000 }).warnings.some((w) => w.includes('8096'))).toBe(true);
    expect(run({ solveFor: 'snr', R: 100 }).warnings.some((w) => w.includes('eclipsing'))).toBe(true);
    const sep = run({ solveFor: 'snr', R: 100, sepGain: true });
    expect(sep.warnings.some((w) => w.includes('eclipsing'))).toBe(false);
    expect(sep.notes.some((n) => n.includes('blanks its receiver'))).toBe(true);
    const bird = run(def.examples!.find((e) => e.id === 'bird-snr')!.state);
    expect(bird.status?.text).toBe('BELOW THRESHOLD');
    expect(res(bird, 'pdR')).toBeLessThan(0.1);
  });

  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<RadarState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'R', pt: 1e10, gt: 80, sigma: 1e8, snr: -400 }, 'The range would have to be 1.785e+17 km, more than this calculator accepts (10⁷ km).');
    err({ solveFor: 'pt', R: 1e10, snr: 30 }, 'The peak transmit power would have to be 9.855e+29 W, more than this calculator accepts (10 GW).');
    err({ solveFor: 'sigma', R: 1, snr: -300 }, 'The radar cross section would have to be 3.942e-48 m², less than this calculator accepts (10⁻¹⁰ m²).');
    err({ pt: 0 }, 'Peak transmit power must be more than 0.');
    err({ f: 0 }, 'Frequency must be more than 0.');
    err({ sigma: 0 }, 'Radar cross section must be more than 0.');
    err({ solveFor: 'snr', R: 0 }, 'Range must be more than 0.');
    err({ tau: 0 }, 'Pulse width must be more than 0.');
    err({ loss: -1 }, 'System losses cannot be negative.');
    err({ n: 2.5, integ: 'coherent' }, 'Pulses integrated must be a whole number of at least 1.');
    err({ det: 'pdpfa', pd: 1 }, 'Probability of detection must be between 0 and 1.');
    err({ det: 'pdpfa', pfa: 0 }, 'False-alarm probability must be between 0 and 1.');
    err({ det: 'pdpfa', pd: 0.01, pfa: 0.05 }, 'The probability of detection (0.01) must be larger than the false-alarm probability (0.05).');
    err({ det: 'pdpfa', pd: 0.06, pfa: 0.05 }, 'These probabilities are outside what Albersheim’s equation can handle.');
    err({ gt: Number.NaN }, 'Antenna gain is not a number.');
    err({ integ: 'x' as never }, 'Unknown integration choice "x".');
  });
});

describe('radar range equation — examples and fuzz', () => {
  it('every example computes; the first equals the defaults; a σ preset fixes σ and leaves the σ solve', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
    const s = { ...def.defaults(), solveFor: 'sigma' as const };
    (def.fields[1] as any).fields[0].apply('jumbo', s, s);
    expect([s.sigma, s.solveFor]).toEqual([100, 'R']);
    const t = { ...def.defaults(), sigma: 1.5 };
    def.sync!(t);
    expect(t.rcsPreset).toBe('custom');
  });

  it('fuzz: 360 random states through runCompute never throw and stay finite and in range', () => {
    const ok = fuzz(def, 360, 31, (st, rnd) => {
      st.sepGain = rnd() < 0.5;
      st.pd = 0.1 + 0.8 * rnd();
      st.pfa = 10 ** (-7 + 4 * rnd());
      st.snr = -10 + 40 * rnd();
      st.n = 1 + Math.floor(1000 * rnd());
    });
    expect(ok).toBeGreaterThan(200);
    const r = rng(2);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
});
