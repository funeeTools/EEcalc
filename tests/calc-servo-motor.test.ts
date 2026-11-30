import { describe, expect, it } from 'vitest';
import { def, type ServoState } from '@/calculators/servo-motor/def';
import { trapezoid } from '@/calculators/servo-motor/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<ServoState>) => def.compute({ ...def.defaults(), ...p });
const ind = (p: Partial<ServoState>) => run({ mode: 'industrial', solveFor: 'tRms', ...p });

describe('servo: spec sheet and unit definitions', () => {
  it('Hitec HS-422 spec sheet v2.2: 900–2100 µs is ±60°, centre 1500 µs; 5 µs dead band = 0.5°', () => {
    expect(res(run({ pw: 1500e-6 }), 'angle')).toBeCloseTo(0, 12);
    expect(res(run({ pw: 2100e-6 }), 'angle')).toBeCloseTo(60, 12);
    expect(res(run({ pw: 900e-6 }), 'angle')).toBeCloseTo(-60, 12);
    expect(res(run({}), 'dbAngle')).toBeCloseTo(0.5, 12);
  });
  it('HS-422: 3.1 kgf·cm = 0.304 N·m (1 kgf = 9.806 65 N, NIST SP 811); 0.21 s/60° = 285.7°/s', () => {
    expect(res(run({}), 'tStallNm')).toBeCloseTo(0.304006, 6);
    expect((res(run({}), 'omega') * 180) / Math.PI).toBeCloseTo(285.714, 3);
  });
  it('NIST SP 811 App. B: ounce-force inch = 7.061 552 E−03 N·m', () => {
    const r = run({ tStall: 1, tStallUnit: 'oz·in' });
    expect(r.results.find((x) => x.key === 'tStallNm')!.note).toMatch(/141\.6 oz·in/);
    expect(0.028349523125 * 9.80665 * 0.0254).toBeCloseTo(7.061552e-3, 9);
  });
});

describe('servo: Python cross-check (independent script)', () => {
  it('RC defaults: 1800 µs → 30°, 200 g on 25 mm = 49.0333 mN·m', () => {
    const r = run({});
    expect(res(r, 'angle')).toBeCloseTo(30, 12);
    expect(res(r, 'tLoad')).toBeCloseTo(0.2 * 9.80665 * 0.025, 15);
  });
  it('industrial default: T_rms 0.171926537 N·m, T_acc 0.371433605 N·m, 188.4956 rad/s', () => {
    const r = ind({});
    expect(res(r, 'tRms')).toBeCloseTo(0.17192653670483413, 12);
    expect(res(r, 'tPeak')).toBeCloseTo(0.3714336052701581, 12);
    expect(res(r, 'nPk')).toBeCloseTo(188.49555921538757, 9);
  });
  it('shortest move for 0.637 N·m RMS: 0.10983 s (Python scan, 1e-3)', () => {
    const r = ind({ solveFor: 'tm', tRms: 0.637 });
    expect(Math.abs(res(r, 'tm') / 0.10982640683123376 - 1)).toBeLessThan(1e-3);
  });
});

describe('servo: solve round trips', () => {
  it('angle → pulse → angle', () => {
    const p = res(run({ solveFor: 'pw', angle: -37.5 }), 'pw');
    expect(res(run({ pw: p }), 'angle')).toBeCloseTo(-37.5, 10);
  });
  it('move time → RMS torque', () => {
    const t = res(ind({ solveFor: 'tm', tRms: 0.5 }), 'tm');
    expect(res(ind({ tm: t }), 'tRms')).toBeCloseTo(0.5, 9);
  });
  it('RMS torque has a minimum when friction and dwell are present; the shortest root is returned', () => {
    const p = { theta: 2 * Math.PI, fa: 1 / 3, dwell: 1, j: 1e-4, tF: 0.2 };
    const g = (tm: number) => trapezoid({ ...p, tm }).tRms;
    expect(g(0.5)).toBeLessThan(g(100)); // dips below the friction-dominated long-move value
    const r = ind({ solveFor: 'tm', theta: 2 * Math.PI, dwell: 1, jM: 0.2e-4, jL: 0.8e-4, tF: 0.2, tRms: 0.19 });
    expect(r.ok).toBe(true);
    expect(res(r, 'tm')).toBeLessThan(5);
  });
});

describe('servo: errors', () => {
  const cases: [Partial<ServoState>, string][] = [
    [{ pwMax: 800e-6 }, 'The pulse at the other end (800 µs) must be longer than the pulse at one end (900 µs).'],
    [{ pwMax: 30e-3 }, 'The pulse range (up to 30 ms) does not fit in the frame period (20 ms).'],
    [{ solveFor: 'pw', angle: 3000 }, 'The angle (3000°) needs a pulse of 31.5 ms, longer than the frame period (20 ms).'],
    [{ solveFor: 'pw', angle: -200 }, 'The angle (−200°) is so far past the end that the pulse would be −500 µs.'],
    [{ mode: 'industrial', solveFor: 'tm', tRms: 0.05 }, 'No move time gets the RMS torque down to 50 mN·m: the lowest it reaches is 89.19 mN·m.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('servo: physics, warnings, examples, fuzz', () => {
  it('1/3 trapezoid minimises the RMS torque of a pure-inertia move', () => {
    const g = (fa: number) => trapezoid({ theta: 10, tm: 0.2, fa, dwell: 0, j: 1e-4, tF: 0 }).tRms;
    expect(g(1 / 3)).toBeLessThan(g(0.3));
    expect(g(1 / 3)).toBeLessThan(g(0.36));
    expect(g(0.5)).toBeGreaterThan(g(1 / 3));
  });
  it('warnings: beyond travel, stall, RMS / peak / speed / inertia ratio over the ratings', () => {
    expect(run({ pw: 2300e-6 }).warnings.join(' ')).toMatch(/beyond the stated travel/);
    expect(run({ mass: 2 }).status?.text).toBe('STALLS');
    const w = ind({ tm: 0.05, jL: 5e-4 });
    expect(w.status?.text).toBe('MOTOR TOO SMALL');
    for (const re of [/RMS torque/, /Peak torque/, /Peak speed/, /Inertia ratio/]) expect(w.warnings.join(' ')).toMatch(re);
    expect(run({}).warnings).toEqual([]);
    expect(ind({}).status?.text).toBe('MOTOR OK');
  });
  it('every example computes; the first equals the defaults; a mode switch goes to that mode’s analysis', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(e.state) })).ok, e.id).toBe(true);
    const st: any = { ...def.defaults(), solveFor: 'pw', mode: 'industrial' };
    def.sync!(st);
    expect(st.solveFor).toBe('tRms');
  });
  it('fuzz: 400 random states never throw and never give NaN', () => {
    const ok = fuzz(def, 400, 5, (st) => {
      def.sync!(st);
    });
    expect(ok).toBeGreaterThan(100);
  });
});

describe('servo: review 2026-11-30 regressions', () => {
  it('a load exactly at the stall torque is reported "at or above"', () => {
    const r = run({ mass: 3.1 / 100 / 0.025, arm: 0.025 }); // 3.1 kgf·cm on 25 mm = 1.24 kg
    expect(r.status?.text).toBe('STALLS');
    expect(r.warnings.join(' ')).toMatch(/is at or above the stall torque/);
  });
});
