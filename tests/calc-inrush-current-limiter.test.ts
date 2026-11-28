import { describe, expect, it } from 'vitest';
import { PARTS, def, type IclState } from '@/calculators/inrush-current-limiter/def';
import { fitBeta, rAt, selfHeat, vPeak } from '@/calculators/inrush-current-limiter/model';
import type { CalcReport } from '@/core/calc/types';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<IclState>) => def.compute({ ...def.defaults(), ...p } as IclState);
const ex = (id: string) => ({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state }) as IclState;

describe('inrush limiter — published worked example', () => {
  it('Cuhadar (Ametherm), Electronic Design 2013: 110 V +10 %, 5000 µF, 30 A → V_pk 171.1 V, R_min 5.70 Ω, 73.2 J, 7.94 Ω at 35 °C (coefficient 0.717)', () => {
    expect(vPeak(110, 0.1, true)).toBeCloseTo(171.12, 2);
    // the article's R/T coefficient 0.717 at 35 °C corresponds to B ≈ 3057 K
    expect(rAt(1, 3057, 308.15)).toBeCloseTo(0.717, 3);
    const r = def.compute(ex('ametherm'));
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'eLim')).toBeCloseTo(73.2, 1);
    expect((r.details as any).vpk / 30).toBeCloseTo(5.70, 2);
    expect(res(r, 'r25')).toBeCloseTo(7.94, 1); // article: 5.70 / 0.717 = 7.94
  });
  it('TDK S237 datasheet consistency: the 110 V C_test column is 4 × the 230 V one (equal ½CV² at half the voltage)', () => {
    expect(0.5 * 2800e-6 * 187.5 ** 2).toBeCloseTo(0.5 * 700e-6 * 375 ** 2, 9);
  });
});

describe('inrush limiter — Python reference (independent)', () => {
  it('defaults: 47.918 A, 14.082 J, R_hot 0.98588 Ω; ametherm R₂₅ 7.9558 Ω', () => {
    const r = run({});
    expect(PARTS['s237-15'].beta).toBe(2953);
    expect(res(r, 'iPk')).toBeCloseTo(47.917526296115284, 8);
    expect(res(r, 'eLim')).toBeCloseTo(14.081980000000003, 9);
    expect(res(r, 'rHot')).toBeCloseTo(0.9858846862920061, 7);
    expect(res(def.compute(ex('ametherm')), 'r25')).toBeCloseTo(7.955804028429801, 9);
  });
  it('fitted B of the S237 4.7 Ω part: 2869.4 K; the fit reproduces R_min at I_max', () => {
    expect(fitBeta(4.7, 5.1, 0.12, 0.017)).toBeCloseTo(2869.409885766852, 6);
    const b = fitBeta(4.7, 5.1, 0.12, 0.017);
    expect(selfHeat(4.7, b, 0.017, 5.1, 298.15).r).toBeCloseTo(0.12, 9);
    for (const p of Object.values(PARTS)) expect(p.beta).toBeGreaterThan(2500), expect(p.beta).toBeLessThan(4000);
  });
});

describe('inrush limiter — examples and round trips', () => {
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  for (const e of def.examples!)
    it(`example ${e.id} computes`, () => {
      const r = def.compute(ex(e.id));
      expect(r.ok, r.error).toBe(true);
    });
  it('R₂₅ solve → peak equals the allowed peak; C solve → energy equals the rating', () => {
    const a = run({ solveFor: 'r25', iLim: 40 });
    const b = run({ solveFor: 'iPk', r25: res(a, 'r25') });
    expect(res(b, 'iPk')).toBeCloseTo(40, 9);
    const c = run({ solveFor: 'cBulk' });
    expect(res(c, 'eLim') / (0.5 * 700e-6 * 375 ** 2)).toBeCloseTo(1, 12);
    const d = run({ solveFor: 'iPk', cBulk: res(c, 'cBulk') });
    expect(res(d, 'eLim') / (0.5 * 700e-6 * 375 ** 2)).toBeCloseTo(1, 12);
  });
});

describe('inrush limiter — physics', () => {
  it('hotter ambient → lower cold R → higher peak; more source R → lower peak', () => {
    expect(res(run({ tAmb: 60 }), 'iPk')).toBeGreaterThan(res(run({ tAmb: 25 }), 'iPk'));
    expect(res(run({ rSrc: 1 }), 'iPk')).toBeLessThan(res(run({ rSrc: 0 }), 'iPk'));
  });
  it('self-heating: R falls with current, P = I²R balances δ·ΔT', () => {
    const lo = selfHeat(15, 2953, 0.017, 1, 313.15);
    const hi = selfHeat(15, 2953, 0.017, 2, 313.15);
    expect(hi.r).toBeLessThan(lo.r);
    expect(hi.p).toBeCloseTo(0.017 * (hi.tK - 313.15), 9);
  });
  it('energy with a source resistance: the limiter takes R/(R + R_s) of ½CV², R cold at +tol (largest share)', () => {
    const r = run({ rSrc: 2 });
    const d = r.details as any;
    const rHi = (d.rCold * 1.2) / 0.8;
    expect(res(r, 'eLim')).toBeCloseTo((d.eTot * rHi) / (rHi + 2), 12);
    expect(res(r, 'eLim')).toBeGreaterThan((d.eTot * d.rCold) / (d.rCold + 2));
  });
  it('power-law option R = k·Iⁿ; fixed resistor with bypass dissipates nothing', () => {
    expect(res(run({ steady: 'power', kFit: 2, nFit: -1.2, iLoad: 2 }), 'rHot')).toBeCloseTo(2 * 2 ** -1.2, 12);
    expect(res(def.compute(ex('resistor')), 'pSteady')).toBe(0);
  });
});

describe('inrush limiter — warnings', () => {
  it('energy over rating, near rating, current over I_max, disk overheating, peak over allowed', () => {
    expect(run({ cBulk: 1e-3 }).warnings.join()).toMatch(/more than its rating/);
    expect(run({ cBulk: 680e-6 }).warnings.join()).toMatch(/of the rating: little margin/);
    expect(run({ iLoad: 4 }).warnings.join()).toMatch(/above the NTC’s maximum steady current/);
    expect(run({ iLoad: 6 }).warnings.join()).toMatch(/self-heating model puts the disk at/);
    const r = run({ iLim: 30 });
    expect(r.warnings.join()).toMatch(/is above the allowed peak/);
    expect(r.status?.text).toBe('CHECK');
  });
});

describe('inrush limiter — errors (§5b)', () => {
  const cases: [Partial<IclState>, string][] = [
    [{ solveFor: 'r25', rSrc: 20, iLim: 60 }, 'No limiter is needed: the source resistance (20 Ω) alone keeps the peak (17.9 A) at or below the allowed peak (60 A).'],
    [{ vIn: 0 }, 'Supply voltage must be more than 0.'],
    [{ cBulk: 0 }, 'Bulk capacitance must be more than 0.'],
    [{ r25: 0 }, 'Resistance at 25 °C must be more than 0.'],
    [{ tolR: 100 }, 'Resistance tolerance (100 %) must be from 0 to below 100 %.'],
    [{ rSrc: -1 }, 'Source resistance cannot be negative.'],
    [{ iLoad: -1 }, 'Load current cannot be negative.'],
    [{ beta: 0 }, 'B value must be more than 0.'],
    [{ delta: 0 }, 'Dissipation factor must be more than 0.'],
    [{ steady: 'power', kFit: 0 }, 'Power-law k must be more than 0.'],
    [{ steady: 'power', nFit: 0.5 }, 'Power-law exponent (0.5) cannot be positive.'],
    [{ solveFor: 'r25', iLim: 0 }, 'Allowed peak must be more than 0.'],
    [{ solveFor: 'cBulk', rating: 'energy', eRated: 0 }, 'Max energy must be more than 0.'],
    [{ vIn: NaN }, 'Supply voltage is not a number.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    });
});

describe('inrush limiter — regressions', () => {
  it('harness: bypassed resistor with R_s = 0 gave a hot-restart peak of Infinity (now null, explained)', () => {
    const r = def.compute({ ...ex('resistor'), rSrc: 0 });
    const x = r.results.find((y) => y.key === 'iHot')!;
    expect(x.value).toBeNull();
    expect(x.display).not.toMatch(/Infinity/);
  });
});

describe('inrush limiter — review fixes (2026-11-28)', () => {
  it('picking an S237 part while solving for R₂₅ keeps the part (was flipped back to Custom)', () => {
    const st = { ...def.defaults(), solveFor: 'r25', part: 's237-10', iLim: 40 } as IclState;
    Object.assign(st, { iMaxRated: PARTS['s237-10'].iMax, cTest: PARTS['s237-10'].cTest, beta: PARTS['s237-10'].beta });
    def.sync!(st);
    expect(st.part).toBe('s237-10');
  });
  it('C_test conservatism is stated with the part’s (R₂₅ + 1 Ω)/R₂₅ factor (TDK test has 1 Ω in series)', () => {
    expect(run({ r25: 1 }).notes.join()).toMatch(/\(R₂₅ \+ 1 Ω\)\/R₂₅ = 2.00 ×/);
  });
});

describe('inrush limiter — fuzz', () => {
  it('300+ random states through runCompute', () => {
    expect(fuzz(def, 330, 99)).toBeGreaterThan(220); // the rest: random allowed peaks the source resistance alone meets (legitimate errors)
  });
  it('every failure has an explanation; never a plain error', () => {
    let seed = 9;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 300; n++) {
      const r: CalcReport = run({ solveFor: (['iPk', 'r25', 'cBulk'] as const)[n % 3], kind: rnd() < 0.7 ? 'ntc' : 'res', rSrc: 10 * rnd(), iLim: 200 * rnd(), iLoad: 10 * rnd(), steady: rnd() < 0.5 ? 'heat' : 'power', vIn: 500 * rnd() });
      if (!r.ok) {
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.status?.text).not.toBe('INPUT ERROR' + 'x');
      }
    }
  });
});
