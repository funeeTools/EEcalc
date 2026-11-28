import { describe, expect, it } from 'vitest';
import { def, type SolarState } from '@/calculators/solar-panel-sizing/def';
import { PVWATTS_LOSSES, LOSS_KEYS, cellTemp, lossFactor } from '@/calculators/solar-panel-sizing/model';
import type { CalcReport } from '@/core/calc/types';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<SolarState>) => def.compute({ ...def.defaults(), ...p } as SolarState);
const ex = (id: string) => ({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state }) as SolarState;
const L = (p: number, h: number, kind: 'dc' | 'ac' = 'dc') => ({ name: 'x', p, h, kind });

describe('solar sizing — published values', () => {
  it('PVWatts V5 manual (Dobos 2014, NREL/TP-6A20-62641) Table 6 / eq. 9: default losses total 14.08 % with 3 % availability', () => {
    const f = lossFactor([...LOSS_KEYS.map((k) => PVWATTS_LOSSES[k]), 3]);
    expect((1 - f) * 100).toBeCloseTo(14.08, 2);
    // the page leaves availability out (an off-grid system has no grid outages): 11.42 %
    expect((1 - lossFactor(LOSS_KEYS.map((k) => PVWATTS_LOSSES[k]))) * 100).toBeCloseTo(11.418, 3);
  });
  it('NOCT model (Duffie & Beckman §23.3): NOCT 45 °C, 25 °C air, 1 kW/m² → 56.25 °C cell', () => expect(cellTemp(25, 45)).toBeCloseTo(56.25, 12));
});

describe('solar sizing — Python reference (independent re-implementation)', () => {
  it('defaults: 599.52 W array, 260.94 Ah at 24 V', () => {
    const r = run({});
    expect(res(r, 'pArray')).toBeCloseTo(599.5204536275584, 8);
    expect(res(r, 'cBatt')).toBeCloseTo(260.9375, 9);
    expect(res(r, 'eBus')).toBeCloseTo(1670, 9);
  });
  it('telemetry (PWM, lead-acid): 130.95 W, 181.25 Ah', () => {
    const r = def.compute(ex('telemetry'));
    expect(res(r, 'pArray')).toBeCloseTo(130.9524180241582, 8);
    expect(res(r, 'cBatt')).toBeCloseTo(181.25, 9);
  });
  it('check (given 1.2 kW + 208 Ah at 48 V): 1653.6 Wh/day, 4.976 days', () => {
    const r = def.compute(ex('check'));
    expect(res(r, 'eMax')).toBeCloseTo(1653.5860191795803, 7);
    expect(res(r, 'days')).toBeCloseTo(4.975948553054662, 9);
    expect(r.status?.text).toBe('ARRAY COVERS LOAD');
  });
});

describe('solar sizing — examples and round trips', () => {
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  for (const e of def.examples!)
    it(`example ${e.id} computes`, () => {
      const r = def.compute(ex(e.id));
      expect(r.ok, r.error).toBe(true);
    });
  it('design → given battery → given array round trip (1e-9)', () => {
    const a = run({});
    const pa = res(a, 'pArray');
    const c = res(a, 'cBatt');
    const b = run({ solveFor: 'days', cBatt: c });
    expect(res(b, 'days')).toBeCloseTo(3, 9);
    expect(res(b, 'pArray') / pa).toBeCloseTo(1, 12);
    const m = run({ solveFor: 'eMax', pArray: pa, cBatt: c });
    expect(res(m, 'eMax') / res(a, 'eLoad')).toBeCloseTo(1, 9);
    expect(res(m, 'days')).toBeCloseTo(3, 9);
    const back = run({ solveFor: 'pArray', days: res(b, 'days') });
    expect(res(back, 'cBatt') / c).toBeCloseTo(1, 9);
  });
});

describe('solar sizing — physics', () => {
  it('array falls with peak sun hours, battery rises with days, hot modules need more array', () => {
    expect(res(run({ psh: 5 }), 'pArray')).toBeLessThan(res(run({ psh: 4 }), 'pArray'));
    expect(res(run({ days: 4 }), 'cBatt')).toBeGreaterThan(res(run({ days: 3 }), 'cBatt'));
    expect(res(run({ tAmb: 40 }), 'pArray')).toBeGreaterThan(res(run({ tAmb: 10 }), 'pArray'));
    // AC loads through a less efficient inverter need more
    expect(res(run({ etaInv: 80 }), 'pArray')).toBeGreaterThan(res(run({ etaInv: 95 }), 'pArray'));
  });
  it('PWM utilisation = V_ch/(N_s·V_mp) and no temperature factor', () => {
    const r = def.compute(ex('telemetry'));
    expect(res(r, 'etaCtrlEff')).toBeCloseTo(13.5 / 18, 12);
    expect(res(r, 'fT')).toBe(1);
  });
  it('MPPT current = P_inst·η/V_sys; PV circuit 1.25·I_sc (NEC 690.8)', () => {
    const r = run({});
    expect(res(r, 'iCtrl')).toBeCloseTo((800 * 0.97) / 24, 9);
    expect(res(r, 'iPv')).toBeCloseTo(1.25 * 13.9, 12);
  });
});

describe('solar sizing — warnings', () => {
  it('PWM mismatch, hot V_mp, short autonomy, array too small', () => {
    expect(def.compute(ex('pwm-mismatch')).warnings.join()).toMatch(/PWM uses only 42.2 %/);
    expect(run({ ctrl: 'pwm', vCharge: 27, vmp: 15, ns: 2, tAmb: 45 }).warnings.join()).toMatch(/On hot days the string V_mp falls/);
    expect(run({ days: 0.5 }).warnings.join()).toMatch(/Autonomy is under a day/);
    const r = run({ solveFor: 'eMax', pArray: 300 });
    expect(r.warnings.join()).toMatch(/The array covers only/);
    expect(r.status?.text).toBe('ARRAY TOO SMALL');
  });
});

describe('solar sizing — errors (§5b)', () => {
  const cases: [Partial<SolarState>, string][] = [
    [{ loads: [] }, 'Add at least one load.'],
    [{ loads: [L(-1, 3)] }, 'The power of load 1 cannot be negative.'],
    [{ loads: [L(10, 25)] }, 'The hours of load 1 (25 h) must be from 0 to 24 a day.'],
    [{ loads: [L(0, 3), L(10, 0)] }, 'The loads use no energy (0 Wh a day), so there is nothing to size.'],
    [{ ctrl: 'pwm', vCharge: 40, vmp: 31, ns: 1 }, 'The string’s maximum-power voltage (31 V) is not above the battery charging voltage (40 V): a PWM controller would get only a small, unpredictable part of the modules’ current.'],
    [{ ctrl: 'pwm', vCharge: 13.5 }, 'The battery charging voltage (13.5 V) is below the system voltage (24 V).'],
    [{ ns: 1, vmp: 20 }, 'The string’s maximum-power voltage (20 V) is not above the system voltage (24 V), so a (step-down) MPPT controller cannot charge the battery from it.'],
    [{ psh: 0 }, 'Peak sun hours must be more than 0.'],
    [{ etaBatt: 0 }, 'Round-trip efficiency (0 %) must be more than 0 and at most 100 %.'],
    [{ lSoil: 100 }, 'Each PV loss must be from 0 to below 100 % (one is 100 %).'],
    [{ vSys: NaN }, 'System voltage is not a number.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    });
});

describe('solar sizing — regressions', () => {
  it('harness: the hidden max-load box kept a stale 1500 Wh in design mode (now written back = the profile)', () => {
    const r = run({});
    const x = r.results.find((y) => y.key === 'eMax')!;
    expect(x.solved).toBe(true);
    expect(x.value).toBeCloseTo(1650, 9);
  });
  it('harness: switching the van example to PWM kept a 27 V charging voltage (now 2.25 V/cell of the system)', () => {
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'ctrl');
    const st = ex('van');
    st.ctrl = 'pwm';
    f.apply('pwm', st, st);
    expect(st.vCharge).toBe(13.5);
    expect(def.compute(st).ok).toBe(true);
  });
});

describe('solar sizing — review fixes (2026-11-28)', () => {
  it('telemetry example (PWM, one 18 V module) moved to a 24 V system is refused, not sized at 131 W', () => {
    const r = def.compute({ ...ex('telemetry'), vSys: 24 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The battery charging voltage (13.5 V) is below the system voltage (24 V).');
    const r2 = def.compute({ ...ex('telemetry'), vSys: 24, vCharge: 27 });
    expect(r2.error).toMatch(/^The string’s maximum-power voltage \(18 V\) is not above the battery charging voltage \(27 V\)/);
  });
  it('MPPT: hot string V_mp close to the charging battery warns', () => {
    expect(run({ ns: 1, vmp: 31, tAmb: 45 }).warnings.join()).toMatch(/too close to the battery while it charges/);
    expect(run({}).warnings.join()).not.toMatch(/too close/);
  });
  it('PWM charging voltage far above the system voltage warns', () => expect(def.compute({ ...ex('telemetry'), vCharge: 16, vmp: 18 }).warnings.join()).toMatch(/far above the 12 V system voltage/));
});

describe('solar sizing — fuzz', () => {
  it('300+ random states through runCompute: finite, stable, in range', () => {
    const ok = fuzz(def, 330, 2027, (st, rnd) => {
      st.loads = [L(10 ** (4 * rnd()), 24 * rnd(), rnd() < 0.5 ? 'ac' : 'dc'), L(100 * rnd(), 24 * rnd())];
      // keep the string above the battery (the page refuses the rest, see the error tests)
      st.vSys = [12, 24, 48][Math.floor(3 * rnd())];
      st.vCharge = st.vSys * (1 + 0.2 * rnd());
      st.ns = Math.min(30, Math.max(st.ns, Math.ceil((st.vCharge * 1.1) / st.vmp)));
    });
    expect(ok).toBeGreaterThan(250);
  });
  it('every failure carries an explanation', () => {
    let seed = 5;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 300; n++) {
      const r: CalcReport = run({ solveFor: (['pArray', 'days', 'eMax'] as const)[n % 3], ctrl: rnd() < 0.5 ? 'pwm' : 'mppt', vCharge: 60 * rnd(), vmp: 5 + 40 * rnd(), ns: 1 + Math.floor(3 * rnd()), loads: [L(rnd() < 0.2 ? 0 : 500 * rnd(), 24 * rnd())] });
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
    }
  });
});
