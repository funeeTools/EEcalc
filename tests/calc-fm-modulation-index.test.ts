import { describe, expect, it } from 'vitest';
import { type FmState, def } from '@/calculators/fm-modulation-index/def';
import { besselJn, besselZero } from '@/calculators/fm-modulation-index/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<FmState>) => def.compute({ ...def.defaults(), ...p } as FmState);

describe('FM — published values', () => {
  it('Abramowitz & Stegun Table 9.1: J₀(1), J₁(1), J₀(5), J₁(5); Table 9.5: zeros of J₀ and J₁', () => {
    const j1 = besselJn(1, 2);
    expect(j1[0]).toBeCloseTo(0.7651976866, 10);
    expect(j1[1]).toBeCloseTo(0.4400505857, 10);
    const j5 = besselJn(5, 2);
    expect(j5[0]).toBeCloseTo(-0.1775967713, 10);
    expect(j5[1]).toBeCloseTo(-0.3275791376, 10);
    expect(besselZero(0, 1)).toBeCloseTo(2.4048255577, 9);
    expect(besselZero(0, 2)).toBeCloseTo(5.5200781103, 9);
    expect(besselZero(0, 3)).toBeCloseTo(8.6537279129, 9);
    expect(besselZero(1, 1)).toBeCloseTo(3.8317059702, 9);
  });
  it('Haykin §2.7 / broadcast FM: ±75 kHz on 15 kHz gives β = 5 and a Carson bandwidth of 180 kHz', () => {
    const r = run({});
    expect(res(r, 'beta')).toBe(5);
    expect(res(r, 'carson')).toBe(180e3);
    // eight sideband pairs above 1 % at β = 5 (J₈(5) = 0.0184, J₉(5) = 0.0058)
    expect(res(r, 'b1')).toBe(240e3);
  });
  it('matches the independent Python reference (80-digit power series)', () => {
    const big = besselJn(25, 40);
    expect(big[0]).toBeCloseTo(0.09626678327595811, 12); // J₀(25)
    expect(besselJn(5, 9)[8]).toBeCloseTo(0.018405216654802, 12);
    expect(besselJn(0.3, 3)[2]).toBeCloseTo(0.011165861949064, 13);
    expect(res(run({ df: 100e3 }), 'b99')).toBe(240e3);
    // Σ J_n² = 1 for a large index (power conservation)
    const J = besselJn(37.3, 90);
    expect(J.reduce((a, x, n) => a + (n ? 2 : 1) * x * x, 0)).toBeCloseTo(1, 12);
  });
});

describe('FM — solving', () => {
  it('index, deviation and tone frequency round-trip to 1e-12', () => {
    const r = rng(9);
    for (let i = 0; i < 50; i++) {
      const base = { preset: 'custom' as const, df: 10 + 1e5 * r(), fm: 10 + 2e4 * r() };
      const beta = res(run({ ...base, solveFor: 'beta' }), 'beta');
      expect(res(run({ ...base, beta, solveFor: 'df' }), 'df') / base.df).toBeCloseTo(1, 12);
      expect(res(run({ ...base, beta, solveFor: 'fm' }), 'fm') / base.fm).toBeCloseTo(1, 12);
    }
  });
  it('first-null calibration example gives Δf = 2.4048 kHz and no carrier', () => {
    const r = run(def.examples!.find((x) => x.id === 'null-cal')!.state);
    expect(res(r, 'df')).toBeCloseTo(2404.8255577, 5);
    expect(Math.abs(res(r, 'j0'))).toBeLessThan(1e-12);
    expect(r.notes.some((n) => n.includes('carrier null'))).toBe(true);
  });
  it('presets fill the values and switch back to Custom on an edit', () => {
    const s: any = { ...def.defaults(), preset: 'custom' };
    (def.fields[0] as any).fields[0].apply('nbfm', s, s);
    expect([s.df, s.fm, s.bch]).toEqual([5e3, 3e3, 25e3]);
    s.df = 4e3;
    def.sync!(s);
    expect(s.preset).toBe('custom');
  });
});

describe('FM — warnings and errors (§5b)', () => {
  it('channel, narrow-band, large-β and folding messages', () => {
    const o = run(def.examples!.find((x) => x.id === 'over-dev')!.state);
    expect(o.warnings[0]).toContain('of the power falls inside the 200 kHz channel');
    expect(o.status?.text).toBe('OUT OF CHANNEL');
    expect(run({ df: 300, fm: 1500 }).notes.some((n) => n.startsWith('Narrow-band FM'))).toBe(true);
    expect(run({ df: 5e6, fm: 1e3 }).notes.some((n) => n.includes('line spectrum is not computed'))).toBe(true);
    expect(run({ fc: 50e3 }).warnings.some((n) => n.includes('fold through 0 Hz'))).toBe(true);
  });
  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<FmState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'fm', beta: 0 }, 'With a modulation index of 0 the message frequency cannot be found from the deviation.');
    err({ solveFor: 'fm', df: 0 }, 'With a deviation of 0 the message frequency would be 0.');
    err({ df: 1e9, fm: 1e-3 }, 'A deviation of 1 GHz at a tone of 1 mHz gives an index of 1.0000e+12, more than this calculator accepts (100 000).');
    err({ df: -1 }, 'Peak deviation cannot be negative.');
    err({ fm: 0 }, 'Message frequency must be more than 0.');
    err({ solveFor: 'df', beta: -1 }, 'Modulation index cannot be negative.');
    err({ fc: 0 }, 'Carrier frequency must be more than 0.');
    err({ thr: 0 }, 'Sideband threshold must be more than 0 % and at most 20 %.');
    err({ thr: 50 }, 'Sideband threshold must be more than 0 % and at most 20 %.');
    err({ p: 0 }, 'Transmitter power must be more than 0.');
    err({ bch: 0 }, 'Channel width must be more than 0.');
    err({ solveFor: 'x' as never }, 'Unknown solve-for choice "x".');
    err({ df: Number.NaN }, 'Peak deviation is not a number.');
  });
});

describe('FM — review regressions', () => {
  it('a threshold no sideband reaches gives 0 Hz with an explanation', () => {
    const r = run({ df: 300, fm: 1500, thr: 15 });
    expect(res(r, 'bT')).toBe(0);
    expect(r.notes.some((n) => n.startsWith('No sideband reaches the 15 % threshold'))).toBe(true);
    expect(r.results.find((x) => x.key === 'bT')!.note).toContain('only the carrier');
  });
});

describe('FM — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 360 random states through runCompute', () => {
    const ok = fuzz(def, 360, 77, (st, rnd) => {
      st.beta = 10 ** (-2 + 4 * rnd());
      st.df = st.fm * 10 ** (-2 + 4 * rnd());
    });
    expect(ok).toBeGreaterThan(250);
    const r = rng(4);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
});
