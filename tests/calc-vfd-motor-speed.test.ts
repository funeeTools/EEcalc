import { describe, expect, it } from 'vitest';
import { def, type VfdState } from '@/calculators/vfd-motor-speed/def';
import { RPM } from '@/calculators/induction-motor-slip/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const ex = (id: string) => ({ ...D(), ...def.examples!.find((e) => e.id === id)!.state }) as VfdState;

describe('VFD: constant slip speed under V/f (Hughes & Drury ch. 7; no published numeric example found, Python cross-check instead)', () => {
  it('default: 1455 rpm nameplate (45 rpm slip) runs at 1155 rpm at 40 Hz with rated torque, not 1164 rpm', () => {
    const r = def.compute(D());
    expect(res(r, 'n') / RPM).toBeCloseTo(1155, 9);
    expect(res(r, 'v')).toBeCloseTo(12 + 388 * 0.8, 9); // 3 % boost on 400 V
    expect(res(r, 'tAvail')).toBeCloseTo(7500 / (1455 * RPM), 9);
  });
  it('Python reference (independent script): fan at 35 Hz, field weakening at 90 Hz, frequency for 300 rpm through 4:1', () => {
    const a = def.compute(ex('fan'));
    expect(res(a, 'n')).toBeCloseTo(107.83155862786218, 9);
    expect(res(a, 'tLoad')).toBeCloseTo(22.188130129849064, 9);
    const b = def.compute(ex('field-weakening'));
    expect(res(b, 'n')).toBeCloseTo(278.6199984652447, 9);
    expect(res(b, 'tAvail')).toBeCloseTo(26.896729886755782, 9);
    expect(res(b, 'tLoad')).toBeCloseTo(20.172547415066838, 9);
    const c = def.compute(ex('target-speed'));
    expect(res(c, 'f')).toBeCloseTo(41.2, 9);
    expect(res(c, 'v')).toBeCloseTo(331.712, 9);
  });
  it('field weakening: slip speed grows as (f/f_N)² at the same torque; available power constant above base', () => {
    const s50 = def.compute({ ...D(), f: 50 });
    const s100 = def.compute({ ...D(), f: 100, tl: 0.5, kb: 0 });
    const s50h = def.compute({ ...D(), f: 50, tl: 0.5 });
    expect(res(s100, 'dn') / res(s50h, 'dn')).toBeCloseTo(4, 9);
    expect(res(s100, 'pAvail') / res(def.compute({ ...D(), f: 75, kb: 0, tl: 0.5 }), 'pAvail')).toBeCloseTo(res(s100, 'n') / res(def.compute({ ...D(), f: 75, kb: 0, tl: 0.5 }), 'n') * (75 / 100), 9);
    expect(res(s50, 'v')).toBeCloseTo(400, 12);
  });
});

describe('VFD: round trip', () => {
  it('frequency for a target speed reproduces the speed (both load types, below and above base)', () => {
    for (const [load, nOut, tl] of [['ct', 300, 1], ['fan', 250, 1], ['ct', 600, 0.5]] as const) {
      const st = { ...D(), load, tl, ratio: 4, nOut: nOut * RPM, solveFor: 'f' as const };
      const a = def.compute(st);
      expect(a.ok).toBe(true);
      const b = def.compute({ ...st, solveFor: 'nOut', f: res(a, 'f') });
      expect(res(b, 'nOut') / RPM).toBeCloseTo(nOut, 6);
    }
  });
});

describe('VFD: errors (§5b)', () => {
  const cases: [Partial<VfdState>, string][] = [
    [{ f: NaN }, 'Output frequency is not a number.'],
    [{ p: 3 }, 'The number of poles (3) must be an even number of at least 2.'],
    [{ nN: 1550 * RPM }, 'The rated speed (1550.0 rpm) must be below the synchronous speed (1500.0 rpm).'],
    [{ fMax: 0 }, 'Maximum frequency must be more than 0.'],
    [{ kb: 0.8 }, 'The breakdown torque ratio (0.8) must be more than 1.'],
    [{ solveFor: 'f', nOut: 0 }, 'Output speed must be more than 0 when solving for the frequency.'],
    [{ solveFor: 'f', nOut: 5000 * RPM }, 'The target output speed (5000.0 rpm) is more than the drive can reach (2820.0 rpm at 100 Hz).'],
    [{ f: 100, tl: 1.5 }, 'The load torque (73.8 N·m) is more than the motor’s pull-out torque at 100 Hz (30.8 N·m).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = def.compute({ ...D(), ...p });
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
  it('below the slip frequency the motor cannot turn the load', () => {
    const r = def.compute({ ...D(), f: 0.5 });
    expect(r.error).toMatch(/^At 500 mHz the field turns at only 15\.00 rpm, less than the slip speed the load needs \(45\.00 rpm\), so the motor cannot turn it\.$/);
  });
});

describe('VFD: warnings and examples', () => {
  it('overload, low-speed cooling and over-speed warnings', () => {
    const o = def.compute(ex('overload-low-speed'));
    expect(o.warnings.some((w) => w.includes('continuous torque'))).toBe(true);
    expect(o.warnings.some((w) => w.includes('cooling'))).toBe(true);
    expect(def.compute({ ...D(), f: 110, fMax: 120, tl: 0.2 }).warnings.some((w) => w.includes('mechanical speed'))).toBe(true);
  });
  it('examples compute, first equals defaults', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const e of def.examples!) expect(def.compute(ex(e.id)).ok, e.id).toBe(true);
  });
});

describe('VFD: fuzz through runCompute', () => {
  it('320 random states never throw and never show NaN', () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let i = 0; i < 320; i++) {
      const p = 2 * Math.ceil(rnd() * 6);
      const fN = lu(1, 1000);
      const st: any = { ...D(), solveFor: i % 2 ? 'f' : 'nOut', vN: lu(1, 1e5), fN, p, nN: ((120 * fN) / p) * (rnd() < 0.9 ? 1 - lu(1e-3, 0.5) : 1.1) * RPM, pN: lu(1e-3, 1e9), kb: rnd() < 0.2 ? 0 : 10 * rnd(), boost: 0.5 * rnd(), fMax: lu(1, 1000), f: lu(0.01, 1000), load: rnd() < 0.5 ? 'ct' : 'fan', tl: 5 * rnd(), ratio: lu(1e-3, 1e4), nOut: lu(1e-3, 1e6) };
      const r = runCompute(def as any, st);
      if (!r.ok) expect(r.errorDetail?.length).toBeGreaterThan(0);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(/NaN|undefined|Infinity/.test(x.display + (x.note ?? '')), `${x.key}: ${x.display}`).toBe(false);
      }
      for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});

describe('VFD: review regressions (2026-11-30)', () => {
  it('pull-out below base frequency: explanation says the limit does not change with f', () => {
    const r = def.compute({ ...D(), tl: 3, f: 40 });
    expect(r.error).toBe('The load torque (148 N·m) is more than the motor’s pull-out torque at 40 Hz (123 N·m).');
    const txt = JSON.stringify(r.errorDetail);
    expect(txt).toMatch(/Up to base frequency/);
    expect(txt).not.toMatch(/f_N\/f/);
  });
  it('frequency solve brackets the rising branch when the speed peaks in field weakening (ratio 0, T_L 2 p.u., f_max 1 kHz)', () => {
    const r = def.compute({ ...D(), solveFor: 'f', kb: 0, tl: 2, fMax: 1000, nOut: 3000 * RPM });
    expect(r.ok).toBe(true);
    expect(res(r, 'f')).toBeCloseTo(116.20406, 4);
    expect(res(def.compute({ ...D(), solveFor: 'f', kb: 0, tl: 2, fMax: 200, nOut: 3000 * RPM }), 'f')).toBeCloseTo(res(r, 'f'), 9);
  });
  it('slip far beyond rated warns that the linear model is out of range', () => {
    expect(def.compute({ ...D(), kb: 0, f: 1000, fMax: 1000 }).warnings.some((w) => w.includes('linear slip model'))).toBe(true);
    expect(def.compute(D()).warnings.some((w) => w.includes('linear slip model'))).toBe(false);
  });
});
