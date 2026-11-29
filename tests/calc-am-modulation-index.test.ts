import { describe, expect, it } from 'vitest';
import { type AmState, def } from '@/calculators/am-modulation-index/def';
import { clippedEnvelope, foldedEnvelope, thd } from '@/calculators/am-modulation-index/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<AmState>) => def.compute({ ...def.defaults(), ...p } as AmState);

describe('AM — published values', () => {
  it('Kennedy & Davis, Electronic Communication Systems, ch. 3: a 400 W carrier at 75 % gives 512.5 W in total', () => {
    const r = run({ given: 'power', pc: 400, m: 75, solveFor: 'pt' });
    expect(res(r, 'pt')).toBeCloseTo(512.5, 9);
  });
  it('Kennedy & Davis, ch. 3: antenna current 8 A unmodulated, 8.93 A modulated → m ≈ 70.1 %', () => {
    // power goes as the square of the current
    const r = run({ given: 'power', pc: 64, pt: 8.93 ** 2, solveFor: 'm' });
    expect(res(r, 'm')).toBeCloseTo(70.1, 1);
    expect(res(r, 'iratio')).toBeCloseTo(8.93 / 8, 9);
  });
  it('textbook identities: η = 1/3 at 100 %, PEP = 4 P_c, sidebands at −6.02 dBc', () => {
    const r = run({ given: 'amp', ac: 10, am: 10, solveFor: 'm' });
    expect(res(r, 'eta')).toBeCloseTo(100 / 3, 10);
    expect(res(r, 'pep') / res(r, 'pcar')).toBeCloseTo(4, 12);
    expect(res(r, 'sbc')).toBeCloseTo(20 * Math.log10(0.5), 12);
  });
  it('matches the independent Python Fourier reference for an overmodulated envelope (m = 150 %)', () => {
    // Python: 40 000-point numerical Fourier series of max(0, 1 + 1.5 cos θ) and |1 + 1.5 cos θ|
    const c = clippedEnvelope(1.5);
    expect(c[0]).toBeCloseTo(1.0881607985371475, 7);
    expect(c[1]).toBeCloseTo(1.3356734724308201, 7);
    expect(c[2]).toBeCloseTo(0.13180787849292036, 7);
    expect(thd(c)).toBeCloseTo(0.12442388180660774, 7); // first 40 harmonics, as on the page
    expect(thd(foldedEnvelope(1.5))).toBeCloseTo(0.283758247707876, 7);
    // at or below 100 % the clipped envelope is the pure tone
    expect(thd(clippedEnvelope(1))).toBe(0);
    expect(foldedEnvelope(0.5).slice(0, 3).map((x) => +x.toFixed(12))).toEqual([1, 0.5, 0]);
  });
});

describe('AM — solving', () => {
  it('every solve option round-trips to 1e-9', () => {
    const r = rng(5);
    for (let i = 0; i < 40; i++) {
      const env = { given: 'env' as const, vmax: 1 + 500 * r(), vmin: 0 };
      env.vmin = env.vmax * 0.95 * r();
      const m = res(run({ ...env, solveFor: 'm' }), 'm');
      expect(res(run({ ...env, m, solveFor: 'vmin' }), 'vmin') / env.vmin).toBeCloseTo(1, 9);
      if (env.vmin > 0) expect(res(run({ ...env, m, solveFor: 'vmax' }), 'vmax') / env.vmax).toBeCloseTo(1, 9);
      const amp = { given: 'amp' as const, ac: 0.1 + 100 * r(), am: 200 * r() };
      const m2 = res(run({ ...amp, solveFor: 'm' }), 'm');
      expect(res(run({ ...amp, m: m2, solveFor: 'am' }), 'am') / amp.am).toBeCloseTo(1, 9);
      expect(res(run({ ...amp, m: m2, solveFor: 'ac' }), 'ac') / amp.ac).toBeCloseTo(1, 9);
      const pw = { given: 'power' as const, pc: 1 + 1e3 * r(), pt: 0 };
      pw.pt = pw.pc * (1 + 2 * r());
      const m3 = res(run({ ...pw, solveFor: 'm' }), 'm');
      expect(res(run({ ...pw, m: m3, solveFor: 'pt' }), 'pt') / pw.pt).toBeCloseTo(1, 9);
      expect(res(run({ ...pw, m: m3, solveFor: 'pc' }), 'pc') / pw.pc).toBeCloseTo(1, 9);
    }
  });
  it('physics: total power grows with m², the forms agree, bandwidth is 2 f_m', () => {
    const a = run({ given: 'amp', ac: 100, am: 80, solveFor: 'm' });
    const e = run({ given: 'env', vmax: 180, vmin: 20, solveFor: 'm' });
    expect(res(a, 'ptot')).toBeCloseTo(res(e, 'ptot'), 10);
    expect(res(a, 'bw')).toBe(2 * def.defaults().fm);
    expect(res(run({ given: 'amp', ac: 100, am: 0 }), 'ptot')).toBeCloseTo(100, 10);
  });
});

describe('AM — warnings and errors (§5b)', () => {
  it('overmodulation, channel and carrier warnings', () => {
    const o = run(def.examples!.find((x) => x.id === 'overmod')!.state);
    expect(o.warnings.some((w) => w.startsWith('Overmodulated (150 %)'))).toBe(true);
    expect(o.status?.text).toBe('OVERMODULATED');
    const w = run(def.examples!.find((x) => x.id === 'too-wide')!.state);
    expect(w.warnings.some((x) => x.includes('fall outside the 9 kHz channel'))).toBe(true);
    expect(run({ fm: 2e6 }).warnings.some((x) => x.includes('is not below the carrier'))).toBe(true);
    expect(run({ vmax: 100, vmin: 1 }).notes.some((x) => x.startsWith('Close to 100 %'))).toBe(true);
  });
  it('switching the input form returns to analysis', () => {
    const s = { ...def.defaults(), solveFor: 'vmin' as const };
    ((def.fields[0] as any).fields[0] as any).apply('amp', s, s);
    expect(s.solveFor).toBe('m');
  });
  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<AmState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ vmin: 200 }, 'The envelope minimum (200 V) is above the envelope maximum (180 V).');
    err({ solveFor: 'vmin', m: 120 }, 'Above 100 % modulation (120 %) the envelope minimum is cut off at 0 V, so it cannot be found from the index.');
    err({ solveFor: 'vmax', m: 100 }, 'At 100 % modulation the envelope minimum is 0 V for any maximum, so the maximum cannot be found from the minimum.');
    err({ solveFor: 'vmax', m: 50, vmin: 0 }, 'With an envelope minimum of 0 V below 100 % modulation the carrier amplitude would be 0.');
    err({ given: 'amp', solveFor: 'ac', m: 0 }, 'With a modulation index of 0 the carrier amplitude cannot be found from the message amplitude.');
    err({ given: 'amp', solveFor: 'ac', am: 1e-12, m: 1 }, 'A message amplitude of 1 pV at 1 % would need a carrier amplitude of 100 pV, outside what this calculator accepts (1 nV to 10 MV).');
    err({ given: 'power', pc: 100, pt: 90 }, 'The total power (90 W) is less than the carrier power (100 W).');
    err({ given: 'power', pc: 1, pt: 1e3 }, 'The total power (1 kW) is far more than the carrier power (1 W): it would need a modulation index above 1000 %.');
    err({ vmax: 0 }, 'Envelope maximum must be more than 0.');
    err({ given: 'amp', am: -1 }, 'Message amplitude cannot be negative.');
    err({ r: 0 }, 'Load resistance must be more than 0.');
    err({ fm: 0 }, 'Message frequency must be more than 0.');
    err({ bch: 0 }, 'Channel width must be more than 0.');
    err({ given: 'x' as never }, 'Unknown input form "x".');
    err({ m: Number.NaN }, 'Modulation index is not a number.');
  });
});

describe('AM — review regressions', () => {
  it('overmodulated: the ideal-multiplier headline values say so; 100.0001 % is not printed as 100 %', () => {
    const r = run(def.examples!.find((x) => x.id === 'overmod')!.state);
    for (const k of ['ptot', 'eta', 'bw']) expect(r.results.find((x) => x.key === k)!.note, k).toContain('ideal multiplier');
    const j = run({ given: 'amp', ac: 1, am: 1.000001, solveFor: 'm' });
    expect(j.warnings[0]).toMatch(/^Overmodulated \(100\.0001 %\)/);
    expect(j.results.find((x) => x.key === 'm')!.display).toBe('100.0001 %');
  });
});

describe('AM — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 31, (st, rnd) => {
      st.m = 300 * rnd();
      st.vmin = st.vmax * rnd();
      st.pt = st.pc * (1 + 3 * rnd());
      st.am = st.ac * 2 * rnd();
      st.fm = st.fc * 10 ** (-1 - 4 * rnd());
    });
    expect(ok).toBeGreaterThan(300);
    const r = rng(2);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
});
