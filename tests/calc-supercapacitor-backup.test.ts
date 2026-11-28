import { describe, expect, it } from 'vitest';
import { def, type ScState } from '@/calculators/supercapacitor-backup/def';
import { holdup, iLoad, secondsPerFarad } from '@/calculators/supercapacitor-backup/model';
import type { CalcReport } from '@/core/calc/types';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<ScState>) => def.compute({ ...def.defaults(), ...p } as ScState);
const ex = (id: string) => ({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state }) as ScState;
const cp = (p: number, leak = 0) => ({ kind: 'cp' as const, p, i: 0, leak });

describe('supercap — textbook limits', () => {
  it('no ESR, no leakage: t = C(V₁² − V₂²)/2P (capacitor energy, Horowitz & Hill §1.4; Maxwell/Eaton sizing notes)', () => {
    expect(holdup(5, 0, 5, 2, cp(2)).t).toBeCloseTo((5 * (25 - 4)) / 4, 10);
    expect(run({ esrCell: 0, iLeak: 0, load: 'cc', iLoad: 0.1, vStart: 5, vMin: 3 }).results.find((x) => x.key === 't')!.value).toBeCloseTo((5 * 2) / 0.1, 9);
  });
  it('with ESR, no leakage: Gauss–Legendre matches the closed-form antiderivative', () => {
    const C = 5;
    const R = 0.1;
    const P = 2 / 0.9;
    const a = 4 * R * P;
    const F = (v: number) => (v * v) / 2 + (v * Math.sqrt(v * v - a) - a * Math.log(v + Math.sqrt(v * v - a))) / 2;
    const ve = 2 + (P * R) / 2;
    expect(holdup(C, R, 5, 2, cp(P)).t / ((C / (2 * P)) * (F(5) - F(ve)))).toBeCloseTo(1, 12);
    expect((C / (2 * P)) * (F(5) - F(ve))).toBeCloseTo(22.66909690759178, 10); // Python closed form
  });
  it('collapse at the maximum-power point when V_min < √(PR): end at v = 2√(PR); quadrature still exact there', () => {
    const h = holdup(1, 0.4, 5.4, 1, cp(12 / 0.9));
    expect(h.collapse).toBe(true);
    expect(h.vcEnd).toBeCloseTo(2 * Math.sqrt((12 / 0.9) * 0.4), 12);
    const a = 4 * 0.4 * (12 / 0.9);
    const F = (v: number) => (v * v) / 2 + (v * Math.sqrt(Math.max(v * v - a, 0)) - a * Math.log(v + Math.sqrt(Math.max(v * v - a, 0)))) / 2;
    expect(h.t / ((1 / (2 * (12 / 0.9))) * (F(5.4) - F(h.vcEnd)))).toBeCloseTo(1, 9);
  });
  it('energy balance: released = to terminals + ESR + leakage; P·t = terminal energy (CP, no leak)', () => {
    const h = holdup(5, 0.1, 5, 2, cp(2.2222, 1e-3));
    expect(h.eTerm + h.eEsr + h.eLeak).toBeCloseTo(h.eCap, 9);
    const g = holdup(5, 0.1, 5, 2, cp(2.2222));
    expect(g.eTerm / (2.2222 * g.t)).toBeCloseTo(1, 9);
  });
});

describe('supercap — Python reference (independent: composite Simpson / closed form)', () => {
  it('defaults 22.6683 s; last-gasp cell 10.0808 F', () => {
    expect(res(run({}), 't')).toBeCloseTo(22.668342982712932, 8);
    expect(res(def.compute(ex('lastgasp')), 'cCell')).toBeCloseTo(10.08084677419355, 9);
  });
});

describe('supercap — examples and round trips', () => {
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  for (const e of def.examples!)
    it(`example ${e.id} computes`, () => expect(def.compute(ex(e.id)).ok).toBe(true));
  for (const load of ['cp', 'cc'] as const)
    it(`round trips (${load}): t → C, V_min, V_start recover the state to 1e-6`, () => {
      const base = { load, iLoad: 0.3 };
      const t = res(run(base), 't');
      expect(res(run({ ...base, solveFor: 'cCell', t, cCell: 1 }), 'cCell')).toBeCloseTo(10, 6);
      expect(res(run({ ...base, solveFor: 'vMin', t, vMin: 0.1 }), 'vMin')).toBeCloseTo(2, 6);
      expect(res(run({ ...base, solveFor: 'vStart', t, vStart: 1 }), 'vStart')).toBeCloseTo(5, 6);
    });
});

describe('supercap — physics and warnings', () => {
  it('more C, higher start, lower V_min → longer; ESR → shorter', () => {
    const t0 = res(run({}), 't');
    expect(res(run({ cCell: 20 }), 't')).toBeCloseTo(2 * t0, 9);
    expect(res(run({ esrCell: 0.2 }), 't')).toBeLessThan(t0);
    expect(res(run({ vMin: 1.5 }), 't')).toBeGreaterThan(t0);
    expect(iLoad(2, cp(2), 0.1)).toBeGreaterThan(iLoad(5, cp(2), 0.1));
    expect(secondsPerFarad(5, 2, { kind: 'cc', p: 0, i: 1, leak: 0 }, 0)).toBe(3);
  });
  it('over-voltage, collapse, ESR loss, charger below leakage', () => {
    expect(run({ vStart: 6 }).warnings.join()).toMatch(/Over-voltage: 3 V per cell/);
    expect(def.compute(ex('esr-limit')).warnings.join()).toMatch(/converter collapses at the maximum-power point/);
    expect(run({ esrCell: 0.5, pOut: 4 }).warnings.join()).toMatch(/lost in the ESR/);
    expect(run({ iCharge: 1e-6 }).warnings.join()).toMatch(/never charges/);
  });
});

describe('supercap — errors (§5b)', () => {
  const cases: [Partial<ScState>, string][] = [
    [{ esrCell: 2, pOut: 10 }, 'The bank’s ESR (4 Ω) is too high to deliver 11.1 W at all: from 5 V it can give at most 1.56 W.'],
    [{ vStart: 2 }, 'The charged voltage (2 V) is not above the voltage at which the load stops (2.11 V, the minimum voltage plus the ESR drop).'],
    [{ solveFor: 'vMin', t: 1000 }, 'Even down to the point where the converter collapses (471 mV), the bank holds up only 26.2 s, less than the target (16.67 min).'],
    [{ solveFor: 'vStart', cCell: 1e-9, t: 1e6 }, 'No charged voltage up to 10 kV holds the load up for the target (11.57 d).'],
    [{ cCell: 0 }, 'Cell capacitance must be more than 0.'],
    [{ esrCell: -1 }, 'Cell ESR (DC) cannot be negative.'],
    [{ ns: 0 }, 'The bank needs at least one cell in series and one string.'],
    [{ fC: 0 }, 'Capacitance kept must be more than 0.'],
    [{ kEsr: 0.5 }, 'ESR growth (0.5) must be at least 1.'],
    [{ iLeak: -1 }, 'Leakage current cannot be negative.'],
    [{ pOut: 0 }, 'Load power must be more than 0.'],
    [{ eta: 0 }, 'Converter efficiency (0 %) must be more than 0 and at most 100 %.'],
    [{ load: 'cc', iLoad: 0 }, 'Load current must be more than 0.'],
    [{ vStart: 0 }, 'Charged voltage must be more than 0.'],
    [{ vMin: -1 }, 'Minimum voltage cannot be negative.'],
    [{ solveFor: 'cCell', t: 0 }, 'Hold-up time must be more than 0.'],
    [{ cCell: NaN }, 'Cell capacitance is not a number.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    });
});

describe('supercap — regressions', () => {
  it('harness: the RTC example switched to constant power asked 2 W from a 30 Ω cell (now the load is carried over)', () => {
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'load');
    const st = ex('rtc');
    st.load = 'cp';
    f.apply('cp', st, st);
    expect(def.compute(st).ok).toBe(true);
  });
  it('a solved hold-up moves to a readable time unit', () => {
    const st = { ...def.defaults(), tUnit: 'd' } as ScState;
    st.t = 22.7;
    def.sync!(st);
    expect(st.tUnit).toBe('s');
    st.t = 3 * 86400;
    def.sync!(st);
    expect(st.tUnit).toBe('d');
  });
});

describe('supercap — review fixes (2026-11-28)', () => {
  it('ESR 0, V_min 0, constant power: the end current is unbounded (was "Infinity A"), the graph stays finite', () => {
    const r = run({ esrCell: 0, vMin: 0 });
    expect(r.ok).toBe(true);
    const x = r.results.find((y) => y.key === 'i1')!;
    expect(x.value).toBeNull();
    expect(x.display).not.toMatch(/Infinity/);
    for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
  });
  it('§5a: solve V_min, switch to constant current and back → the same load and V_min (was 2 → 2.02 W, 2.000 → 1.943 V)', () => {
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'load');
    const st = { ...def.defaults(), solveFor: 'vMin', t: 20 } as ScState;
    const v0 = res(def.compute(st), 'vMin');
    st.vMin = v0;
    st.load = 'cc';
    f.apply('cc', st, st);
    st.vMin = res(def.compute(st), 'vMin');
    st.load = 'cp';
    f.apply('cp', st, st);
    expect(st.pOut).toBe(2);
    expect(res(def.compute(st), 'vMin')).toBeCloseTo(v0, 9);
  });
  it('constant current with the ESR drop above the charged voltage names the ESR', () => {
    expect(run({ solveFor: 'vMin', load: 'cc', iLoad: 60 }).error).toBe('The ESR drop at the load current (6 V) is not below the charged voltage (5 V), so the load stops at once.');
  });
  it('leakage is per cell: parallel strings add it', () => {
    expect((run({ np: 2, iLeak: 1e-3, pOut: 0.01 }).details as any).eLeak).toBeGreaterThan(1.9 * (run({ np: 1, iLeak: 1e-3, pOut: 0.005 }).details as any).eLeak);
  });
});

describe('supercap — fuzz', () => {
  it('300+ random states through runCompute', () => {
    expect(fuzz(def, 330, 41, (st, rnd) => {
      st.vMin = st.vStart * rnd();
    })).toBeGreaterThan(150);
  });
  it('every failure has an explanation; compute is fast', () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const t0 = performance.now();
    for (let n = 0; n < 300; n++) {
      const r: CalcReport = run({ solveFor: (['t', 'cCell', 'vMin', 'vStart'] as const)[n % 4], load: rnd() < 0.5 ? 'cp' : 'cc', esrCell: rnd() * 0.5, pOut: 30 * rnd(), vMin: 5 * rnd(), t: 100 * rnd(), iLeak: rnd() * 1e-3 });
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
    }
    expect((performance.now() - t0) / 300).toBeLessThan(50);
  });
});
