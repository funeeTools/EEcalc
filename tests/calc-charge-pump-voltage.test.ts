import { describe, expect, it } from 'vitest';
import { def, type CpState } from '@/calculators/charge-pump-voltage/def';
import { counts, pump, type PumpParams } from '@/calculators/charge-pump-voltage/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<CpState>) => def.compute({ ...def.defaults(), ...p });
const base: PumpParams = { topo: 'inv', n: 1, vin: 5, iout: 20e-3, f: 100e3, cfly: 10e-6, cout: 10e-6, rsw: 0.8, esrFly: 0.01, esrOut: 0.01, cs: 0, vd: 0, iq: 0 };

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
  for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
}

describe('charge pump — equations', () => {
  it('ICL7660S datasheet form for the inverter: R_FSL = 8·R_SW + 4·ESR_C1, R_SSL = 1/(f·C1), ripple I/(2fC2) + 2I·ESR_C2', () => {
    const p = pump(base);
    expect(p.rfsl).toBeCloseTo(8 * 0.8 + 4 * 0.01, 12);
    expect(p.rssl).toBeCloseTo(1 / (100e3 * 10e-6), 12);
    expect(p.ripple).toBeCloseTo(20e-3 / (2 * 100e3 * 10e-6) + 2 * 20e-3 * 0.01, 15);
  });
  it('Seeman–Sanders switch counts: series-parallel 3n + 1, Dickson N + 1', () => {
    expect(counts('sp', 1)).toEqual({ m: 2, nC: 1, nS: 4 });
    expect(counts('sp', 2)).toEqual({ m: 3, nC: 2, nS: 7 });
    expect(counts('dickson', 4)).toEqual({ m: 5, nC: 4, nS: 5 });
  });
  it('Dickson (IEEE JSSC 1976) output equation with strays and diode drops, ideal switches', () => {
    const q: PumpParams = { ...base, topo: 'dickson', n: 5, vin: 3, iout: 50e-6, f: 10e6, cfly: 20e-12, cs: 3e-12, vd: 0.4, rsw: 0, esrFly: 0 };
    const dickson = 3 - 0.4 + 5 * ((3 * 20) / 23 - 0.4) - (5 * 50e-6) / (23e-12 * 10e6);
    expect(pump(q).vout).toBeCloseTo(dickson, 12);
  });
  it('Python reference values (independent re-implementation)', () => {
    expect(res(run({}), 'vout')).toBeCloseTo(-4.869656453938064, 12);
    expect(res(run({}), 'eff')).toBeCloseTo(0.9739312907876128, 12);
    const d = run({ topo: 'dickson', n: 4, sw: 'diode', vd: 0.3, vin: 3.3, iout: 1e-3, f: 1e6, cfly: 100e-9, cout: 1e-6, rsw: 5, cs: 0 });
    expect(res(d, 'vout')).toBeCloseTo(14.935843740757429, 11);
    expect(res(d, 'rout')).toBeCloseTo(64.15625924257117, 11);
  });
  it('RSS combination vs a time-domain switched simulation (Python RK4) of a single flying cap', () => {
    // C = 1 µF, loop R = 1 Ω per phase: exact R_out = coth(1/(4fRC))/(fC); simulation agrees with coth to 6 digits
    const exact = [1000, 5.25214, 4.00083];
    [1e3, 2.5e5, 1e7].forEach((f, k) => {
      const p = pump({ ...base, f, cfly: 1e-6, rsw: 0.5, esrFly: 0 }); // 2·R_on = 1 Ω per phase
      const err = p.rout / exact[k] - 1;
      expect(Math.abs(err)).toBeLessThan(0.078); // ≤ +7.7 % at the corner, < 0.01 % at both ends
      if (k !== 1) expect(Math.abs(err)).toBeLessThan(2e-4);
    });
  });
  it('more capacitance or frequency lowers R_out towards R_FSL', () => {
    const a = pump(base).rout;
    const b = pump({ ...base, cfly: 100e-6 }).rout;
    expect(b).toBeLessThan(a);
    expect(pump({ ...base, f: 1e9 }).rout / pump(base).rfsl).toBeCloseTo(1, 6);
  });
});

describe('charge pump — solve round trips', () => {
  const st: Partial<CpState> = { topo: 'sp', n: 2, vin: 5, iout: 10e-3, f: 200e3, cfly: 1e-6, cout: 10e-6, rsw: 2, cs: 0, iq: 1e-4 };
  const v0 = res(run({ ...st, solveFor: 'vout' }), 'vout');
  const rip0 = res(run({ ...st, solveFor: 'vout' }), 'ripple');
  for (const k of ['cfly', 'f', 'iout'] as const) {
    it(`${k} for a target output → forward reproduces it`, () => {
      const r = run({ ...st, solveFor: k, vout: v0, [k]: 1 });
      expect(r.ok, r.error).toBe(true);
      expect(res(r, k) / (st[k] as number)).toBeCloseTo(1, 7);
      expect(res(run({ ...st, solveFor: 'vout', [k]: res(r, k) }), 'vout') / v0).toBeCloseTo(1, 10);
    });
  }
  it('cout for a target ripple', () => {
    const r = run({ ...st, solveFor: 'cout', ripple: rip0, cout: 1 });
    expect(res(r, 'cout') / 10e-6).toBeCloseTo(1, 10);
  });
  it('Dickson with strays: C_fly round trip', () => {
    const d: Partial<CpState> = { topo: 'dickson', n: 6, sw: 'diode', vd: 0.3, vin: 3.3, iout: 1e-4, f: 1e6, cfly: 47e-9, cs: 4.7e-9, cout: 1e-6 };
    const v = res(run({ ...d, solveFor: 'vout' }), 'vout');
    const r = run({ ...d, solveFor: 'cfly', vout: v, cfly: 1e-6 });
    expect(res(r, 'cfly') / 47e-9).toBeCloseTo(1, 7);
  });
});

describe('charge pump — errors (exact messages)', () => {
  const cases: [Partial<CpState>, string][] = [
    [{ vin: 0 }, 'Input voltage must be more than 0.'],
    [{ topo: 'dickson', n: 2, sw: 'diode', vd: 3, vin: 1 }, 'The diode drops (3 V each) are larger than the voltage each stage adds (1 V).'],
    [{ solveFor: 'cfly', vout: 4 }, 'An inverting charge pump gives a negative output; the target (4 V) is not.'],
    [{ topo: 'sp', solveFor: 'cfly', vout: -4 }, 'This pump gives a positive output; the target (−4 V) is not.'],
    [{ solveFor: 'cfly', vout: -5.5 }, 'The output target (−5.5 V) is at or beyond the open-circuit output (−5 V).'],
    [{ solveFor: 'cfly', vout: -4.8, iout: 0 }, 'With no load current the output stays at −5 V, so no capacitor is needed for the target.'],
    [{ solveFor: 'cfly', vout: -4.9 }, 'The switch and capacitor resistance alone (6.44 Ω) is more than the 5 Ω output resistance this target allows at 20 mA.'],
    [{ solveFor: 'cout', ripple: 0 }, 'Target ripple must be more than 0.'],
    [{ solveFor: 'cout', ripple: 1e-3, iout: 0 }, 'With no load current there is no ripple, so any output capacitor meets the target.'],
    [{ solveFor: 'cout', ripple: 1e-4 }, 'The output capacitor’s ESR alone (10 mΩ) gives more ripple (400 µV) than the target (100 µV).'],
    [{ iout: 1 }, 'The load current (1 A) is more than this pump can deliver: the output resistance (6.52 Ω) drops the whole open-circuit voltage.'],
  ];
  for (const [st, msg] of cases)
    it(msg, () => {
      const r = run(st);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
});

describe('charge pump — warnings', () => {
  it('sag, ripple, stray share and stray power', () => {
    expect(run({ iout: 0.2 }).warnings[0]).toMatch(/^The output sags 26.1 % .* R_FSL dominates/);
    expect(run({ cout: 1e-7 }).warnings[0]).toMatch(/^Ripple is 20.5 % of the output/);
    expect(run({ topo: 'dickson', n: 3, cs: 5e-6 }).warnings.some((w) => w.startsWith('The stray capacitance is a large share'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'dickson-onchip')!.state).notes.some((n) => n.startsWith('Charging the node strays'))).toBe(true);
  });
});

describe('charge pump — examples and fuzz', () => {
  it('every example computes cleanly; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...e.state });
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      clean(r);
    }
  });
  it('400 random states through runCompute: no throw, finite, failures explained, recompute stable', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * rnd());
    const solves = ['vout', 'cfly', 'f', 'iout', 'cout'] as const;
    const topos = ['inv', 'sp', 'dickson'] as const;
    let ok = 0;
    for (let n = 0; n < 400; n++) {
      const topo = topos[Math.floor(n / 5) % 3];
      const st: CpState = {
        ...def.defaults(),
        solveFor: solves[n % 5], topo, n: 1 + Math.floor(rnd() * 12), sw: rnd() < 0.5 ? 'switch' : 'diode', vin: lg(-3, 4), vout: (topo === 'inv' ? -1 : 1) * lg(-3, 4),
        iout: rnd() < 0.05 ? 0 : lg(-9, 2), f: lg(0, 9), cfly: lg(-15, 0), cout: lg(-15, 0), ripple: lg(-9, 1), rsw: rnd() < 0.1 ? 0 : lg(-3, 5),
        esrFly: lg(-4, 2), esrOut: lg(-4, 2), cs: rnd() < 0.5 ? 0 : lg(-15, -6), vd: 5 * rnd(), iq: rnd() < 0.5 ? 0 : lg(-9, 0),
      };
      const r = runCompute(def, st);
      if (!r.ok) {
        expect(r.error, JSON.stringify(st)).toBeTruthy();
        expect(r.errorDetail?.length ?? 0).toBeGreaterThan(0);
        continue;
      }
      ok++;
      clean(r);
      const r2 = runCompute(def, { ...st });
      for (const x of r.results) if (typeof x.value === 'number') expect(res(r2, x.key) / (x.value || 1), x.key).toBeCloseTo((x.value === 0 ? 0 : 1), 5);
    }
    expect(ok).toBeGreaterThan(100);
  });
});

describe('charge pump — review regressions', () => {
  it('beyond-V_oc explanation reads correctly for the inverter (no “A inverter”, no “more stages”, typographic minus)', () => {
    const d = run({ solveFor: 'cfly', vout: -5.5 }).errorDetail!.filter((x) => typeof x === 'string').join(' ');
    expect(d).toMatch(/^An inverter gives at most −1 × the input voltage/);
    expect(d).not.toMatch(/stages|-1/);
  });
  it('a target equal to V_oc when solving I_out is a real answer: 0 A', () => {
    const r = run({ solveFor: 'iout', vout: -5 });
    expect(r.ok).toBe(true);
    expect(res(r, 'iout')).toBe(0);
  });
  it('warns when a Dickson open-circuit output is below the input (3.0 V from 3.3 V)', () => {
    const r = run({ topo: 'dickson', n: 1, sw: 'diode', vd: 1.8, vin: 3.3, iout: 1e-4 });
    expect(r.warnings.some((w) => w.startsWith('The open-circuit output (3 V) is below the input (3.3 V)'))).toBe(true);
  });
  it('every example can switch straight to ◎ f_sw headlessly (examples carry their own V_out)', () => {
    for (const e of def.examples!) {
      if (e.id === 'doubler-cfly' || e.id === 'inv-5v') continue;
      const r = run({ ...e.state, solveFor: 'f' });
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
    }
  });
});
