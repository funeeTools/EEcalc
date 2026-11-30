import { describe, expect, it } from 'vitest';
import { applyDriver } from '@/calculators/h-bridge-selection/bridge-fields';
import { def, type MdpState } from '@/calculators/motor-driver-power/def';
import { operatingPoint, rippleRL } from '@/calculators/motor-driver-power/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec, NumberField, SelectField } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<MdpState>) => def.compute({ ...def.defaults(), ...p });
const exState = (id: string) => structuredClone(def.examples!.find((e) => e.id === id)!.state) as MdpState;

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(String(v)).not.toMatch(/NaN|undefined|Infinity/);
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
}

describe('motor driver power — published examples', () => {
  it('TI SLVA504A §2.1.2 H-bridge, low-side recirculation: 0.1 + 0 + 0.054 + 0.32 = 0.474 W, plus P_IVM 0.135 W', () => {
    const r = run(exState('slva504a'));
    const t = r.tables.find((x) => x.id === 'switches')!.rows as Record<string, number | string>[];
    const by = (n: string) => t.find((x) => x.name === n)!.total as number;
    expect(by('LS-B')).toBeCloseTo(0.1, 12); // "LS2"
    expect(by('HS-B')).toBe(0); // "HS2"
    expect(by('LS-A')).toBeCloseTo(0.054, 12); // "LS1"
    expect(by('HS-A')).toBeCloseTo(0.32, 12); // "HS1"
    expect(res(r, 'pTot')).toBeCloseTo(0.474 + 0.135, 12);
  });
  it('TI DRV8874 data sheet SLVSF66A eq. 8–22: P_TOT 0.194 W, T_J 92 °C (R_DS(on) ×1.25 at 85 °C)', () => {
    const r = run({ ...exState('drv8874-ds'), alphaPct: 0, rHs: 0.125, rLs: 0.125, tdt: 0 });
    expect(res(r, 'pTot')).toBeCloseTo(0.1945, 12);
    expect(Math.round(res(r, 'tj'))).toBe(92);
    // with the page’s own tempco and dead time the example lands within 0.5 °C
    expect(Math.abs(res(run(exState('drv8874-ds')), 'tj') - 92)).toBeLessThan(0.5);
  });
});

describe('motor driver power — equations', () => {
  it('duty and ripple: slow D = V_mot/V_M, fast D = (1 + V_mot/V_M)/2, ΔI = (V_M − V_mot)·D/(L·f)', () => {
    const s = operatingPoint({ vs: 24, i: 1, vMot: 12, l: 1e-3, r: 0, f: 20e3, decay: 'slow' });
    expect(s.d).toBe(0.5);
    expect(s.dI).toBeCloseTo((24 * 0.5 * 0.5) / (1e-3 * 20e3), 12); // Mohan: V·D(1−D)/(L·f)
    const f = operatingPoint({ vs: 24, i: 1, vMot: 12, l: 1e-3, r: 0, f: 20e3, decay: 'fast' });
    expect(f.d).toBe(0.75);
    expect(f.dI).toBeCloseTo((2 * 24 * 0.75 * 0.25) / (1e-3 * 20e3), 12); // 2·V·D(1−D)/(L·f)
  });
  it('Python reference values (independent re-implementation)', () => {
    const r = run({});
    expect(res(r, 'dI')).toBeCloseTo(0.299937515621048, 12);
    expect(res(r, 'tj')).toBeCloseTo(65.68605141597969, 8);
    expect(res(r, 'pTot')).toBeCloseTo(0.7135014282216643, 10);
    expect(res(run({ decay: 'fast' }), 'tj')).toBeCloseTo(70.15129353518338, 8);
  });
  it('fast decay costs more than slow decay at the same operating point', () => {
    const r = run({});
    expect(res(r, 'pOther')).toBeGreaterThan(res(r, 'pTot'));
  });
  it('limits: no ripple without inductance; zero current leaves the quiescent power', () => {
    expect(res(run({ l: 0 }), 'dI')).toBe(0);
    expect(res(run({ iM: 0, l: 0 }), 'pTot')).toBeCloseTo(24 * 3e-3, 12);
  });
});

describe('motor driver power — solve, examples, errors', () => {
  for (const ex of def.examples!) {
    it(`example ${ex.id} computes and round-trips`, () => {
      const st = structuredClone(ex.state) as MdpState;
      const r = run(st);
      expect(r.ok, r.error).toBe(true);
      clean(r);
      if (st.solveFor === 'iM') expect(res(run({ ...st, solveFor: 'tj', iM: res(r, 'iM') }), 'tj') / st.tjMax).toBeCloseTo(1, 6);
      if (st.solveFor === 'thJA') expect(res(run({ ...st, solveFor: 'tj', thJA: res(r, 'thJA') }), 'tj') / st.tjMax).toBeCloseTo(1, 6);
    });
  }
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  it('analysis reports the same max current the iM solve finds', () => {
    const r = run({});
    expect(res(run({ solveFor: 'iM' }), 'iM')).toBeCloseTo(res(r, 'iMax'), 9);
  });
  it('warnings: hot junction, peak over the driver rating, PWM above the limit', () => {
    expect(run({ iM: 4 }).warnings.some((w) => w.startsWith('Junction'))).toBe(true);
    expect(run({ iM: 6.2, thJA: 5 }).warnings.some((w) => w.startsWith('Peak current'))).toBe(true);
    expect(run({ f: 150e3 }).warnings.some((w) => w.startsWith('PWM'))).toBe(true);
    const s = { ...def.defaults(), drv: 'drv8871' };
    applyDriver(s, 'drv8871');
    expect(run(s).notes.some((n) => n.includes('no output rise/fall time'))).toBe(true);
  });
  const err = (p: Partial<MdpState>) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('error messages', () => {
    expect(err({ vMot: 30 })).toBe('The motor voltage (30 V) cannot be more than the supply voltage (24 V).');
    expect(err({ ta: 160 })).toBe('The T_J limit (150 °C) must be above the ambient (160 °C).');
    expect(err({ solveFor: 'iM', ta: 149.95 })).toBe('With no motor current the driver already reaches 152.8 °C, above its T_J limit (150 °C).');
    expect(err({ solveFor: 'thJA', iM: 200 })).toBe('Even 0.1 °C/W cannot keep the junction at its limit (150 °C) at this current.');
    expect(run({ solveFor: 'thJA', iM: 0.01, ta: 25 }).notes.some((n) => n.includes('any board will do'))).toBe(true);
    const ra = run({ drv: 'custom', rHs: 5, rLs: 5, alphaPct: 3, thJA: 1000, iM: 0.5 });
    expect(ra.ok && ra.warnings.some((w) => w.startsWith('Thermal runaway')) && ra.status?.text).toBe('THERMAL RUNAWAY');
    expect(err({ vMot: -1 })).toBe('Motor voltage cannot be negative.');
  });
});
describe('motor driver power — review 2026-11-30 regressions', () => {
  it('ripple is the exact R–L value: bounded by V/R, small-ripple limit for L/R ≫ T', () => {
    const r = run({ l: 1e-6, rM: 2, iM: 0.2 }); // L·f far too small for the small-ripple formula (300 A p-p)
    expect(r.ok).toBe(true);
    expect(res(r, 'dI')).toBeLessThanOrEqual(24 / 2);
    expect(r.warnings.some((w) => w.includes('time constant'))).toBe(true);
    expect(rippleRL(24, 0.5, 1, 1e-9, 20e3)).toBeCloseTo((24 * 0.25) / 20e3, 9);
  });
  it('I_rms uses the exact exponential ripple shape (Python brute-force time stepping, scratchpad M5/rms_ref.py): x = R/(L·f) = 1, 3, 10, 100', () => {
    const ref: [number, number][] = [[1, 2.9817126285619366], [3, 7.762850399737481], [10, 24.042754698586783], [100, 36.81000001501024]];
    for (const [x, ms] of ref) {
      const v = res(run({ l: 2 / (x * 20e3), rM: 2, iM: 1.5, vMot: 12 }), 'irms');
      expect((v * v) / ms).toBeCloseTo(1, 6); // triangle would give 2.25 + ΔI²/12: 2.8× too little loss at x = 100
    }
  });
  it('winding resistance 0 is refused (the ripple would be unbounded)', () => expect(run({ rM: 0 }).error).toBe('Winding resistance must be more than 0.'));
  it('SLVA504A example says its LDO load is not modelled', () => expect(def.examples!.find((e) => e.id === 'slva504a')!.label).toMatch(/LDO/));
  it('runaway at zero current is worded, not "reaches runaway"', () => {
    const r = run({ solveFor: 'iM', drv: 'custom', iq: 1, vs: 1000, vMot: 500, thJA: 1000, alphaPct: 3, l: 1, rM: 1000, f: 1 });
    expect(r.error ?? '').not.toMatch(/reaches runaway/);
  });
  it('PWM above 50 kHz on the DRV8833 is not flagged (its 50 kHz is internal chopping)', () => {
    const s = { ...def.defaults(), drv: 'drv8833' };
    applyDriver(s, 'drv8833');
    expect(run({ ...s, vs: 10, vMot: 5, f: 80e3 }).warnings.some((w) => w.startsWith('PWM'))).toBe(false);
  });
  it('R_HS + R_LS at T_J uses the separate data-sheet values', () => {
    const s = { ...def.defaults(), drv: 'vnh5019', thJA: 1e-3, alphaPct: 0 };
    applyDriver(s, 'vnh5019');
    expect(res(run({ ...s, vs: 12, vMot: 6, thJA: 1e-3, alphaPct: 0 }), 'rHot')).toBeCloseTo(0.018, 12);
  });
});

function numberFields(fs: FieldSpec[]): (NumberField | SelectField)[] {
  const out: (NumberField | SelectField)[] = [];
  for (const f of fs) if (f.kind === 'section') out.push(...numberFields(f.fields)); else if (f.kind === 'number' || f.kind === 'select') out.push(f as any);
  return out;
}

describe('motor driver power — fuzz (runCompute)', () => {
  it('320 random states never throw and never show NaN', () => {
    const fs = numberFields(def.fields);
    const opts = def.solve!.options.map((o) => o.key);
    for (let n = 0; n < 320; n++) {
      const s: any = structuredClone(def.defaults());
      for (const f of fs) {
        if (Math.random() < 0.6) continue;
        if (f.kind === 'select') { const oo = f.options[Math.floor(Math.random() * f.options.length)]; const o = typeof oo === "string" ? oo : oo.value; s[f.key] = o; f.apply?.(o, s, s); }
        else { const lo = f.min ?? 0; const hi = f.max ?? 1e3; s[f.key] = lo > 0 && hi / lo > 100 ? lo * Math.pow(hi / lo, Math.random()) : lo + (hi - lo) * Math.random(); }
      }
      s.solveFor = opts[n % opts.length];
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (r.ok) clean(r);
      else { expect(typeof r.error).toBe('string'); expect(r.errorDetail?.length).toBeGreaterThan(0); }
    }
  });
});
