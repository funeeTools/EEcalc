import { describe, expect, it } from 'vitest';
import { def } from '@/calculators/link-margin/def';
import { fastOutage, gammaP, marginFor, outage, qfunc, qinv, ricianSumCdf } from '@/calculators/link-margin/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Record<string, unknown>) => def.compute({ ...def.defaults(), ...p } as any);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const M = (fast: 'rayleigh' | 'rician' | 'none', k: number, sigma: number, branches = 1, combining: 'sc' | 'mrc' = 'mrc') => ({ fast, k, sigma, branches, combining });

describe('link margin — closed forms (Rappaport §5.6, Goldsmith §7.2)', () => {
  it('Rayleigh: P_out = 1 − exp(−10^(−M/10)), so 99 % needs 20 dB and 99.99 % needs 40 dB', () => {
    for (const m of [0, 3, 10, 20, 30]) expect(outage(m, M('rayleigh', 0, 0))).toBeCloseTo(1 - Math.exp(-(10 ** (-m / 10))), 12);
    expect(marginFor(1e-2, M('rayleigh', 0, 0))!).toBeCloseTo(19.9782, 3);
    expect(marginFor(1e-4, M('rayleigh', 0, 0))!).toBeCloseTo(39.99978, 4);
  });

  it('diversity: selection (1 − e^(−x))^L and MRC 1 − e^(−x)(1 + x) for two branches', () => {
    const x = 0.05;
    expect(fastOutage(x, M('rayleigh', 0, 0, 3, 'sc'))).toBeCloseTo((1 - Math.exp(-x)) ** 3, 14);
    expect(fastOutage(x, M('rayleigh', 0, 0, 2, 'mrc'))).toBeCloseTo(1 - Math.exp(-x) * (1 + x), 14);
    expect(gammaP(4, 0.3)).toBeCloseTo(1 - Math.exp(-0.3) * (1 + 0.3 + 0.045 + 0.0045), 14);
  });

  it('log-normal: Q(M/σ); 90 % cell-edge coverage needs 1.2816 σ', () => {
    expect(qfunc(1.2815516)).toBeCloseTo(0.1, 6);
    expect(qinv(0.1)).toBeCloseTo(1.2815516, 5);
    expect(marginFor(0.1, M('none', 0, 8))!).toBeCloseTo(8 * 1.2815516, 4);
  });

  it('Rician tends to Rayleigh as K → 0 and has no cancellation at tiny outages', () => {
    expect(ricianSumCdf(0.1, 1e-9, 1)).toBeCloseTo(1 - Math.exp(-0.1), 9);
    expect(ricianSumCdf(1e-8, 10, 1)).toBeGreaterThan(0);
    expect(ricianSumCdf(1e-8, 10, 1)).toBeLessThan(1e-8);
  });
});

describe('link margin — independent Python reference (pdf integration / generalised Marcum Q series)', () => {
  it('matches at the example states', () => {
    expect(res(run(ex('rayleigh-9999')), 'margin')).toBeCloseTo(39.999783, 4);
    expect(res(run(ex('mrc-2')), 'margin')).toBeCloseTo(18.474292, 4);
    expect(res(run(ex('rician-los')), 'margin')).toBeCloseTo(9.520189, 4);
    expect(res(run(ex('urban-99')), 'margin')).toBeCloseTo(24.007750, 3);
    expect(res(run(ex('cell-edge')), 'margin')).toBeCloseTo(10.252413, 4);
    expect(res(run(ex('avail-from-margin')), 'avail')).toBeCloseTo(95.886657, 3);
    // MRC of three Rician K = 3 branches at x = 0.05 (non-central χ², 6 degrees of freedom)
    expect(ricianSumCdf(0.05, 3, 3) / 2.1735077e-7).toBeCloseTo(1, 5);
    // composite with diversity (Rician K = 20.8, 6-branch MRC, σ = 9.13 dB) vs a converged 0.05 dB trapezoid
    const comp = outage(50.54628849029541, { fast: 'rician', k: 10 ** 1.3179616928100586, sigma: 9.126912117004395, branches: 6, combining: 'mrc' });
    expect(comp / 9.0904e-11).toBeCloseTo(1, 2);
  });
});

describe('link margin — solve round trips and physics', () => {
  it('margin → availability → margin', () => {
    for (const st of [ex('urban-99'), ex('mrc-2'), ex('rician-los'), { fast: 'rician', kDb: 3, sigma: 5, branches: 3, combining: 'sc', avail: 99.9 }]) {
      const r = run({ ...st, solveFor: 'margin' });
      const back = run({ ...st, solveFor: 'avail', margin: res(r, 'margin') });
      expect(Math.abs(res(back, 'avail') - (run({ ...st, solveFor: 'margin' }).details!.availability as number))).toBeLessThan(1e-6);
      const again = run({ ...st, solveFor: 'margin', avail: res(back, 'avail') });
      expect(Math.abs(res(again, 'margin') - res(r, 'margin'))).toBeLessThan(1e-6);
    }
  });

  it('more margin, more K or more branches always reduce the outage; shadowing adds to it', () => {
    const base = M('rayleigh', 0, 0);
    expect(outage(25, base)).toBeLessThan(outage(20, base));
    expect(outage(20, M('rician', 10, 0))).toBeLessThan(outage(20, base));
    expect(outage(20, M('rayleigh', 0, 0, 2))).toBeLessThan(outage(20, base));
    expect(outage(20, M('rayleigh', 0, 0, 2, 'mrc'))).toBeLessThan(outage(20, M('rayleigh', 0, 0, 2, 'sc')));
    expect(outage(20, M('rayleigh', 0, 6))).toBeGreaterThan(outage(20, base));
  });
});

describe('link margin — errors, warnings, examples, fuzz', () => {
  it('each failure path has its own message', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ avail: 100 }, 'Availability must be less than 100 %.'],
      [{ avail: 0 }, 'Availability must be more than 0 %.'],
      [{ fast: 'none', sigma: 0 }, 'With no fast fading the shadowing standard deviation must be more than 0 dB.'],
      [{ fast: 'rayleigh', sigma: 20, avail: 99.9999999999 }, 'An availability of 99.9999999999 % would need a fade margin above 150 dB with this fading.'],
      [{ kDb: NaN }, 'Rician K-factor is not a number.'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('warnings: budget short of the need, high nines on one branch, steady Rician, negative margin', () => {
    expect(run({ budget: 10 }).warnings.some((w) => w.includes('short of'))).toBe(true);
    expect(run({ budget: 10 }).status?.text).toBe('SHORT');
    expect(run({}).status?.text).toBe('MARGIN OK');
    expect(run({ sigma: 0, avail: 99.999 }).warnings.some((w) => w.includes('per extra nine'))).toBe(true);
    expect(run({ fast: 'rician', kDb: 18 }).warnings.some((w) => w.includes('almost steady'))).toBe(true);
    expect(run({ solveFor: 'avail', margin: -3 }).warnings.some((w) => w.includes('negative'))).toBe(true);
  });

  it('the shadowing-only switch keeps a working page (σ = 0 becomes 8 dB)', () => {
    const st = normalizeState(def, { ...def.defaults(), sigma: 0 }) as any;
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'fast');
    st.fast = 'none';
    f.apply('none', st, st);
    expect(st.sigma).toBe(8);
    expect(runCompute(def, st).ok).toBe(true);
  });

  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...e.state })).ok, e.id).toBe(true);
  });

  it('fuzz: 320 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 320, 2027, (st, rnd) => {
      if (st.fast === 'none' && !(st.sigma > 0)) st.sigma = 4;
      st.avail = 100 * (1 - 10 ** (-0.5 - 6 * rnd()));
    });
    expect(ok).toBeGreaterThan(280);
  });

  it('compute stays fast for the examples (< 50 ms)', () => {
    const t0 = performance.now();
    for (const e of def.examples!) run(e.state);
    expect((performance.now() - t0) / def.examples!.length).toBeLessThan(50);
  });
});

describe('link margin — review regressions (2026-11-29)', () => {
  it('one-branch composite resolves the steep high-K Rician edge (0.01 dB trapezoid reference)', () => {
    expect(outage(40, M('rician', 100, 12)) / 4.42e-4).toBeCloseTo(1, 1);
    expect(marginFor(1e-3, M('rician', 10 ** 1.8, 7.35))!).toBeCloseTo(22.91, 1);
  });

  it('margins below −30 dB are solved, and below −150 dB the message says so', () => {
    expect(res(run({ fast: 'none', sigma: 20, avail: 0.01 }), 'margin')).toBeCloseTo(20 * -3.7190165, 2);
    expect(run({ fast: 'none', sigma: 20, avail: 1e-13 }).error).toBe('An availability of 1e-13 % would need a fade margin below −150 dB with this fading.');
  });

  it('an availability solve never writes 100 %, so the margin solve still works afterwards', () => {
    for (const st of [{ fast: 'rician', kDb: 20, sigma: 0, margin: 30 }, { ...ex('cell-edge'), margin: 80 }]) {
      const r = run({ ...st, solveFor: 'avail' });
      expect(res(r, 'avail')).toBeLessThan(100);
      expect(run({ ...st, solveFor: 'margin', avail: res(r, 'avail') }).ok).toBe(true);
    }
  });

  it('in the availability solve the budget is not compared with the typed margin, and no nines warning fires', () => {
    const r = run({ solveFor: 'avail', margin: 150, sigma: 0, budget: 20 });
    expect(r.results.some((x) => x.key === 'spare')).toBe(false);
    expect(r.status).toBeUndefined();
    expect(r.warnings.some((w) => w.includes('short of') || w.includes('per extra nine'))).toBe(false);
    expect(r.results.some((x) => x.key === 'availBudget')).toBe(true);
  });

  it('with one branch the composite comparison row is not repeated', () => {
    expect(run({}).results.some((x) => x.key === 'mComp')).toBe(false);
    expect(run({ branches: 2 }).results.some((x) => x.key === 'mComp')).toBe(true);
  });
});

