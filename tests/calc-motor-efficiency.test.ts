import { describe, expect, it } from 'vitest';
import { def, type EffState } from '@/calculators/motor-efficiency/def';
import { IE50, IE60, ieLimits } from '@/calculators/motor-efficiency/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const C = (p: Partial<EffState>) => def.compute({ ...D(), ...p });

describe('motor efficiency: published tables', () => {
  it('ABB 9AKK107319 Table 1 (IEC 60034-30-1, 50 Hz): 7.5 kW 4-pole IE1 86.0, IE2 88.7, IE3 90.4, IE4 92.6 %', () => {
    expect(ieLimits(50, 4, 7500)!.limits.map((x) => +(100 * x).toFixed(1))).toEqual([86.0, 88.7, 90.4, 92.6]);
    expect(ieLimits(50, 2, 120)!.limits.map((x) => +(100 * x).toFixed(1))).toEqual([45.0, 53.6, 60.8, 66.5]);
    expect(ieLimits(50, 8, 750e3)!.limits.map((x) => +(100 * x).toFixed(1))).toEqual([92.5, 93.5, 94.6, 95.4]);
  });
  it('SASO IEC 60034-30-1:2017 Table 4 (60 Hz IE3): 7.5 kW 4-pole 91.7 % (the NEMA Premium 10 hp value); midpoint rule', () => {
    expect(100 * ieLimits(60, 4, 7500)!.limits[2]).toBeCloseTo(91.7, 9);
    expect(ieLimits(60, 4, 9000)!.row.kw).toBe(7.5); // below the 9.25 kW midpoint → lower row
    expect(ieLimits(60, 4, 9250)!.row.kw).toBe(11); // at the midpoint → higher row
    expect(ieLimits(60, 4, 500)).toBeNull();
    expect(ieLimits(50, 4, 9000)!.how).toBe('next-higher');
  });
  it('every class column rises with power (catches misprints) and IE(k+1) ≥ IE(k)', () => {
    for (const tab of [IE50, IE60])
      for (let c = 0; c < 16; c++) for (let j = 1; j < tab.length; j++) expect(tab[j].v[c], `${tab[j].kw} col ${c}`).toBeGreaterThanOrEqual(tab[j - 1].v[c] - (tab === IE60 ? 2.5 : 0));
    for (const tab of [IE50, IE60]) for (const r of tab) for (let p = 0; p < 4; p++) for (let k = 1; k < 4; k++) expect(r.v[k * 4 + p]).toBeGreaterThanOrEqual(r.v[(k - 1) * 4 + p]);
  });
});

describe('motor efficiency: Python reference (independent script)', () => {
  it('defaults: P_in 8237.6 W, η 91.316 %, IE3; IE4 saving', () => {
    const r = C({});
    expect(res(r, 'pIn')).toBeCloseTo(8237.633640798, 6);
    expect(res(r, 'eta')).toBeCloseTo(0.9131541627, 9);
    expect(res(r, 'ieClass')).toBe(3);
    expect(res(r, 'pCu')).toBeCloseTo(283.8375, 9);
  });
  it('old 11 kW example is below IE1 and DC has no class', () => {
    expect(res(def.compute({ ...D(), ...def.examples![2].state } as EffState), 'ieClass')).toBe(0);
    expect(res(def.compute({ ...D(), ...def.examples![4].state } as EffState), 'ieClass')).toBeNull();
  });
});

describe('motor efficiency: solve round trips', () => {
  for (const sup of ['dc', '1ph', '3ph'] as const)
    it(`η → I → η and η → T → η (${sup})`, () => {
      const t = sup === "3ph" ? 49.2 : 30;
      const a = C({ supply: sup, t });
      const eta = res(a, 'eta');
      const b = C({ supply: sup, t, solveFor: "i", eta, i: 1 });
      expect(res(b, 'i')).toBeCloseTo(14.5, 9);
      const c = C({ supply: sup, solveFor: 't', eta, t: 1 });
      expect(res(c, "t")).toBeCloseTo(t, 9);
    });
});

describe('motor efficiency: mode switch', () => {
  it('changing the supply in efficiency mode solves for the current at the same efficiency (no error after the switch)', () => {
    const f = def.fields.flatMap((x: any) => x.fields ?? [x]).find((x: any) => x.key === 'supply') as any;
    const st = { ...D(), eta: res(C({}), 'eta') };
    f.apply('1ph', st, st);
    st.supply = '1ph';
    expect(st.solveFor).toBe('i');
    const r = def.compute(st);
    expect(r.ok).toBe(true);
    expect(res(r, 'i')).toBeCloseTo(14.5 * Math.sqrt(3), 9);
  });
});

describe('motor efficiency: errors (§5b)', () => {
  const cases: [Partial<EffState>, string][] = [
    [{ i: NaN }, 'Current is not a number.'],
    [{ i: 0 }, 'The current is 0, so there is no input power to compare the output with.'],
    [{ t: 60 }, 'The shaft output power (9.173 kW) is more than the electrical input power (8.238 kW).'],
    [{ solveFor: 'i', eta: 0 }, 'The efficiency must be more than 0 to work out the current.'],
    [{ solveFor: 't', n: 0 }, 'The speed must be more than 0 to work out the torque.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = C(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(0);
    });
});

describe('motor efficiency: warnings, sanity, examples', () => {
  const has = (p: Partial<EffState>, s: string) => C(p).warnings.some((w) => w.includes(s));
  it('warnings', () => {
    expect(has({ rW: 3 }, 'add up to more than the total loss')).toBe(true);
    expect(has({ freq: '60', pN: 500e3 }, '1.1–375 kW')).toBe(true);
    expect(has({ t: 30 }, 'Efficiency classes are defined at rated load')).toBe(true);
    expect(has({ poles: '2' }, 'does not fit a 2-pole motor')).toBe(true);
    expect(has({ i: 13.3 }, 'above any industrial motor')).toBe(true);
    expect(C({}).warnings).toEqual([]);
  });
  it('η rises as the current falls; class rises with η', () => {
    expect(res(C({ i: 14 }), 'eta')).toBeGreaterThan(res(C({ i: 14.5 }), 'eta'));
    expect(res(C({ i: 14.2 }), 'ieClass')).toBe(4);
  });
  it('examples compute, first equals defaults', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const ex of def.examples!) expect(def.compute({ ...D(), ...ex.state } as EffState).ok, ex.id).toBe(true);
  });
  it('fuzz: 320 states through runCompute', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let k = 0; k < 320; k++) {
      const st: any = { ...D(), solveFor: (['eta', 'i', 't'] as const)[k % 3], supply: (['dc', '1ph', '3ph'] as const)[Math.floor(rnd() * 3)], v: lu(1, 1e5), i: rnd() * lu(1, 1e5), pf: 0.05 + 0.95 * rnd(), t: rnd() * lu(1e-3, 1e7), n: rnd() * lu(1, 1e5), eta: rnd(), freq: rnd() < 0.5 ? '50' : '60', poles: String(2 * Math.ceil(rnd() * 4)), pN: lu(1, 1e8), rW: rnd() * lu(1e-3, 1e5), pC: rnd() * lu(1, 1e8), hours: rnd() * 8784, price: rnd() * 100 };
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

describe('motor efficiency: review regressions (2026-11-30)', () => {
  it('the SASO 60 Hz 0.75 kW row (IE3 4-pole 83.5 %, NEMA Premium is 85.5 %) is dropped: 750 W at 60 Hz has no class', () => {
    expect(IE60[0].kw).toBe(1.1);
    expect(ieLimits(60, 4, 750)).toBeNull();
    expect(res(C({ freq: '60', pN: 750, pNUnit: 'W', t: 4.2 }), 'ieClass')).toBeNull();
  });
  it('no class at zero output (solving the current with T = 0)', () => {
    const r = C({ solveFor: 'i', t: 0, eta: 0.9 });
    expect(r.ok).toBe(true);
    expect(res(r, 'ieClass')).toBeNull();
    expect(r.warnings.some((w) => w.includes('table'))).toBe(false);
  });
});
