import { describe, expect, it } from 'vitest';
import { def, type WrState } from '@/calculators/motor-winding-resistance/def';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const C = (p: Partial<WrState>) => def.compute({ ...D(), ...p });

describe('winding resistance: published values', () => {
  it('NEC Chapter 9 Table 8 (from memory): 18 AWG solid uncoated copper 25.5 Ω/km at 75 °C', () => {
    // one phase of 1 km in star → R_ph = R_LL/2 at 75 °C, k = 234.5 (the IEC 60028 coefficient)
    const r = C({ source: 'wire', sizeBy: 'awg', awg: 18, len: 1000, par: 1, k: 234.5, solveFor: 'r2', t2: 75 });
    expect(res(r, 'rph2')).toBeCloseTo(25.5, 1);
  });
  it('IEC 60034-1 cl. 8.6.2.2 resistance law: 1.20 Ω at 20 °C → 1.52 Ω gives 88.0 °C (copper, k = 235)', () => {
    expect(res(C({}), 't2')).toBeCloseTo(88, 10);
    expect(res(C({ mat: 'al', k: 225 }), 't2')).toBeCloseTo((1.52 / 1.2) * 245 - 225, 10);
  });
});

describe('winding resistance: Python reference (independent script)', () => {
  it('defaults: P_Cu 479.37 W, rise 48 K; AWG 18 at 75 °C 25.4754 Ω/km', () => {
    const r = C({});
    expect(res(r, 'pCu')).toBeCloseTo(479.37, 9);
    expect(res(r, 'rise')).toBeCloseTo(48, 10);
    expect(res(C({ source: 'wire', sizeBy: 'awg', awg: 18, len: 1000, k: 234.5, solveFor: 'r2', t2: 75 }), 'rph2')).toBeCloseTo(25.47535969, 7);
  });
  it('delta: R_LL = ⅔·R_ph and the loss is the same 1.5·I²·R_LL', () => {
    const y = C({ source: 'wire', solveFor: 'r2', t2: 20, t1: 20 });
    const d = C({ source: 'wire', conn: 'delta', solveFor: 'r2', t2: 20, t1: 20 });
    expect(res(y, 'r2') / res(d, 'r2')).toBeCloseTo(3, 12);
    expect(res(y, 'rph2')).toBeCloseTo((1 / 58e6) * 120 / 1e-6, 12);
  });
});

describe('winding resistance: round trips', () => {
  for (const source of ['measured', 'wire'] as const)
    for (const conn of ['wye', 'delta'] as const)
      it(`θ₂ → R₂ → θ₂ (${source}, ${conn})`, () => {
        const a = C({ source, conn, solveFor: 'r2', t2: 97.3 });
        expect(res(C({ source, conn, solveFor: 't2', r2: res(a, 'r2') }), 't2')).toBeCloseTo(97.3, 10);
      });
});

describe('winding resistance: mode switch', () => {
  it('wire → measured carries the cold value and predicts the hot resistance at the same θ₂', () => {
    const f = def.fields.flatMap((x: any) => x.fields ?? [x]).find((x: any) => x.key === 'source') as any;
    const st = { ...D(), ...def.examples![1].state } as WrState;
    const a = def.compute(st);
    st.t2 = 115;
    f.apply('measured', st, st);
    st.source = 'measured';
    const b = def.compute(st);
    expect(st.solveFor).toBe('r2');
    expect(res(b, 'r2')).toBeCloseTo(res(a, 'r2'), 9);
  });
});

describe('winding resistance: errors, warnings, examples, fuzz', () => {
  it('error: non-number and k outside 200–300', () => {
    expect(C({ r1: NaN }).error).toBe('Line-to-line (cold) is not a number.');
    expect(C({ k: 150 }).error).toBe('Temperature constant (150 °C) must be between 200 and 300.');
    expect(C({ k: 150 }).errorDetail!.length).toBeGreaterThan(0);
  });
  it('warnings: hot below cold, above class H', () => {
    expect(C({ r2: 1.1 }).warnings.some((w) => w.includes('colder after the run'))).toBe(true);
    expect(C({ r2: 2.2 }).warnings.some((w) => w.includes('above class H'))).toBe(true);
    expect(C({}).warnings).toEqual([]);
  });
  it('monotonic: θ₂ rises with R₂; parallel wires divide R', () => {
    expect(res(C({ r2: 1.6 }), 't2')).toBeGreaterThan(res(C({}), 't2'));
    expect(res(C({ source: 'wire', par: 2, solveFor: 'r2' }), 'r2')).toBeCloseTo(res(C({ source: 'wire', par: 1, solveFor: 'r2' }), 'r2') / 2, 12);
  });
  it('examples compute, first equals defaults', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const ex of def.examples!) expect(def.compute({ ...D(), ...ex.state } as WrState).ok, ex.id).toBe(true);
  });
  it('fuzz: 320 states through runCompute', () => {
    let seed = 17;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let k = 0; k < 320; k++) {
      const st: any = { ...D(), solveFor: k % 2 ? 't2' : 'r2', source: rnd() < 0.5 ? 'wire' : 'measured', conn: rnd() < 0.5 ? 'wye' : 'delta', mat: rnd() < 0.5 ? 'cu' : 'al', k: 200 + 100 * rnd(), r1: lu(1e-9, 1e9), len: lu(1e-3, 1e6), sizeBy: rnd() < 0.5 ? 'awg' : 'mm2', area: lu(1e-10, 1e-3), awg: -3 + 49 * rnd(), par: 1 + Math.floor(rnd() * 1000), t1: -200 + 600 * rnd(), r2: lu(1e-9, 1e9), t2: -200 + 1200 * rnd(), ta: -60 + 260 * rnd(), iL: rnd() * lu(1, 1e5) };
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

describe('winding resistance: review regressions (2026-11-30)', () => {
  it('a hot reading far below the cold one is an error, not −224 °C', () => {
    const r = C({ r2: 0.05 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The hot reading (50 mΩ) is far below the cold one (1.2 Ω): it would mean a winding at −224.4 °C, close to −235 °C where the resistance extrapolates to zero.');
  });
});
