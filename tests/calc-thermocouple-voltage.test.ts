import { describe, expect, it } from 'vitest';
import { def, type TcState } from '@/calculators/thermocouple-voltage/def';
import { B_MIN_T, TYPES, emf, nistInverse, seebeck, tOfE, tRange, tolerance } from '@/calculators/thermocouple-voltage/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<TcState>) => def.compute({ ...def.defaults(), ...p });
const page = (p: Partial<TcState>) => runCompute(def, { ...def.defaults(), ...p });

describe('thermocouple-voltage: NIST ITS-90 reference functions', () => {
  it('NIST Monograph 175 / SRD 60 printed tables (mV, 0.001 mV rounding)', () => {
    const table: [string, number, number][] = [
      ['K', -200, -5.891], ['K', 25, 1.0], ['K', 100, 4.096], ['K', 400, 16.397], ['K', 1000, 41.276], ['K', 1372, 54.886],
      ['J', -210, -8.095], ['J', 500, 27.393], ['J', 1200, 69.553], ['T', -100, -3.379], ['T', 400, 20.872],
      ['E', -270, -9.835], ['E', 500, 37.005], ['N', 800, 28.455], ['R', -50, -0.226], ['R', 1500, 17.451],
      ['S', 1000, 9.587], ['S', 1768, 18.693], ['B', 1000, 4.834], ['B', 1820, 13.82],
    ];
    for (const [ty, t, e] of table) expect(Math.abs(emf(ty as any, t) - e), `${ty} ${t}`).toBeLessThanOrEqual(0.0005 + 1e-12);
  });
  it('the exact inverse agrees with NIST’s inverse polynomials within their stated error bands', () => {
    for (const ty of TYPES)
      for (let t = tRange(ty)[0] + 1; t < tRange(ty)[1]; t += 7.3) {
        const e = emf(ty, t);
        const g = nistInverse(ty, e);
        // NIST quotes the bands to 0.01 °C
        if (g) {
          expect(g.t - t).toBeGreaterThanOrEqual(g.err[0] - 0.005);
          expect(g.t - t).toBeLessThanOrEqual(g.err[1] + 0.005);
        }
        if (t > (ty === 'B' ? B_MIN_T : -1e9)) expect(tOfE(ty, e)!).toBeCloseTo(t, 8);
      }
  });
  it('Python reference: K inverse of 10 mV + E(22 °C) = 267.755178233 °C; K Seebeck at 400 °C = 42.2405 µV/°C', () => {
    expect(res(run({ solveFor: 'thot', vMeas: 10e-3, tcj: 22 }), 'thot')).toBeCloseTo(267.75517823303596, 8);
    expect(seebeck('K', 400) * 1e3).toBeCloseTo(42.24054435, 4);
    expect(emf('K', 22)).toBeCloseTo(0.8788553623226957, 12);
  });
  it('type B has its minimum near 21 °C; R(T) monotonic elsewhere', () => {
    expect(B_MIN_T).toBeGreaterThan(20.5);
    expect(B_MIN_T).toBeLessThan(21.5);
    for (const ty of TYPES) for (let t = Math.max(tRange(ty)[0], ty === 'B' ? 22 : -1e9); t < tRange(ty)[1]; t += 1) expect(emf(ty, t + 1) > emf(ty, t), `${ty} ${t}`).toBe(true);
  });
});

describe('thermocouple-voltage: compensation, tolerance, amplifier', () => {
  it('cold junction: V = E(T_hot) − E(T_cj) (K 400 °C, CJ 25 °C → 15.397 mV from the table: 16.397 − 1.000)', () => {
    expect(res(run({}), 'vMeas') * 1e3).toBeCloseTo(16.397 - 1.0, 2);
  });
  it('IEC 60584-1 class values', () => {
    expect(tolerance('K', '2', 400)).toBeCloseTo(3, 12);
    expect(tolerance('K', '1', 300)).toBe(1.5);
    expect(tolerance('S', '1', 1400)).toBeCloseTo(1.9, 12);
    expect(tolerance('T', '3', -150)).toBeCloseTo(2.25, 12);
    expect(tolerance('J', '3', 0)).toBeNull();
    expect(tolerance('B', '2', 500)).toBeNull();
  });
  it('gain fills the ADC span exactly at T_hi', () => {
    const r = run({ thot: 1000, tLo: 0, tHi: 1000, tcj: 0 });
    expect(res(r, 'vOut')).toBeCloseTo(2.5, 10);
  });
  it('warnings: class outside its range, missing class, type B low', () => {
    expect(run({ thot: 1300 }).warnings.join(' ')).toMatch(/not specified/);
    expect(run({ tcType: 'J', tolClass: '3', tHi: 750 }).warnings.join(' ')).toMatch(/no class 3 for type J/);
    expect(run({ tcType: 'B', thot: 45 }).warnings.join(' ')).toMatch(/two temperatures/);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('thermocouple-voltage: solve round trips and mode switches', () => {
  for (const ty of TYPES)
    for (const f of [0.1, 0.5, 0.97]) {
      it(`type ${ty} at ${f} of its range`, () => {
        const [a, b] = tRange(ty);
        const t = (ty === 'B' ? 50 : a) + f * (b - (ty === 'B' ? 50 : a));
        const base = { tcType: ty, tLo: Math.max(a, 0), tHi: b, tcj: Math.max(a, 23.5) };
        const fwd = page({ ...base, solveFor: 'v', thot: t });
        expect(fwd.ok).toBe(true);
        expect(res(page({ ...base, solveFor: 'thot', vMeas: res(fwd, 'vMeas') }), 'thot')).toBeCloseTo(t, 7);
      });
    }
  it('a type switch clips the range and junctions instead of failing', () => {
    const st = { ...def.defaults() } as TcState;
    const f = def.fields[0] as any;
    f.fields[0].apply('T', st);
    st.tcType = 'T';
    expect(runCompute(def, st).ok).toBe(true);
    expect(st.tHi).toBe(400);
  });
});

describe('thermocouple-voltage: examples, fuzz, errors', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(e.state) })).ok, e.id).toBe(true);
  });
  it('fuzz: 400 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 400, 9090, (st, rnd) => {
      const [a, b] = tRange(st.tcType);
      const at = (x: number) => a + (b - a) * x;
      st.thot = at(rnd());
      st.tcj = at(0.3 * rnd());
      st.tLo = at(0.4 * rnd());
      st.tHi = at(0.6 + 0.4 * rnd());
      st.vMeas = (emf(st.tcType, at(rnd())) - emf(st.tcType, st.tcj)) * 1e-3 * (rnd() < 0.1 ? 3 : 1);
    });
    expect(ok).toBeGreaterThan(300);
  });
  const err = (p: Partial<TcState>, msg: string) => {
    const r = page(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('every failure path has a short message and an explanation', () => {
    err({ thot: 1500 }, 'The hot junction (1500.0 °C) is outside the type K range (−270 to 1372 °C).');
    err({ tcType: 'S', tcj: -60, tLo: 0, tHi: 1600 }, 'The cold junction (−60.00 °C) is outside the type S range (−50 to 1768.1 °C).');
    err({ solveFor: 'thot', vMeas: 0.06 }, 'The measured voltage plus the cold-junction voltage (61 mV) is outside what type K gives (−6.4577 mV to 54.886 mV).');
    err({ tLo: 500, tHi: 100 }, 'The range high end (100.0 °C) must be above the low end (500.0 °C).');
    err({ tHi: 1500 }, 'The range (0.00 °C to 1500.0 °C) goes beyond the type K range (−270 to 1372 °C).');
    err({ tcType: 'B', tLo: 0, tHi: 20, thot: 600 }, 'Type B gives no more voltage at the range high end (20.00 °C) than at the low end (0.00 °C).');
    err({ adcSpan: 0 }, 'ADC full scale must be more than 0.');
    err({ adcBits: 0 }, 'ADC resolution must be at least 1 bit.');
    err({ tcj: NaN }, 'Cold junction is not a number.');
  });
});

describe('thermocouple-voltage: review regressions (2026-11-30)', () => {
  it('#3 amplifier output is G·(V_m + E(T_cj) − E(T_lo)) and says so', () => {
    const r = run({});
    const out = r.results.find((x) => x.key === 'vOut')!;
    expect(out.label).toMatch(/after CJC/);
    expect(out.value as number).toBeCloseTo(res(r, 'gain') * (res(r, 'vMeas') - res(r, 'offset')), 12);
  });
});

describe('thermocouple-voltage: mode-switch regressions (2026-11-30)', () => {
  it('a voltage at the exact range end inverts (type R at −50 °C, was “outside what type R gives”)', () => {
    const v = res(page({ tcType: 'R', tolClass: '2', thot: -50, tcj: 20, tLo: -50, tHi: 1000 }), 'vMeas');
    expect(res(page({ tcType: 'R', tolClass: '2', solveFor: 'thot', vMeas: v, tcj: 20, tLo: -50, tHi: 1000 }), 'thot')).toBeCloseTo(-50, 9);
  });
  it('switching to type B lifts the hot junction to 50 °C, above the two-valued region', () => {
    const st = { ...def.defaults(), thot: -150 } as TcState;
    (def.fields[0] as any).fields[0].apply('B', st);
    expect(st.thot).toBe(50);
  });
});
