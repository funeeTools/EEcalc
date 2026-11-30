import { describe, expect, it } from 'vitest';
import { applyDriver, bridgeIn } from '@/calculators/h-bridge-selection/bridge-fields';
import { def, type HbState } from '@/calculators/h-bridge-selection/def';
import { DRIVERS, bridge, stallCurrent } from '@/calculators/h-bridge-selection/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec, NumberField, SelectField } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<HbState>) => def.compute({ ...def.defaults(), ...p });
const withDrv = (k: string, p: Partial<HbState> = {}) => { const s = { ...def.defaults(), drv: k, ...p }; applyDriver(s, k); return { ...s, ...p }; };

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(String(v)).not.toMatch(/NaN|undefined|Infinity/);
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
}

describe('h-bridge selection — equations', () => {
  it('TI DRV8874 data sheet SLVSF66A §8.2.1.2.2: P_SW = 0.036 W, P_VM = 0.096 W at 24 V, 0.5 A, 20 kHz, 150 ns edges', () => {
    const s = withDrv('drv8874', { vs: 24, iCont: 0.5, iq: 4e-3, tdt: 0, rHs: 0.125, rLs: 0.125, alphaPct: 0, thJA: 35, ta: 85, rM: 10, duty: 50 });
    const r = run(s);
    expect(res(r, 'pSw')).toBeCloseTo(0.036, 12);
    expect(res(r, 'pQ')).toBeCloseTo(0.096, 12);
    expect(res(r, 'pCond')).toBeCloseTo(0.0625, 12); // (0.5 A)² × (100 mΩ × 1.25) × 2
    expect(res(r, 'tj')).toBeCloseTo(85 + 35 * 0.1945, 9); // 91.8 °C, published "92 °C"
  });
  it('stall current V/(R_M + R_HS+LS), bipolar V₀ subtracted', () => {
    expect(stallCurrent(14.4, 4, 'mos', 0.2, 0)).toBeCloseTo(14.4 / 4.2, 12);
    expect(stallCurrent(14.4, 4, 'bjt', 1.15, 1.4)).toBeCloseTo(13 / 5.15, 12);
  });
  it('Python reference values (independent re-implementation)', () => {
    const r = run({});
    expect(res(r, 'tj')).toBeCloseTo(50.69300683728236, 8);
    expect(res(r, 'pTot')).toBeCloseTo(0.2970279677022935, 10);
    expect(res(r, 'iPkReq')).toBeCloseTo(14.4 / 4.2, 10);
  });
  it('L298 conduction is V₀·I + r·I² (bipolar), so it runs much hotter than a MOSFET bridge', () => {
    const s = withDrv('l298', { iCont: 1, duty: 100, iq: 0, tr: 0, tf: 0 });
    const r = run(s);
    expect(res(r, 'pCond')).toBeCloseTo(1.4 * 1 + 1.15 * 1, 9);
    expect(res(r, 'tj')).toBeGreaterThan(res(run({}), 'tj'));
  });
  it('sanity: T_J rises with current, frequency and ambient', () => {
    expect(res(run({ iCont: 2 }), 'tj')).toBeGreaterThan(res(run({ iCont: 1 }), 'tj'));
    expect(res(run({ f: 80e3 }), 'tj')).toBeGreaterThan(res(run({ f: 20e3 }), 'tj'));
    expect(res(run({ ta: 60 }), 'tj')).toBeGreaterThan(res(run({ ta: 40 }), 'tj') + 20); // R_on rises too
  });
  it('zero current leaves only quiescent and no conduction', () => {
    const r = run({ iCont: 0 });
    expect(res(r, 'pCond')).toBe(0);
    expect(res(r, 'tj')).toBeCloseTo(40 + 36 * 12 * 3e-3, 9);
  });
});

describe('h-bridge selection — pass/fail and warnings', () => {
  it('default: DRV8874 passes, DRV8833 fails on voltage', () => {
    const r = run({});
    expect(r.status?.text).toBe('PASSES');
    const t = r.tables.find((x) => x.id === 'drivers')!;
    expect(t.rowTones![Object.keys(DRIVERS).indexOf('drv8874')]).toBe('pass');
    expect(t.rowTones![Object.keys(DRIVERS).indexOf('drv8833')]).toBe('fail');
  });
  it('stall above OCP without a current limit warns', () => {
    const r = run({ rM: 1 });
    expect(r.warnings.some((w) => w.startsWith('Start-up current') && w.includes('overcurrent protection'))).toBe(true);
  });
  it('bus above the driver maximum warns', () => expect(run({ vs: 36 }).warnings.some((w) => w.includes('operating maximum'))).toBe(true));
  it('PWM above the driver limit warns', () => expect(run({ f: 150e3 }).warnings.some((w) => w.startsWith('PWM'))).toBe(true));
  it('hot junction warns', () => expect(run(withDrv('l298')).warnings.some((w) => w.startsWith('Junction'))).toBe(true));
  it('discrete: low V_DS rating and 100 % duty bootstrap warn', () => {
    const ex = def.examples!.find((e) => e.id === 'discrete-24v')!.state as HbState;
    const r = run({ ...ex, vdsMax: 25, duty: 100 });
    expect(r.warnings.some((w) => w.includes('V_DS rating'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('bootstrap'))).toBe(true);
  });
  it('dead time eating the motor voltage warns', () => expect(run({ duty: 5, f: 200e3, tdt: 450e-9, drv: 'custom' }).warnings.some((w) => w.includes('dead time'))).toBe(true));
});

describe('h-bridge selection — solve, examples, errors', () => {
  for (const ex of def.examples!) {
    it(`example ${ex.id} computes${ex.state.solveFor === 'iCont' ? ' and round-trips' : ''}`, () => {
      const r = run(structuredClone(ex.state));
      expect(r.ok, r.error).toBe(true);
      clean(r);
      if (ex.state.solveFor === 'iCont') {
        const i = res(r, 'iCont');
        const back = run({ ...structuredClone(ex.state), solveFor: 'tj', iCont: i });
        expect(res(back, 'tj')).toBeCloseTo((ex.state as HbState).tjMax, 6);
      }
    });
  }
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  it('iCont solve round trip on 30 random states', () => {
    for (let n = 0; n < 30; n++) {
      const s = { ...def.defaults(), solveFor: 'iCont' as const, rM: 0.5 + 3 * Math.random(), ta: 20 + 60 * Math.random(), f: 5e3 + 5e4 * Math.random() };
      const r = run(s);
      expect(r.ok, r.error).toBe(true);
      const i = res(r, 'iCont');
      const t = res(run({ ...s, solveFor: 'tj', iCont: i }), 'tj');
      if (r.notes.some((x) => x.includes('limited by the motor'))) expect(t).toBeLessThanOrEqual(s.tjMax);
      else expect(t / s.tjMax).toBeCloseTo(1, 6);
    }
  });
  const err = (p: Partial<HbState>) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('error messages', () => {
    expect(err({ ta: 50, tjMax: 40 })).toBe('The T_J limit (40 °C) must be above the ambient (50 °C).');
    expect(err({ iCont: 5 })).toBe('The continuous current (5 A) is more than the motor draws at stall (2.86 A).');
    expect(err({ ...withDrv('l298'), solveFor: 'iCont', ta: 129 })).toBe('With no motor current the bridge already reaches 139.5 °C, above its T_J limit (130 °C).');
    expect(err({ ...withDrv('l298'), vs: 1 })).toBe('The supply voltage (1 V) is below the bridge’s own drop (1.4 V): no current can flow.');
    const ra = run({ drv: 'custom', rHs: 5, rLs: 5, alphaPct: 3, thJA: 1000, iCont: 0.5, rM: 1 });
    expect(ra.ok && ra.warnings.some((w) => w.startsWith('Thermal runaway')) && ra.status?.text).toBe('FAILS');
    expect(err({ rM: 0 })).toBe('Motor resistance must be more than 0.');
    expect(err({ duty: 120 })).toBe('Duty cycle (120 %) must be from 0 to 100 %.');
    expect(err({ build: 'discrete', qgth: 1e-8, qgs: 5e-9 })).toBe('Gate-source charge must be more than the charge to V_th.');
  });
  it('model: an integrated bridge sums all four switches into one die temperature', () => {
    const s = def.defaults();
    const o = bridge(bridgeIn(s, { vs: 12, i: 1, dI: 0, d: 0.8, f: 20e3, decay: 'slow', ta: 40 }));
    expect(new Set(o.sw.map((w) => w.tj)).size).toBe(1);
  });
});

describe('h-bridge selection — review 2026-11-30 regressions', () => {
  it('DRV8833: 50 kHz is its internal chopping frequency, so 60 kHz input PWM is not a fail', () => {
    const r = run(withDrv('drv8833', { vs: 6, rM: 4, iCont: 0.5, f: 60e3 }));
    expect(r.warnings.some((w) => w.startsWith('PWM'))).toBe(false);
    expect(DRIVERS.drv8833.fMax).toBeNull();
  });
  it('L298 quiescent current is half the whole-chip 50 mA per bridge', () => {
    expect(DRIVERS.l298.iq).toBe(25e-3);
    expect(res(run(withDrv('l298', { vs: 24, rM: 20 })), 'pQ')).toBeCloseTo(24 * 25e-3, 12);
  });
  it('DRV8871 tempco taken at T_J 80 °C (0.565 → 0.72 Ω), not the 58 °C ambient', () => expect(DRIVERS.drv8871.alphaPct).toBeCloseTo(((0.72 / 0.565 - 1) / 55) * 100, 2));
  it('separate HS and LS resistances: DRV8871 table shows 307/258 mΩ shares; VNH5019 slow decay at D 50 % is 15 mΩ·I²', () => {
    const t = run(withDrv('drv8871', { iCont: 1, duty: 100, iq: 0 })).tables.find((x) => x.id === 'switches')!.rows as Record<string, number>[];
    // HS-A / LS-B at D 100 %: one die, one temperature, so the ratio is the data-sheet ratio
    expect((t[0].cond as number) / (t[3].cond as number)).toBeCloseTo(0.307 / 0.258, 9);
    const v = withDrv('vnh5019', { vs: 12, rM: 1, iCont: 10, duty: 50, thJA: 1e-3, alphaPct: 0, tr: 0, tf: 0, tdt: 0, iq: 0 });
    expect(res(run(v), 'pCond')).toBeCloseTo(100 * 0.015, 9);
  });
  it('two-bridge packages say the second bridge is not counted', () => {
    expect(run(withDrv('drv8833', { vs: 6, rM: 4, iCont: 0.5 })).notes.some((n) => n.includes('two-bridge package'))).toBe(true);
    expect(run(withDrv('l298')).notes.some((n) => n.includes('two-bridge package'))).toBe(true);
  });
  it('changing Construction keeps the solve-for target', () => {
    const s: any = { ...def.defaults(), solveFor: 'iCont' };
    (def.fields.flatMap((x: any) => x.fields ?? []).find((x: any) => x.key === 'build') as any).apply('discrete', s, s);
    expect(s.solveFor).toBe('iCont');
  });
  it('0 % duty: no dead-time warning with a divide-by-zero percentage', () => {
    const r = run({ duty: 0 });
    expect(r.warnings.some((w) => w.includes('dead time costs'))).toBe(false);
  });
  it('runaway at zero current is worded, not "reaches runaway"', () => {
    const r = run({ drv: 'custom', solveFor: 'iCont', iq: 1, vs: 1000, rM: 1000, thJA: 1000, alphaPct: 3 });
    expect(r.error ?? '').not.toMatch(/reaches runaway/);
  });
});

function numberFields(fs: FieldSpec[]): (NumberField | SelectField)[] {
  const out: (NumberField | SelectField)[] = [];
  for (const f of fs) if (f.kind === 'section') out.push(...numberFields(f.fields)); else if (f.kind === 'number' || f.kind === 'select') out.push(f as any);
  return out;
}

describe('h-bridge selection — fuzz (runCompute)', () => {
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
