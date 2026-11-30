import { describe, expect, it } from 'vitest';
import { def, type RtdState } from '@/calculators/rtd-temperature/def';
import { IEC, dRdT, rOfT, tOfR, tolerance } from '@/calculators/rtd-temperature/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<RtdState>) => def.compute({ ...def.defaults(), ...p });
const page = (p: Partial<RtdState>) => runCompute(def, { ...def.defaults(), ...p });

describe('rtd-temperature: IEC 60751 curve', () => {
  it('Isotech “Industrial PRT Tables, R(0) = 100.00 Ω, IEC 60751 Ed2 2008” values to 0.005 Ω', () => {
    const table: [number, number][] = [[-200, 18.52], [-150, 39.72], [-100, 60.26], [-40, 84.27], [-1, 99.61], [0, 100], [25, 109.73], [100, 138.51], [200, 175.86], [300, 212.05], [500, 280.98], [610, 316.92], [850, 390.48]];
    for (const [t, r] of table) expect(Math.abs(rOfT(t, 100) - r), `${t} °C`).toBeLessThan(0.0051);
  });
  it('TI SBAA275A Table 1-1: resistance tolerance at 0 °C and temperature tolerance at 100 °C per class', () => {
    const at0: Record<string, number> = { AA: 0.04, A: 0.06, B: 0.12, C: 0.24 };
    const at100: Record<string, number> = { AA: 0.27, A: 0.35, B: 0.8, C: 1.6 };
    for (const c of ['AA', 'A', 'B', 'C'] as const) {
      // TI rounds 0.2345 Ω (class C) up to 0.24
      expect(Math.abs(tolerance(c, 0) * dRdT(0, 100) - at0[c])).toBeLessThan(0.0056);
      expect(tolerance(c, 100)).toBeCloseTo(at100[c], 12);
    }
  });
  it('mean α between 0 and 100 °C is 0.00385055 (the “385” curve), Pt1000 = 10 × Pt100', () => {
    expect(res(run({}), 'alpha0100')).toBeCloseTo(0.00385055, 8);
    expect(rOfT(-123.4, 1000)).toBeCloseTo(10 * rOfT(-123.4, 100), 9);
  });
  it('Python bisection reference: T(150 Ω) = 130.447258763842 °C, T(80 Ω) = −50.771137039532 °C', () => {
    expect(tOfR(150, 100)!).toBeCloseTo(130.44725876384177, 9);
    expect(tOfR(80, 100)!).toBeCloseTo(-50.77113703953212, 9);
    for (const t of [-200, -199.99, -73.2, -1e-9, 0, 1e-9, 412.5, 850]) expect(tOfR(rOfT(t, 100, IEC), 100, IEC)!).toBeCloseTo(t, 9);
  });
});

describe('rtd-temperature: circuit (Python cross-check)', () => {
  it('2-wire, 0.5 Ω leads at 25 °C reads 2.578691474 K high', () => {
    expect(res(run({ temp: 25, wires: '2', rLead: 0.5 }), 'leadErr')).toBeCloseTo(2.5786914743068863, 8);
  });
  it('3-wire divider (3.3 V, 1 kΩ, δ 2 mW/K) at 25 °C: V_m = 327.5079 mV, ΔT = 0.48431 K', () => {
    const r = run({ temp: 25, wires: '3', excite: 'divider', vs: 3.3, rRef: 1e3, rLead: 0.5, delta: 2e-3 });
    expect(res(r, 'vMeas')).toBeCloseTo(0.32750789180663054, 12);
    expect(res(r, 'selfHeat')).toBeCloseTo(0.48430733479412436, 10);
  });
  it('4-wire removes the leads; 3-wire current excitation leaves the mismatch', () => {
    expect(res(run({ wires: '4', rLead: 10 }), 'leadErr')).toBe(0);
    expect(res(run({ wires: '3', rLead: 2, mismatch: 5 }), 'rx')).toBeCloseTo(0.1, 12);
  });
});

describe('rtd-temperature: solve round trips', () => {
  for (const excite of ['current', 'divider'] as const)
    for (const wires of ['2', '3', '4'] as const)
      for (const t of [-187.3, -12.5, 0, 63.4, 777]) {
        it(`${excite}, ${wires}-wire, ${t} °C: T → R, V → T`, () => {
          const base = { excite, wires, rLead: 1.3, mismatch: 4, element: 'pt1000' as const, r0: 1000 };
          const fwd = page({ ...base, solveFor: 'r', temp: t });
          expect(fwd.ok).toBe(true);
          const r = res(fwd, 'r');
          const v = res(fwd, 'vMeas');
          expect(res(page({ ...base, solveFor: 'temp', r }), 'temp')).toBeCloseTo(t, 7);
          const back = page({ ...base, solveFor: 'tempFromV', vMeas: v });
          expect(res(back, 'temp')).toBeCloseTo(t, 7);
          expect(res(back, 'r') / r).toBeCloseTo(1, 9);
        });
      }
});

describe('rtd-temperature: limits, warnings, examples', () => {
  it('sensitivity falls with temperature; R rises monotonically', () => {
    let prev = 0;
    for (let t = -200; t <= 850; t += 10) {
      expect(rOfT(t, 100)).toBeGreaterThan(prev);
      prev = rOfT(t, 100);
    }
    expect(dRdT(850, 100)).toBeLessThan(dRdT(0, 100));
  });
  it('warns outside the class validity, for heavy self-heating, 2-wire class A and big lead error', () => {
    expect(run({ temp: 550 }).warnings.join(' ')).toMatch(/tolerance \(film\) is not specified/);
    expect(run({ iExc: 5e-3, delta: 1e-3 }).warnings.join(' ')).toMatch(/25 % of the class tolerance/);
    expect(run({ wires: '2', tolClass: 'A' }).warnings.join(' ')).toMatch(/3- or 4-wire connection/);
    expect(run({ wires: '2', rLead: 1 }).warnings.join(' ')).toMatch(/^The leads add|The leads add/);
    expect(run({}).warnings).toEqual([]);
  });
  it('element preset follows R₀', () => {
    const st = { ...def.defaults(), r0: 1000 };
    def.sync!(st);
    expect(st.element).toBe('pt1000');
    st.r0 = 200;
    def.sync!(st);
    expect(st.element).toBe('custom');
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(e.state) })).ok, e.id).toBe(true);
  });
  it('fuzz: 400 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 400, 4242, (st, rnd) => {
      // keep the excitation realistic: absurd currents are a deliberate error (self-heating beyond the range)
      st.iExc = Math.min(st.iExc, 5e-3);
      st.vs = Math.min(st.vs, 30);
      st.delta = Math.max(st.delta, 1e-4);
      if (st.tLo >= st.tHi) [st.tLo, st.tHi] = [-200 + 300 * rnd(), 300 + 500 * rnd()];
      if (st.solveFor === 'temp') st.r = st.r0 * (0.2 + 3.6 * rnd());
      if (st.solveFor === 'tempFromV') st.vMeas = rnd() * (st.excite === 'divider' ? st.vs : st.iExc * st.r0 * 3);
      if (st.coef === 'custom' && rnd() < 0.7) Object.assign(st, { cvdA: 3.9e-3, cvdB: -5.8e-7, cvdC: -4e-12 * rnd() });
    });
    expect(ok).toBeGreaterThan(250);
    const rnd = Math.random;
    for (let k = 0; k < 50; k++) {
      const r = page({ solveFor: 'temp', r: 1 + 999 * rnd() });
      if (!r.ok) expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });
});

describe('rtd-temperature: review regressions (2026-11-30)', () => {
  it('#2 absurd self-heating is an error, not a warning', () => {
    const r = page({ excite: 'divider', vs: 1000, rRef: 1e-3, delta: 1e-6 });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^The excitation would heat the sensor by .* more than its whole −200…850 °C range\.$/);
  });
  it('#1 3-wire current excitation leaves only the mismatch; divider 3-wire leaves one lead', () => {
    expect(res(run({ wires: '3', excite: 'current', rLead: 0.5, mismatch: 1 }), 'rx')).toBeCloseTo(0.005, 12);
    expect(res(run({ wires: '3', excite: 'divider', rLead: 0.5 }), 'rx')).toBeCloseTo(0.5, 12);
  });
});

describe('rtd-temperature: errors (§5b)', () => {
  const err = (p: Partial<RtdState>, msg: string) => {
    const r = page(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('every failure path has a short message and an explanation', () => {
    err({ solveFor: 'temp', r: 10 }, 'The resistance (10 Ω) is below the lowest value of the platinum curve (18.52 Ω at −200 °C).');
    err({ solveFor: 'temp', r: 500 }, 'The resistance (500 Ω) is above the highest value of the platinum curve (390.48 Ω at 850 °C).');
    err({ solveFor: 'tempFromV', vMeas: 0.001, wires: '2', rLead: 1 }, 'The measured voltage (1 mV) is lower than the leads alone would give (2 mV).');
    err({ solveFor: 'tempFromV', vMeas: 0.5 }, 'The measured voltage (500 mV) is outside what this sensor gives from −200 to 850 °C (18.53 mV to 390.5 mV).');
    err({ solveFor: 'tempFromV', excite: 'divider', vMeas: 3.3 }, 'The measured voltage (3.3 V) must be below the divider supply (3.3 V).');
    err({ coef: 'custom', cvdB: -5e-6 }, 'These coefficients do not give a resistance that rises steadily from −200 to 850 °C.');
    err({ coef: 'custom', cvdA: NaN }, 'A Callendar–Van Dusen coefficient is not a number.');
    err({ tLo: 100, tHi: 50 }, 'The range high end (50.00 °C) must be above the low end (100.0 °C).');
    err({ solveFor: 'temp', r: 0 }, 'RTD resistance must be more than 0.');
    err({ r0: 0 }, 'Resistance at 0 °C must be more than 0.');
    err({ rLead: -1 }, 'Resistance per lead cannot be negative.');
    err({ mismatch: -1 }, 'Lead mismatch cannot be negative.');
    err({ iExc: 0 }, 'Excitation current must be more than 0.');
    err({ excite: 'divider', vs: 0 }, 'Divider supply must be more than 0.');
    err({ excite: 'divider', rRef: 0 }, 'Reference resistor must be more than 0.');
    err({ delta: 0 }, 'Dissipation constant must be more than 0.');
    err({ vs: NaN }, 'Divider supply is not a number.');
  });
});
