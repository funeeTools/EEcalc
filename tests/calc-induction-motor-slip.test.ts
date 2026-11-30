import { describe, expect, it } from 'vitest';
import { def, type ImState } from '@/calculators/induction-motor-slip/def';
import { RPM, KRAUSE_3HP, curvePoints, singlePhaseFed } from '@/calculators/induction-motor-slip/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;

describe('induction motor: Chapman, Electric Machinery Fundamentals 4th ed., ch. 7 worked examples, numbering unverified (460 V 25 hp, s = 2.2 %)', () => {
  it('Ex. 7-4: I_A = 18.88 A, PF 0.833, P_out = 10.5 kW (14.1 hp), τ_ind 62.8 N·m, τ_load 56.9 N·m, η 84 %', () => {
    const r = def.compute(D());
    expect(r.ok).toBe(true);
    expect(res(r, 's')).toBeCloseTo(0.022, 9);
    expect(res(r, 'iL')).toBeCloseTo(18.88, 1);
    expect(res(r, 'pOutC') / 1000).toBeCloseTo(10.5, 1);
    expect(res(r, 'pOutC') / 745.7).toBeCloseTo(14.05, 1);
    expect(res(r, 'tL')).toBeCloseTo(56.9, 0);
    expect((r.details as any).op.tInd).toBeCloseTo(62.8, 1);
    expect(res(r, 'eta')).toBeCloseTo(0.84, 2);
  });
  it('Ex. 7-5: s_max 0.198, τ_max 229 N·m, τ_start 104 N·m (book takes X_TH ≈ X₁; exact Thevenin within 2.5 %)', () => {
    const r = def.compute(D());
    expect(Math.abs(res(r, 'sMax') / 0.198 - 1)).toBeLessThan(0.025);
    expect(Math.abs(res(r, 'tMax') / 229 - 1)).toBeLessThan(0.025);
    expect(Math.abs(res(r, 'tStart') / 104 - 1)).toBeLessThan(0.025);
  });
  it('Python reference (independent script, exact Thevenin, brute-force peak)', () => {
    const r = def.compute(D());
    expect(res(r, 'iL')).toBeCloseTo(18.891948545, 8);
    expect(res(r, 'tL')).toBeCloseTo(56.839867327, 8);
    expect(res(r, 'tMax')).toBeCloseTo(230.801713214, 7);
    expect(res(r, 'tStart')).toBeCloseTo(106.562104547, 7);
    expect(res(r, 'sMax')).toBeCloseTo(0.2014115345, 9);
    expect(res(r, 'vth')).toBeCloseTo(254.793615895, 7);
  });
  it('shared unbalanced model: a balanced Steinmetz point at PF 0.5 (Python: s = 1.8212 %, C = I_L/(ωV) = 65.786 µF) has no negative sequence', () => {
    const r = singlePhaseFed([{ m: KRAUSE_3HP, s: 0.01821234764813614 }], 220, 2 * Math.PI * 60, 6.578562116404343e-5, 0);
    expect(Math.hypot(...r.vp2) / Math.hypot(...r.vp1)).toBeLessThan(1e-6);
  });
});

describe('induction motor: solve round trips', () => {
  it('slip ↔ speed, nameplate and circuit', () => {
    for (const mode of ['plate', 'circuit'] as const) {
      const a = def.compute({ ...D(), mode, solveFor: 's', n: 1712.3 * RPM });
      const b = def.compute({ ...D(), mode, solveFor: 'n', s: res(a, 's') });
      expect(res(b, 'n') / RPM).toBeCloseTo(1712.3, 6);
    }
  });
  it('load torque → speed → shaft torque', () => {
    const a = def.compute({ ...D(), solveFor: 'op', tL: 120 });
    expect(a.ok).toBe(true);
    const b = def.compute({ ...D(), solveFor: 's', n: res(a, 'n') });
    expect(res(b, 'tL')).toBeCloseTo(120, 6);
    // negative load (generating) also has a stable point
    const g = def.compute({ ...D(), solveFor: 'op', tL: -50 });
    expect(res(g, 's')).toBeLessThan(0);
    expect(res(def.compute({ ...D(), solveFor: 's', n: res(g, 'n') }), 'tL')).toBeCloseTo(-50, 6);
  });
  it('torque is the Thevenin peak at s_max and monotonic on the stable branch', () => {
    const cp = curvePoints(D(), 460 / Math.sqrt(3), 60 * Math.PI);
    let prev = -Infinity;
    for (let s = 0.001; s < cp.sMax; s += 0.01) {
      const t = def.compute({ ...D(), solveFor: 'n', s }).details as any;
      expect(t.op.tInd).toBeGreaterThan(prev);
      prev = t.op.tInd;
    }
  });
});

describe('induction motor: errors (§5b)', () => {
  const cases: [Partial<ImState>, string][] = [
    [{ n: NaN }, 'Rotor speed is not a number.'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ p: 5 }, 'The number of poles (5) must be an even number of at least 2.'],
    [{ r2: 0 }, 'Rotor resistance must be more than 0.'],
    [{ xm: 0 }, 'Magnetising X must be more than 0.'],
    [{ n: 3700 * RPM }, 'The rotor speed (3700.0 rpm) is more than twice the synchronous speed (1800.0 rpm).'],
    [{ solveFor: 'n', s: 1.5 }, 'Slip (150.00 %) must be between −100 % and 100 %.'],
    [{ solveFor: 'op', tL: 300 }, 'The load torque (300 N·m) is more than the motor can deliver at its breakdown point (224 N·m), so it stalls.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = def.compute({ ...D(), ...p });
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
  it('generating load beyond pull-out', () => {
    const r = def.compute({ ...D(), solveFor: 'op', tL: -5000 });
    expect(r.error).toMatch(/^The load drives the machine harder \(5 kN·m\) than its generating pull-out torque \(\d+(\.\d+)? N·m\)\.$/);
  });
});

describe('induction motor: warnings and examples', () => {
  it('generator, beyond-breakdown and pole-count warnings', () => {
    expect(def.compute({ ...D(), n: 1830 * RPM }).warnings.some((w) => w.includes('generates'))).toBe(true);
    expect(def.compute({ ...D(), n: 1000 * RPM }).warnings.some((w) => w.includes('beyond the breakdown slip'))).toBe(true);
    expect(def.compute({ ...D(), mode: 'plate', f: 50, p: 2, n: 1450 * RPM }).warnings.some((w) => w.includes('most likely has 4 poles'))).toBe(true);
    expect(def.compute({ ...D(), mode: 'plate', n: 1850 * RPM }).warnings.some((w) => w.includes('generating'))).toBe(true);
  });
  it('examples compute, first equals defaults', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const ex of def.examples!) expect(def.compute({ ...D(), ...ex.state } as ImState).ok, ex.id).toBe(true);
  });
  it('nameplate: 4-pole 50 Hz at 1455 rpm → 3 % slip, 1.5 Hz rotor frequency, 49.2 N·m', () => {
    const r = def.compute({ ...D(), ...def.examples!.find((e) => e.id === 'nameplate-50hz')!.state } as ImState);
    expect(res(r, 's')).toBeCloseTo(0.03, 12);
    expect(res(r, 'fr')).toBeCloseTo(1.5, 12);
    expect(res(r, 'tRated')).toBeCloseTo(7500 / (1455 * RPM), 9);
  });
});

describe('induction motor: fuzz through runCompute', () => {
  it('320 random states never throw and never show NaN', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let i = 0; i < 320; i++) {
      const st: any = { ...D(), solveFor: (['s', 'n', 'op'] as const)[i % 3], mode: rnd() < 0.3 ? 'plate' : 'circuit', f: lu(0.1, 2000), p: 2 * Math.ceil(rnd() * 48), n: rnd() * lu(1, 1e5), s: -1 + 2 * rnd(), pOut: lu(1, 1e9), vl: lu(1, 1e5), conn: rnd() < 0.5 ? 'wye' : 'delta', r1: rnd() * lu(1e-3, 1e3), x1: rnd() * lu(1e-3, 1e3), r2: lu(1e-6, 1e3), x2: rnd() * lu(1e-3, 1e3), xm: lu(1e-6, 1e4), pRot: rnd() * lu(1, 1e6), tL: (rnd() - 0.3) * lu(1e-3, 1e7) };
      const r = runCompute(def as any, st);
      if (!r.ok) expect(r.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(/NaN|undefined|Infinity/.test(x.display + (x.note ?? '')), `${x.key}: ${x.display}`).toBe(false);
      }
      for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});

describe('induction motor: review regressions (2026-11-30)', () => {
  it('high-resistance rotor (R₂ 20 Ω): the stall explanation uses the motoring-range peak, not s_max > 1', () => {
    const r = def.compute({ ...D(), solveFor: 'op', r2: 20, tL: 50 });
    expect(r.error).toBe('The load torque (50 N·m) is more than the motor can deliver at its breakdown point (15.6 N·m), so it stalls.');
    expect(JSON.stringify(r.errorDetail)).not.toMatch(/1213/);
  });
  it('P_rot 15 kW: the shaft-torque peak (132.7 N·m at s ≈ 0.178) is found, so 132.5 N·m has a stable point', () => {
    const r = def.compute({ ...D(), solveFor: 'op', pRot: 15000, tL: 132.5 });
    expect(r.ok).toBe(true);
    expect(res(def.compute({ ...D(), solveFor: 's', pRot: 15000, n: res(r, 'n') }), 'tL')).toBeCloseTo(132.5, 6);
    expect(def.compute({ ...D(), solveFor: 'op', pRot: 15000, tL: 132.8 }).ok).toBe(false);
  });
  it('poles implied above synchronous speed (generating, 1830 rpm at 60 Hz) is 4, not 2', () => {
    expect(res(def.compute({ ...D(), n: 1830 * RPM }), 'pImplied')).toBe(4);
  });
  it('at standstill the output power is 0, not −P_rot', () => {
    expect(res(def.compute({ ...D(), n: 0 }), 'pOutC')).toBe(0);
  });
  it('stall message uses enough digits to tell close values apart, and explains the constant-power loss limit', () => {
    const r = def.compute({ ...D(), solveFor: 'op', pRot: 15000, tL: 132.8 });
    expect(r.error).toMatch(/^The load torque \(132\.8 N·m\) is more than the motor can deliver at its breakdown point \(132\.7 N·m\), so it stalls\.$/);
    const h = def.compute({ ...D(), solveFor: 'op', r2: 20, tL: 40 });
    expect(JSON.stringify(h.errorDetail)).toMatch(/constant power/);
  });
});
