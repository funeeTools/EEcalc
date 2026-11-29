import { describe, expect, it } from 'vitest';
import { def } from '@/calculators/5g-nr-link-budget/def';
import { type PathInputs, breakpoint, efficiencyCap, pathLoss, peakRate, shannonEfficiency } from '@/calculators/5g-nr-link-budget/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Record<string, unknown>) => {
  const st = { ...def.defaults(), ...p } as any;
  def.sync!(st);
  return def.compute(st);
};
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const P = (o: Partial<PathInputs>): PathInputs => ({ scenario: 'UMa', los: false, f: 3.5e9, hBS: 25, hUT: 1.5, h: 5, w: 20, ...o });

describe('5G NR link budget — published values', () => {
  it('TR 36.942 V19.0.0 Table A.2 (attenuated Shannon, DL α 0.6 / UL α 0.4, SINR_min −10 dB)', () => {
    // Table A.2 lists bps/Hz to two decimals; the capped Q_m R_max of 256-QAM (7.4) does not bind here
    for (const [snr, dlv, ulv] of [[-10, 0.08, 0.06], [-9, 0.1, 0.07], [6, 1.39, 0.93], [10, 2.08, 1.38], [12, 2.44, 1.63]]) {
      expect(shannonEfficiency(snr, 0.6, 8)).toBeCloseTo(dlv, 2);
      expect(shannonEfficiency(snr, 0.4, 8)).toBeCloseTo(ulv, 2);
    }
    expect(shannonEfficiency(-10.01, 0.6, 8)).toBe(0);
  });

  it('TS 38.306 §4.1.2: 4 layers 256-QAM, 273 RB at 30 kHz, FR1 DL = 2.337 Gbit/s', () => {
    expect(peakRate({ layers: 4, qm: 8, scale: 1, nrb: 273, mu: 1, fr: 'FR1', dl: true }) / 1e9).toBeCloseTo(2.337, 3);
  });

  it('TR 38.901 Table 7.4.1-1: UMa breakpoint and continuity, NLOS ≥ LOS in every scenario', () => {
    const p = P({ los: true });
    expect(breakpoint(p)).toBeCloseTo((4 * 24 * 0.5 * 3.5e9) / 3e8, 9); // 560 m
    const bp = breakpoint(p)!;
    expect(pathLoss(bp * (1 - 1e-9), p)).toBeCloseTo(pathLoss(bp * (1 + 1e-9), p), 6);
    for (const scenario of ['UMa', 'UMi', 'RMa', 'InH'] as const) {
      const hBS = { UMa: 25, UMi: 10, RMa: 35, InH: 3 }[scenario];
      for (const d of [20, 80, 140]) expect(pathLoss(d, P({ scenario, hBS, los: false }))).toBeGreaterThanOrEqual(pathLoss(d, P({ scenario, hBS, los: true })));
    }
    // RMa LOS is continuous at d_BP = 2π h_BS h_UT f_c / c
    const r = P({ scenario: 'RMa', los: true, hBS: 35, f: 700e6 });
    const rb = breakpoint(r)!;
    expect(rb).toBeCloseTo((2 * Math.PI * 35 * 1.5 * 0.7e9) / 3e8, 9);
    // the table evaluates PL1 at d_BP on the right but at d_3D on the left, a small step inherent to the formula
    expect(Math.abs(pathLoss(rb * (1 - 1e-9), r) - pathLoss(rb * (1 + 1e-9), r))).toBeLessThan(0.02);
  });
});

describe('5G NR link budget — independent Python reference', () => {
  it('matches the builder’s TR 38.901 re-implementation (scratchpad R3/py/nr_ref.py)', () => {
    const d = run({});
    expect(res(d, 'pl')).toBeCloseTo(129.915834, 5);
    expect(res(d, 'sinr')).toBeCloseTo(8.445393, 5);
    expect(res(d, 'peak') / 1e9).toBeCloseTo(1.16850, 4);
    expect(res(run(ex('n28-rma')), 'd')).toBeCloseTo(4566.2546, 2);
    expect(res(run(ex('n257-umi')), 'sinr')).toBeCloseTo(30.376297, 5);
    expect(res(run(ex('inh')), 'pl')).toBeCloseTo(92.226958, 5);
  });
});

describe('5G NR link budget — solve, switches, errors', () => {
  it('radius → SINR round trip in every scenario', () => {
    for (const scenario of ['UMa', 'UMi', 'RMa', 'InH'] as const)
      for (const los of ['LOS', 'NLOS']) {
        const base = { scenario, los, hBS: { UMa: 25, UMi: 10, RMa: 35, InH: 3 }[scenario], hUT: scenario === 'InH' ? 1 : 1.5, pGnb: scenario === 'InH' ? 20 : 46 };
        const r = run({ ...base, solveFor: 'd', sinr: 0 });
        expect(r.ok, `${scenario} ${los}`).toBe(true);
        const back = run({ ...base, solveFor: 'sinr', d: res(r, 'd') });
        expect(Math.abs(res(back, 'sinr'))).toBeLessThan(1e-6);
      }
  });

  it('a SCS / bandwidth pair the frequency range lacks snaps to a defined one', () => {
    const st = { ...def.defaults(), f: 28e9, scs: 30, bw: 100 } as any;
    def.sync!(st);
    expect([st.scs, st.bw]).toEqual([60, 100]);
    const st2 = { ...def.defaults(), scs: 480, bw: 100 } as any;
    def.sync!(st2);
    expect([st2.scs, st2.bw]).toEqual([60, 100]); // nearest SCS (in octaves) that has a 100 MHz channel in FR1
    expect(runCompute(def, normalizeState(def, { ...def.defaults(), scs: 960, bw: 2000 })).ok).toBe(true);
  });

  it('each failure path has its own message', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ f: 10e9 }, 'The carrier frequency (10 GHz) is between FR1 and FR2, where NR defines no numerology.'],
      [{ hBS: 1, hUT: 1.5 }, 'The gNB antenna (1 m) must be higher than the UE (1.5 m) in the outdoor scenarios.'],
      [{ solveFor: 'd', sinr: 80 }, 'Even 1 m from the gNB the SINR would be only 60.3 dB, below the target (80 dB).'],
      [{ solveFor: 'd', sinr: -60, pGnb: 80, gGnb: 50 }, 'The SINR stays above the target (−60 dB) beyond 50 km.'],
      [{ pGnb: NaN }, 'gNB transmit power is not a number.'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('validity warnings and limits', () => {
    expect(run({ d: 8000 }).warnings.some((w) => w.includes('outside 10 m–5 km'))).toBe(true);
    expect(run({ hBS: 30 }).warnings.some((w) => w.includes('fitted for'))).toBe(true);
    expect(run({ hUT: 15 }).warnings.some((w) => w.includes('h_E'))).toBe(true);
    expect(run({ scenario: 'RMa', hBS: 35, f: 40e9, scs: 120, bw: 100 }).warnings.some((w) => w.includes('0.5–30 GHz'))).toBe(true);
    expect(run({ scenario: 'InH', hBS: 3, hUT: 1, d: 300 }).warnings.some((w) => w.includes('1–150 m'))).toBe(true);
    const weak = run({ d: 3000 });
    expect(weak.warnings.some((w) => w.includes('below −10 dB'))).toBe(true);
    expect(res(weak, 'rate')).toBe(0);
  });

  it('physics: SINR falls with distance, edge reliability and interference; peak rate is independent of SINR', () => {
    const s = (p: Record<string, unknown>) => res(run(p), 'sinr');
    expect(s({ d: 600 })).toBeLessThan(s({ d: 500 }));
    expect(s({ edge: 95 })).toBeLessThan(s({ edge: 90 }));
    expect(s({ mI: 6 }) - s({ mI: 3 })).toBeCloseTo(-3, 9);
    expect(s({ edge: 50 }) - s({ edge: 90 })).toBeCloseTo(6 * 1.2815516, 4);
    expect(res(run({ d: 600 }), 'peak')).toBe(res(run({}), 'peak'));
  });
});

describe('5G NR link budget — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...e.state })).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 360, 777, (st, rnd) => {
      st.sinr = -10 + 30 * rnd();
      if (rnd() < 0.5) st.f = 0.7e9 + 6e9 * rnd();
      else st.f = 24.5e9 + 46e9 * rnd();
      if (st.hUT >= st.hBS) st.hBS = st.hUT + 5;
    });
    expect(ok).toBeGreaterThan(250);
  });
});

describe('5G NR link budget — review regressions (2026-11-29)', () => {
  it('a target inside the RMa LOS σ_SF step at d_BP is reported, not marked solved', () => {
    const base = { scenario: 'RMa', los: 'LOS', f: 700e6, fUnit: 'MHz', scs: 15, bw: 20, hBS: 35, hUT: 1.5 };
    const bp = breakpoint(P({ scenario: 'RMa', los: true, f: 700e6, hBS: 35 }))!;
    const a = res(run({ ...base, d: bp * (1 - 1e-4) }), 'sinr');
    const b = res(run({ ...base, d: bp * (1 + 1e-4) }), 'sinr');
    expect(a - b).toBeGreaterThan(2);
    const r = run({ ...base, solveFor: 'd', sinr: (a + b) / 2 });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^The target SINR \(.+ dB\) falls in the step at 769\.7 m, where the SINR jumps from/);
    expect(run({ ...base, solveFor: 'd', sinr: a + 0.5 }).ok).toBe(true);
  });

  it('the efficiency ceiling: NR peak Q_m·R_max by default, TR 36.942 Thru_MAX (4.4 DL / 2.0 UL) as an option', () => {
    expect(efficiencyCap('nr', 8, true)).toBeCloseTo((8 * 948) / 1024, 12);
    expect(efficiencyCap('tr36942', 8, true)).toBe(4.4);
    expect(efficiencyCap('tr36942', 8, false)).toBe(2.0);
    const hi = { d: 100, layers: 1 };
    expect(res(run({ ...hi, cap: 'tr36942' }), 'rate')).toBeLessThan(res(run(hi), 'rate'));
    expect(shannonEfficiency(40, 0.6, efficiencyCap('tr36942', 8, true))).toBe(4.4);
  });

  it('a UE at or below h_E = 1 m in UMa / UMi gets the specific breakpoint warning', () => {
    expect(run({ hUT: 1 }).warnings.some((w) => w.includes('d′_BP is 0'))).toBe(true);
    expect(run({}).warnings.some((w) => w.includes('d′_BP is 0'))).toBe(false);
  });

  it('FR2 → FR1 → FR2 restores the FR2 numerology; targets print rounded', () => {
    const st = { ...def.defaults(), f: 28e9, scs: 120, bw: 400 } as any;
    def.sync!(st);
    expect([st.scs, st.bw]).toEqual([120, 400]);
    st.f = 3.5e9;
    def.sync!(st);
    expect([st.scs, st.bw]).toEqual([30, 100]);
    st.f = 28e9;
    def.sync!(st);
    expect([st.scs, st.bw]).toEqual([120, 400]);
    expect(run({ solveFor: 'd', sinr: 80.123456 }).error).toMatch(/below the target \(80\.12 dB\)\.$/);
  });
});

