import { describe, expect, it } from 'vitest';
import { def, type StepperState } from '@/calculators/stepper-motor/def';
import { K_SQUARE, RPM, availableTorque, cornerSpeed, cornerSpeedLOnly, kt, microstepTorque, pullout, staticLagDeg } from '@/calculators/stepper-motor/model';
import { MOTORS } from '@/calculators/stepper-motor/def';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<StepperState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const m17 = { stepDeg: 1.8, tH: 0.59, tD: 0, iR: 2.0, r: 1.6, l: 3e-3 };

describe('stepper: data sheets and published formulas', () => {
  it('17HS19-2004S1 drawing A0842: 1.8° → 200 full steps, 3200 pulses/rev at 1/16; GT2 20T → 12.5 µm per pulse', () => {
    const r = run({});
    expect(res(r, 'fullSteps')).toBe(200);
    expect(res(r, 'stepsRev')).toBe(3200);
    expect(res(r, 'travel')).toBeCloseTo(0.04, 15);
    expect(res(r, 'linRes')).toBeCloseTo(12.5e-6, 15);
    // 150 mm/s on 40 mm/rev = 225 rpm = 12 kHz STEP
    expect(res(r, 'n') / RPM).toBeCloseTo(225, 9);
    expect(res(r, 'f')).toBeCloseTo(12000, 6);
  });
  it('stepper FAQ back-EMF estimate E_pk = √2·π·T_H·(rev/s)/I_R (holding torque with both phases on) equals K_t·ω', () => {
    for (const [tH, iR, rps] of [[0.59, 2, 5], [1.58, 2.8, 12]]) {
      const e = kt({ ...m17, tH, iR }) * 2 * Math.PI * rps;
      expect(e).toBeCloseTo((Math.SQRT2 * Math.PI * tH * rps) / iR, 12);
    }
  });
  it('sinusoidal torque–angle curve: one microstep at 1/16 moves against T_0·sin(5.625°); the lag at T_0/√2 is half a full step', () => {
    expect(microstepTorque(1, 16)).toBeCloseTo(Math.sin((5.625 * Math.PI) / 180), 15);
    expect(microstepTorque(1, 1)).toBeCloseTo(1, 15);
    expect(staticLagDeg(1, Math.SQRT1_2, 1.8)).toBeCloseTo(0.9, 12);
  });
});

describe('stepper: Python cross-check (independent brute-force load-angle scan, stepper_ref2.py)', () => {
  it('defaults: shortest ramp 4.285449 ms (below the corner)', () => {
    expect(res(run({}), 'tAcc')).toBeCloseTo(0.004285449057325613, 12);
  });
  it('supply for 1000 rpm at 0.15 N·m: 15.26770 V', () => {
    const r = runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(ex('voltage-for-speed')) }));
    expect(res(r, 'vS')).toBeCloseTo(15.26769604787136, 5);
  });
  it('CNC example: top speed 60.47556 rad/s', () => {
    const r = runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(ex('cnc-screw-top-speed')) }));
    expect(res(r, 'n')).toBeCloseTo(60.47555920055066, 5);
  });
});

describe('stepper: review 2026-11-30 regressions', () => {
  // Minebea 23KY-K data sheet p. 2, pull-out at 24 V, chopper, 2.8 A; x = full-step Hz (400 steps/rev), read from the plot
  const curve: Record<string, Record<number, number>> = {
    '23ky-k040b': { 200: 0.92, 600: 0.98, 1000: 0.905, 1500: 0.73, 2000: 0.58, 3000: 0.4, 4000: 0.3, 5000: 0.24, 6000: 0.2, 8000: 0.145 },
    '23ky-k740b': { 200: 1.37, 600: 1.36, 1000: 1.14, 1500: 0.8, 2000: 0.61, 3000: 0.4, 4000: 0.3, 5000: 0.235, 6000: 0.19, 8000: 0.135 },
  };
  for (const [k, pts] of Object.entries(curve))
    it(`Minebea 23KY-K data sheet pull-out curve, ${k} at 24 V: within ±16 % from 30 to 1200 rpm`, () => {
      for (const [hz, t] of Object.entries(pts)) {
        const tm = availableTorque(MOTORS[k].m as any, { vS: 24, iD: 2.8, kV: K_SQUARE }, (+hz / 400) * 2 * Math.PI);
        expect(Math.abs(tm / t - 1), `${hz} Hz`).toBeLessThan(0.16);
      }
    });
  it('best load angle: torque does not stop where the back-EMF equals the supply (17HS19 at 1500 rpm, 24 V: 250.3 mN·m)', () => {
    const r = run({ trans: 'direct', speedForm: 'n', n: 1500 * RPM });
    expect(r.ok).toBe(true);
    expect(res(r, 'tAvail')).toBeCloseTo(0.2503015211760546, 5);
    const po = pullout(m17, { vS: 24, iD: 1.4, kV: K_SQUARE }, 1500 * RPM);
    expect(po.id).toBeLessThan(0); // the current leads the back-EMF
  });
  it('data-sheet rotor inertias: 23KY-K040B 200 g·cm², 23KY-K740B 360 g·cm²', () => {
    expect(MOTORS['23ky-k040b'].m.jR).toBeCloseTo(200e-7, 15);
    expect(MOTORS['23ky-k740b'].m.jR).toBeCloseTo(360e-7, 15);
  });
  it('12 V edge example with either NEMA 23 preset still solves (282 and 269 mN·m)', () => {
    for (const [k, t] of [['23ky-k040b', 0.282], ['23ky-k740b', 0.269]] as const) {
      const r = run({ ...ex('low-voltage'), motor: k, ...MOTORS[k].m });
      expect(r.ok, k).toBe(true);
      expect(res(r, 'tAvail')).toBeCloseTo(t, 3);
    }
  });
  it('error texts quote the torque really available and never a negative torque', () => {
    expect(run({ solveFor: 'n', vS: 1.5, tL: 0.15 }).error).toBe('The load torque with the safety factor (300 mN·m) is more than the motor makes even at low speed (249 mN·m).');
    const r = run({ tD: 0.1, speedForm: 'n', n: 5000 * RPM });
    expect(r.error).toBe('At 5000 rpm the motor has no torque left for the load (the load torque with the safety factor is 100 mN·m).');
    expect((r.errorDetail ?? []).join(' ')).not.toMatch(/−\d/);
  });
});

describe('stepper: solve round trips', () => {
  const base = { ...def.defaults(), speedForm: 'n' as const, n: 400 * RPM, tAcc: 0.08 };
  const back = (r: ReturnType<typeof run>, k: keyof StepperState) => run({ ...base, solveFor: 'tAcc', [k]: res(r, k), ...(k === 'n' ? { n: res(r, 'n') } : {}) });
  it('top speed → ramp time', () => {
    const r = run({ ...base, solveFor: 'n' });
    expect(res(back(r, 'n'), 'tAcc')).toBeCloseTo(0.08, 9);
  });
  it('load torque → ramp time', () => {
    const r = run({ ...base, solveFor: 'tL' });
    expect(res(back(r, 'tL'), 'tAcc')).toBeCloseTo(0.08, 9);
  });
  it('supply voltage → ramp time (above and below the corner)', () => {
    for (const n of [200, 900]) {
      const b = { ...base, n: n * RPM };
      const r = run({ ...b, solveFor: 'vS' });
      expect(res(run({ ...b, solveFor: 'tAcc', vS: res(r, 'vS') }), 'tAcc'), `${n} rpm`).toBeCloseTo(0.08, 8);
    }
  });
  it('ramp time → top speed', () => {
    const t = res(run(base), 'tAcc');
    expect(res(run({ ...base, solveFor: 'n', tAcc: t }), 'n') / RPM).toBeCloseTo(400, 6);
  });
  it('speed given as STEP rate or linear speed gives the same answer', () => {
    const a = run({ ...base });
    const b = run({ ...base, speedForm: 'f', f: res(a, 'f'), n: 1 });
    const c = run({ ...base, speedForm: 'v', v: res(a, 'v'), n: 1 });
    expect(res(b, 'tAcc')).toBeCloseTo(res(a, 'tAcc'), 12);
    expect(res(c, 'tAcc')).toBeCloseTo(res(a, 'tAcc'), 12);
  });
});

describe('stepper: errors', () => {
  const cases: [Partial<StepperState>, string][] = [
    [{ tD: 0.5 }, 'The detent torque (500 mN·m) is as large as the torque the drive current gives at low speed (413 mN·m).'],
    [{ speedForm: 'n', n: 1500 * RPM, tL: 0.15 }, 'At 1500 rpm the motor makes 250 mN·m, not more than the load torque with the safety factor (300 mN·m).'],
    [{ solveFor: 'tL', tAcc: 1e-4 }, 'The motor cannot even accelerate the inertia to 225 rpm in 100 µs, with no load at all.'],
    [{ solveFor: 'n', tL: 0.3 }, 'The load torque with the safety factor (600 mN·m) is more than the motor makes even at low speed (413 mN·m).'],
    [{ solveFor: 'vS', tL: 0.3 }, 'The motor needs 627 mN·m here, more than it makes at any supply voltage (413 mN·m).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
});

describe('stepper: physics, warnings, examples, fuzz', () => {
  it('torque is flat to the corner and falls after it; more voltage raises the corner; the inductance-only corner is higher', () => {
    const d = { vS: 24, iD: 1.4, kV: K_SQUARE };
    const wc = cornerSpeed(m17, d);
    expect(availableTorque(m17, d, 0.5 * wc)).toBeCloseTo(availableTorque(m17, d, 0), 12);
    expect(availableTorque(m17, d, 1.5 * wc)).toBeLessThan(availableTorque(m17, d, 1.1 * wc));
    expect(cornerSpeed(m17, { ...d, vS: 48 })).toBeGreaterThan(wc);
    expect(cornerSpeedLOnly(m17, { ...d, kV: 1 })).toBeGreaterThan(cornerSpeed(m17, { ...d, kV: 1 }));
    // R → 0 and K_e → 0 limit: the full model tends to the inductance-only one
    const ideal = { ...m17, r: 1e-9, tH: 1e-9 };
    expect(cornerSpeed(ideal, { ...d, kV: 1 }) / cornerSpeedLOnly(ideal, { ...d, kV: 1 })).toBeCloseTo(1, 6);
  });
  it('warnings: current above rated, supply below I·R, little headroom', () => {
    expect(run({ iD: 2.5 }).warnings.join(' ')).toMatch(/above the rated/);
    expect(run({ vS: 2, tL: 0.01, sf: 1, speedForm: 'n', n: 5 * RPM }).warnings.join(' ')).toMatch(/cannot reach its set current even at standstill/);
    expect(run({ vS: 6, tL: 0.01, sf: 1 }).warnings.join(' ')).toMatch(/little headroom/);
    expect(run({}).warnings).toEqual([]);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(e.state) })).ok, e.id).toBe(true);
  });
  it('fuzz: 400 random states never throw and never give NaN', () => {
    const ok = fuzz(def, 400, 11, (st, rnd) => {
      st.speedForm = ['n', 'f', 'v'][Math.floor(rnd() * 3)];
      st.tD = st.tH * 0.1 * rnd();
      st.tL = st.tH * 0.5 * rnd();
    });
    expect(ok).toBeGreaterThan(40);
  });
  it('a unit change does not change the answer', () => {
    const a = run({});
    const b = run({ tHUnit: 'oz·in', jLUnit: 'kg·m²', vUnit: 'm/s', tAccUnit: 's' });
    expect(res(b, 'tAcc')).toBe(res(a, 'tAcc'));
  });
});

describe('stepper: review 2 (2026-11-30) — speed at 10 % torque', () => {
  it('default: one 10 % rule, a sensible value (about 12 × the corner), flagged as beyond the checked range', () => {
    const r = run({});
    const n10 = res(r, 'nTop');
    const t = availableTorque(m17, { vS: 24, iD: 1.4, kV: K_SQUARE }, n10);
    expect(t / (0.59 * 1.4 / 2)).toBeCloseTo(0.1, 6);
    expect(n10 / RPM).toBeGreaterThan(5000);
    expect(n10 / RPM).toBeLessThan(15000); // was 91 101 rpm with the 1 % rule
    expect(r.results.find((x) => x.key === 'nTop')!.tone).toBe('warn');
  });
  it('detent 0 vs 1 mN·m changes it only slightly', () => {
    const a = res(run({}), 'nTop');
    const b = res(run({ tD: 1e-3 }), 'nTop');
    expect(Math.abs(b / a - 1)).toBeLessThan(0.05);
  });
  it('warning when the operating speed is beyond the checked range (2 kHz electrical = 2400 rpm for 1.8°)', () => {
    expect(run({ trans: 'direct', speedForm: 'n', n: 2300 * RPM, tL: 0.01 }).warnings.join(' ')).not.toMatch(/checked over/);
    expect(run({ trans: 'direct', speedForm: 'n', n: 2500 * RPM, tL: 0.01 }).warnings.join(' ')).toMatch(/beyond the speed range the torque model was checked over/);
  });
});
