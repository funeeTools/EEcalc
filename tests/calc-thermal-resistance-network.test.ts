import { describe, expect, it } from 'vitest';
import { def, MATERIALS, type NetElem, type NetState } from '@/calculators/thermal-resistance-network/def';
import { conductionR, convectionR, leeSpreading } from '@/calculators/thermal-resistance-network/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<NetState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => structuredClone(def.examples!.find((e) => e.id === id)!.state) as NetState;
const el = (o: Partial<NetElem>): NetElem => ({ ...def.defaults().items[0], ...o });

describe('thermal resistance network — equations', () => {
  it('Lee (Electronics Cooling, Jan. 1998) worked example: 25 × 25 mm source, 100 × 100 × 1.3 mm plate, k 200, R₀ 1 → R_c ≈ 0.66, total ≈ 1.66 °C/W', () => {
    const sp = leeSpreading(625e-6, 0.01, 1.3e-3, 200, 1);
    expect(sp.rc).toBeCloseTo(0.66, 2);
    expect(sp.total).toBeCloseTo(1.66, 2);
    expect(sp.total).toBeCloseTo(1.657229502495517, 12); // Python
    const r = def.compute(ex('lee-1998'));
    expect(res(r, 'tj')).toBeCloseTo(58.14459004991034, 10); // 25 °C + 20 W × 1.6572 (Python)
  });
  it('Lee: the plate term ετ/√π equals 1-D conduction t/(k·A_p), and R_c → t/(kA) when the source covers the plate', () => {
    const sp = leeSpreading(625e-6, 0.01, 1.3e-3, 200, 1);
    expect((sp.eps * sp.tau) / Math.sqrt(Math.PI) / (Math.sqrt(Math.PI) * 200 * Math.sqrt(625e-6 / Math.PI))).toBeCloseTo(1.3e-3 / (200 * 0.01), 12);
    const near = leeSpreading(0.0099999, 0.01, 1e-3, 200, 1);
    expect(Math.abs(near.rc / (1e-3 / (200 * 0.01)) - 1)).toBeLessThan(0.01);
  });
  it('Incropera eqs. 3.6 / 3.9: L/(kA) and 1/(hA); copper k = 401 W/m·K (Table A.1)', () => {
    expect(conductionR(1e-3, 36, 160e-6)).toBeCloseTo(0.1736111, 6);
    expect(convectionR(10, 3200e-6)).toBeCloseTo(31.25, 12);
    expect(MATERIALS['Copper, pure (401)']).toBe(401);
    expect(MATERIALS['Aluminium, pure (237)']).toBe(237);
    expect(MATERIALS['Silicon (148)']).toBe(148);
  });
  it('defaults: 10 W, 40 °C, 1 + (0.1736 + 4) ∥ 30 → T_J 86.639 °C, 87.8 % through the heatsink (Python)', () => {
    const r = run({});
    expect(res(r, 'tj')).toBeCloseTo(86.63889453363137, 10);
    expect(res(r, 'rTotal')).toBeCloseTo(4.663889453363137, 10);
    expect(res(r, 'shareA')).toBeCloseTo(87.78703515545622, 8);
    expect(res(r, 'shareB')).toBeCloseTo(12.212964844543792, 8);
  });
  it('QFN example: R_total 50.537 °C/W, max power 1.18726 W for 110 °C at 50 °C (Python)', () => {
    const r = def.compute(ex('qfn-vias'));
    expect(res(r, 'rTotal')).toBeCloseTo(50.53669862631129, 9);
    expect(res(r, 'p')).toBeCloseTo(1.1872560264306968, 9);
  });
  it('node temperatures: every path ends at ambient and the heat of the paths adds to P', () => {
    const r = run({});
    const d = r.details as any;
    expect(d.elems[3].tCold).toBeCloseTo(40, 10);
    expect(d.elems[2].tCold).toBeCloseTo(40, 10);
    expect(d.branches.reduce((a: number, b: any) => a + b.q, 0)).toBeCloseTo(10, 12);
    expect(d.elems[0].tHot).toBeCloseTo(res(r, 'tj'), 12);
  });
  it('limits: a zero-resistance path takes all the heat; a single path is plain series', () => {
    const r = run({ items: [el({ path: 'S', r: 2 }), el({ path: 'A', r: 0 }), el({ path: 'B', r: 5 })] });
    expect(res(r, 'tj')).toBeCloseTo(60, 12);
    expect(res(r, 'shareA')).toBeCloseTo(100, 12);
    const s = run({ items: [el({ path: 'S', r: 2 }), el({ path: 'A', r: 3 })] });
    expect(res(s, 'tj')).toBeCloseTo(90, 12);
  });
  it('a parallel path always lowers T_J; T_J rises monotonically with every resistance', () => {
    const base = run({ items: [el({ path: 'S', r: 1 }), el({ path: 'A', r: 4 })] });
    const par = run({ items: [el({ path: 'S', r: 1 }), el({ path: 'A', r: 4 }), el({ path: 'B', r: 50 })] });
    expect(res(par, 'tj')).toBeLessThan(res(base, 'tj'));
    let last = -Infinity;
    for (const r of [0.1, 1, 10, 100]) {
      const t = res(run({ items: [el({ path: 'S', r: 1 }), el({ path: 'A', r }), el({ path: 'B', r: 30 })] }), 'tj');
      expect(t).toBeGreaterThan(last);
      last = t;
    }
  });
});

describe('thermal resistance network — solve round trips', () => {
  it('heatsink R for 100 °C: closed form R_A = 6 °C/W, so the heatsink is 5.82639 °C/W (Python)', () => {
    const r = def.compute(ex('solve-heatsink'));
    expect(r.ok).toBe(true);
    expect(res(r, 'items.2.r')).toBeCloseTo(5.826388888888889, 8);
    const back = run({ items: run({}).ok ? def.defaults().items.map((e, i) => (i === 2 ? { ...e, r: res(r, 'items.2.r') } : e)) : [] });
    expect(Math.abs(res(back, 'tj') - 100)).toBeLessThan(1e-6);
  });
  for (const k of ['p', 'ta'] as const) {
    it(`${k}: analysis → solve → same value`, () => {
      const a = run({});
      const r = run({ solveFor: k, tj: res(a, 'tj'), [k]: 1 });
      expect(res(r, k)).toBeCloseTo(def.defaults()[k], 9);
      const back = run({ [k]: res(r, k) });
      expect(Math.abs(res(back, 'tj') - res(a, 'tj'))).toBeLessThan(1e-6);
    });
  }
  it('each value element in turn: solve its R from the analysed T_J and recover it', () => {
    const st = def.defaults();
    st.items = [el({ path: 'S', r: 0.7 }), el({ path: 'A', r: 2.2 }), el({ path: 'A', r: 3.3 }), el({ path: 'B', r: 25 }), el({ path: 'C', r: 80 })];
    const tj = res(def.compute(st), 'tj');
    st.items.forEach((e, i) => {
      const r = def.compute({ ...st, solveFor: 'r', solveItem: i, tj, items: st.items.map((x, j) => (j === i ? { ...x, r: 999 } : x)) });
      expect(res(r, `items.${i}.r`)).toBeCloseTo(e.r, 6);
    });
  });
});

describe('thermal resistance network — errors (§5b)', () => {
  it('max power with the target at or below ambient', () => {
    expect(run({ solveFor: 'p', tj: 30 }).error).toBe('The junction temperature target (30.0 °C) must be above the ambient temperature (40.0 °C).');
  });
  it('one resistance with the target at or below ambient', () => {
    expect(run({ solveFor: 'r', solveItem: 2, tj: 40 }).error).toBe('The junction temperature target (40.0 °C) must be above the ambient temperature (40.0 °C).');
  });
  it('max power with no resistance at all', () => {
    expect(run({ solveFor: 'p', items: [el({ path: 'S', r: 0 })] }).error).toBe('The network has no thermal resistance, so any power keeps the junction at ambient.');
  });
  it('ambient below absolute zero', () => {
    expect(run({ solveFor: 'ta', p: 100, tj: 125 }).error).toBe('No ambient temperature can hold the junction at 125.0 °C: the power heats it 466.4 °C above the air.');
  });
  it('the other elements alone are too hot', () => {
    expect(run({ solveFor: 'r', solveItem: 2, p: 60, tj: 100 }).error).toBe('Even with Heatsink at 0 °C/W the junction reaches 110.4 °C, above the target (100.0 °C).');
  });
  it('a parallel element that is not needed', () => {
    expect(run({ solveFor: 'r', solveItem: 3, p: 10, tj: 100 }).error).toBe('Leads + board is not needed: with path B open the junction only reaches 91.7 °C, below the target (100.0 °C).');
  });
  it('a series element that can be anything', () => {
    expect(run({ solveFor: 'r', solveItem: 0, p: 1e-6, tj: 100 }).error).toBe('Junction–case could be above 10 M°C/W and the junction would still stay below the target (100.0 °C).');
  });
  it('input errors: negative R, zero size, source larger than plate, empty network, non-number', () => {
    expect(run({ items: [el({ r: -1 })] }).error).toBe('The thermal resistance of Junction–case cannot be negative.');
    expect(run({ items: [el({ name: 'Pad', kind: 'cond', l: 0 })] }).error).toBe('Every size and property of Pad must be more than 0.');
    expect(run({ items: [el({ name: 'Base', kind: 'spread', as: 0.02, ap: 0.01 })] }).error).toBe('The source area of Base (20 k mm²) must be smaller than its plate area (10 k mm²).');
    expect(run({ items: [] }).error).toBe('Add at least one thermal resistance.');
    expect(run({ p: NaN }).error).toBe('Power dissipated is not a number.');
  });
});

describe('thermal resistance network — warnings, examples, fuzz', () => {
  it('too hot, marginal, high target, tiny spreading source', () => {
    expect(run({ p: 30 }).status?.text).toBe('TOO HOT');
    expect(run({ p: 18 }).warnings.some((w) => w.startsWith('Only'))).toBe(true);
    expect(run({ solveFor: 'p', tj: 140 }).warnings.some((w) => w.includes('above the 125 °C rating'))).toBe(true);
    expect(run({ items: [el({ name: 'Base', kind: 'spread', as: 1e-6, ap: 0.01 })] }).warnings.some((w) => w.startsWith('Base: outside the range'))).toBe(true);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(def.compute(structuredClone(e.state) as NetState).ok, e.id).toBe(true);
  });
  it('a material preset fills k, and editing k switches it to Custom', () => {
    const s = def.defaults();
    s.items[1].k = 30;
    def.sync!(s);
    expect(s.items[1].mat).toBe('Custom');
  });
  it('300+ random networks through runCompute never throw and never show NaN', () => {
    let seed = 777;
    const u = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(a: readonly T[]) => a[Math.floor(u() * a.length)];
    for (let n = 0; n < 400; n++) {
      const items = Array.from({ length: 1 + Math.floor(u() * 7) }, () =>
        el({ name: pick(['a', 'b', '']), path: pick(['S', 'A', 'B', 'C'] as const), kind: pick(['value', 'cond', 'conv', 'spread'] as const), r: pick([0, 1e7, 10 ** (u() * 4 - 1)]), k: pick([1e-3, 5000, 10 ** (u() * 3)]), l: pick([1e-9, 10, 10 ** (u() * 3 - 5)]), a: pick([1e-12, 100, 10 ** (u() * 4 - 6)]), h: pick([1e-3, 1e6, 10 ** (u() * 3)]), as: 10 ** (u() * 3 - 6), ap: 10 ** (u() * 3 - 4), t: 10 ** (u() * 2 - 4), r0: pick([1e-6, 1e7, 10 ** (u() * 2 - 1)]) }),
      );
      const st: NetState = { ...def.defaults(), solveFor: pick(['tj', 'p', 'ta', 'r'] as const), solveItem: Math.floor(u() * items.length), p: pick([0, 1e5, 10 ** (u() * 3 - 1)]), ta: pick([-273.15, 500, u() * 100 - 20]), tj: pick([-273.15, 1e5, u() * 200]), tjMax: pick([125, 150, -273.15, 1000]), items };
      const r = runCompute(def, st as any);
      if (!r.ok) {
        expect(r.error).toBeTruthy();
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toMatch(/could not be calculated/);
        continue;
      }
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity|null/);
      }
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), g.id).toBe(true);
      for (const t of r.tables) for (const row of t.display ?? []) expect(JSON.stringify(row)).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('thermal resistance network — review 2026-11-30 regressions', () => {
  const b = Math.sqrt(0.01 / Math.PI);
  const spread = (eps: number, tau: number, bi: number) => el({ name: 'Base', kind: 'spread', k: 401, ap: 0.01, as: eps * eps * 0.01, t: tau * b, r0: 1 / (Math.PI * 401 * b * bi) });
  it('#6 Lee accuracy: thin plate on a very good sink warns of overestimation, small source on a weak sink of underestimation, the 5 % range is quiet', () => {
    expect(run({ items: [spread(0.05, 0.02, 1)] }).warnings.some((w) => w.startsWith('Base: thin plate on a very good sink') && w.includes('25 %'))).toBe(true);
    expect(run({ items: [spread(0.05, 0.1, 0.01)] }).warnings.some((w) => w.startsWith('Base: very small source') && w.includes('10 %'))).toBe(true);
    expect(run({ items: [spread(0.3, 0.2, 0.05)] }).warnings.some((w) => w.startsWith('Base:'))).toBe(false);
  });
  it('#7 an element on the only parallel path is treated as series in the "not needed" message', () => {
    const r = run({ solveFor: 'r', solveItem: 1, p: 1e-7, tj: 100, items: [el({ name: 'Die', path: 'S', r: 1 }), el({ name: 'Sink', path: 'A', r: 5 })] });
    expect(r.error).toBe('Sink could be above 10 M°C/W and the junction would still stay below the target (100.0 °C).');
  });
});
