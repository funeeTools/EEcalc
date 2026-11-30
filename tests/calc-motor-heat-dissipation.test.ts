import { describe, expect, it } from 'vitest';
import { def, type HeatState } from '@/calculators/motor-heat-dissipation/def';
import { airflow, riseLimit, CFM } from '@/calculators/motor-heat-dissipation/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const C = (p: Partial<HeatState>) => def.compute({ ...D(), ...p });

describe('motor heat: published limits and a second-source airflow check', () => {
  it('IEC 60034-1:2010 Table 7: items 1a–1c 80/105/125 K, item 1d (< 600 W) and 1e (IC40) 85/110/130 K', () => {
    expect((['B', 'F', 'H'] as const).map((c) => riseLimit('iec', c, 7500))).toEqual([80, 105, 125]);
    expect((['B', 'F', 'H'] as const).map((c) => riseLimit('iec', c, 370))).toEqual([85, 110, 130]);
    expect((['B', 'F', 'H'] as const).map((c) => riseLimit('iec40', c, 7500))).toEqual([85, 110, 130]);
  });
  it('NEMA MG 1 (NEMA vs. IEC deck): SF 1.15 class B 90 K, F 115 K, no class-H value', () => {
    expect(riseLimit('nema115', 'B', 7500)).toBe(90);
    expect(riseLimit('nema115', 'F', 7500)).toBe(115);
    expect(riseLimit('nema115', 'H', 7500)).toBeNull();
  });
  it('ASHRAE sensible-heat rule q = 1.08·CFM·ΔT(°F): 1 kW at 18 °F needs 175.5 CFM (standard air, 20 °C) — within 1 %', () => {
    const cfm = airflow(1000, 10, 20) / CFM;
    expect(Math.abs(cfm / (3412.14 / (1.08 * 18)) - 1)).toBeLessThan(0.01);
  });
});

describe('motor heat: Python reference (independent script)', () => {
  it('defaults: P_L 796.46 W, T_W 107.70 °C, 0.070166 m³/s', () => {
    const r = C({});
    expect(res(r, 'pL')).toBeCloseTo(796.460176991, 8);
    expect(res(r, 'tw')).toBeCloseTo(107.699115044, 8);
    expect(res(r, 'flow')).toBeCloseTo(0.0701661989024, 10);
    expect(r.status?.text).toBe('WITHIN LIMIT');
  });
  it('heat-run example: R_th = 90 K / 850 W = 0.10588 K/W', () => {
    expect(res(def.compute({ ...D(), ...def.examples![1].state } as HeatState), 'rth')).toBeCloseTo(0.105882352941, 10);
  });
  it('hot room: 159.9 °C, over the class F limit', () => {
    const r = def.compute({ ...D(), ...def.examples![2].state } as HeatState);
    expect(res(r, 'tw')).toBeCloseTo(159.88372093, 7);
    expect(r.status?.text).toBe('OVER LIMIT');
  });
});

describe('motor heat: round trips', () => {
  for (const mode of ['eta', 'pio'] as const)
    it(`T_W → R_th → T_W and T_W → T_A (${mode})`, () => {
      const tw = res(C({ mode }), 'tw');
      expect(res(C({ mode, solveFor: 'rth', tw, rth: 1 }), 'rth')).toBeCloseTo(0.085, 12);
      expect(res(C({ mode, solveFor: 'ta', tw, ta: 0 }), 'ta')).toBeCloseTo(40, 10);
    });
});

describe('motor heat: mode switch', () => {
  it('switching the loss input keeps the same losses (55 kW example → input and output power)', () => {
    const f = def.fields.flatMap((x: any) => x.fields ?? [x]).find((x: any) => x.key === 'mode') as any;
    const st = { ...D(), ...def.examples![2].state } as HeatState;
    const before = res(def.compute(st), 'pL');
    f.apply('pio', st, st);
    st.mode = 'pio';
    expect(res(def.compute(st), 'pL')).toBeCloseTo(before, 6);
    f.apply('eta', st, st);
    st.mode = 'eta';
    expect(res(def.compute(st), 'pL')).toBeCloseTo(before, 6);
  });
});

describe('motor heat: errors (§5b)', () => {
  const cases: [Partial<HeatState>, string][] = [
    [{ rth: NaN }, 'Thermal resistance is not a number.'],
    [{ mode: 'pio', pIn: 7000 }, 'The shaft output (7.5 kW) is more than the electrical input (7 kW).'],
    [{ eta: 0 }, 'Efficiency must be more than 0.'],
    [{ solveFor: 'rth', eta: 1 }, 'With no losses the winding stays at the air temperature, so no thermal resistance is needed.'],
    [{ solveFor: 'rth', tw: 30 }, 'The target winding temperature (30.0 °C) must be above the cooling air (40.0 °C).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = C(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(0);
    });
});

describe('motor heat: warnings, sanity, examples, fuzz', () => {
  const has = (p: Partial<HeatState>, s: string) => C(p).warnings.some((w) => w.includes(s));
  it('warnings', () => {
    expect(has({ rth: 0.15 }, 'exceeds the')).toBe(true);
    expect(has({ ta: 55, rth: 0.12 }, 'cool the air')).toBe(true);
    expect(has({ rth: 0.15, ins: 'B' }, 'above the class B limit')).toBe(true);
    expect(has({ rule: 'nema115', ins: 'H' }, 'gives no rise limit')).toBe(true);
    expect(C({}).warnings).toEqual([]);
  });
  it('temperature rises with losses and R_th; airflow falls with ΔT_air', () => {
    expect(res(C({ eta: 0.88 }), 'tw')).toBeGreaterThan(res(C({}), 'tw'));
    expect(res(C({ dTair: 20 }), 'flow')).toBeCloseTo(res(C({}), 'flow') / 2, 12);
  });
  it('examples compute, first equals defaults', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const ex of def.examples!) expect(def.compute({ ...D(), ...ex.state } as HeatState).ok, ex.id).toBe(true);
  });
  it('fuzz: 320 states through runCompute', () => {
    let seed = 13;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const rules = ['iec', 'iec40', 'nema10', 'nema115', 'nematenv', 'nemaenc'];
    for (let k = 0; k < 320; k++) {
      const st: any = { ...D(), solveFor: (['tw', 'rth', 'ta'] as const)[k % 3], mode: rnd() < 0.5 ? 'eta' : 'pio', pOut: rnd() * lu(1, 1e8), eta: 0.01 + 0.99 * rnd(), pIn: rnd() * lu(1, 1e8), rth: lu(1e-6, 1e4), ta: -60 + 260 * rnd(), tw: -60 + 1060 * rnd(), ins: 'BFH'[Math.floor(rnd() * 3)], rule: rules[Math.floor(rnd() * 6)], dTair: lu(0.1, 200) };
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

describe('motor heat: review regressions (2026-11-30)', () => {
  it('ambient solve that would need air below absolute zero fails (P_out 300 kW, R_th 0.085 K/W)', () => {
    const r = C({ solveFor: 'ta', pOut: 300e3, tw: 120 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The losses (31.9 kW) heat the winding 2708 K above the air, more than the target winding temperature (120.0 °C) allows with any cooling air.');
  });
  it('cool air raises the limit: class F at 25 °C allows 105 + 15·0.875 = 118.125 K (a 110 K rise passes)', () => {
    const r = C({ ta: 25, rth: 110 / 796.46017699115 });
    expect(r.status?.text).toBe('WITHIN LIMIT');
    expect(res(r, 'tAllowed')).toBeCloseTo(25 + 118.125, 9);
    expect(res(C({ ta: 37, rule: 'nema10' }), 'tAllowed')).toBeCloseTo(37 + 108, 9); // NEMA: ≤ 5 K difference added in full
    expect(res(C({ ta: 50 }), 'tAllowed')).toBeCloseTo(145, 9); // above 40 °C the total stays at 40 + limit
  });
});
