import { describe, expect, it } from 'vitest';
import { def, type LoopState } from '@/calculators/4-20ma-transmitter/def';
import { awgOhmPerM, ne43Zone } from '@/calculators/4-20ma-transmitter/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<LoopState>) => def.compute({ ...def.defaults(), ...p });
const page = (p: Partial<LoopState>) => runCompute(def, { ...def.defaults(), ...p });

describe('4-20ma-transmitter: published values', () => {
  it('TI DAC161S997 data sheet (SNAS621A) Fig. 28: minimum loop supply vs receiver load and wiring length', () => {
    // eq. 22: V_S,min = 9.34 V + R_LOAD × 24 mA + 2 × 0.0755 Ω/m × L × 24 mA; the figure rounds to 0.1 V
    const fig: [number, number, number][] = [[50, 15, 10.6], [50, 150, 11.1], [50, 350, 11.8], [50, 500, 12.4], [50, 700, 13.1], [150, 350, 14.2], [250, 15, 15.4], [250, 500, 17.2], [250, 700, 17.9]];
    for (const [rl, len, v] of fig) {
      const r = run({ solveFor: 'vs', vtxMin: 9.34, iMax: 24e-3, gauge: 'custom', rWire: 0.0755, len, rSense: rl, rBarrier: 0, rOther: 0, vOther: 0 });
      expect(Math.abs(res(r, 'vs') - v), `${rl} Ω, ${len} m`).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  });
  it('AWG from its definition: AWG 24 = 0.0257 Ω/ft (TI quotes 0.026 Ω/ft), AWG 22 = 52.96 Ω/km', () => {
    expect(awgOhmPerM(24) * 0.3048).toBeCloseTo(0.02567, 4);
    expect(awgOhmPerM(22) * 1e3).toBeCloseTo(52.963, 2);
  });
  it('NAMUR NE 43 zones (TI DAC161S997 Fig. 26)', () => {
    expect(ne43Zone(3.5e-3)).toBe('fail-low');
    expect(ne43Zone(3.6e-3)).toBe('fail-low');
    expect(ne43Zone(3.7e-3)).toBe('undefined-low');
    expect(ne43Zone(3.9e-3)).toBe('under');
    expect(ne43Zone(12e-3)).toBe('normal');
    expect(ne43Zone(20.3e-3)).toBe('over');
    expect(ne43Zone(20.8e-3)).toBe('undefined-high');
    expect(ne43Zone(21e-3)).toBe('fail-high');
  });
});

describe('4-20ma-transmitter: Python cross-check', () => {
  it('defaults: 14 mA, R_loop 131.778 Ω, V_tx at 22 mA 21.1009 V, R_max 613.64 Ω', () => {
    const r = run({});
    expect(res(r, 'iLoop')).toBeCloseTo(14e-3, 15);
    expect(res(r, 'rLoop')).toBeCloseTo(100 + 2 * 300 * 0.05296338453797075, 9);
    expect(res(r, 'vTxMax')).toBeCloseTo(24 - 0.022 * (100 + 600 * 0.05296338453797075), 9);
    expect(res(r, 'rLoopMax')).toBeCloseTo(13.5 / 0.022, 9);
  });
  it('barrier example: minimum supply 28.15 V', () => {
    const r = page(def.examples!.find((e) => e.id === 'barrier')!.state);
    expect(res(r, 'vs')).toBeCloseTo(12 + 0.022 * (340 + 250 + 1000 * 0.05296338453797075) + 2, 9);
  });
});

describe('4-20ma-transmitter: solve round trips', () => {
  for (const solveFor of ['pv', 'vs', 'len'] as const)
    it(`${solveFor} → feed back → same answers`, () => {
      const base = { rBarrier: 340, rOther: 30, vOther: 1.2, pvLo: -50, pvHi: 150 };
      const fwd = page({ ...base, solveFor, iLoop: 9.3e-3 });
      expect(fwd.ok).toBe(true);
      const solved = res(fwd, solveFor === 'pv' ? 'pv' : solveFor);
      const back = page({ ...base, solveFor: 'iLoop', [solveFor === 'pv' ? 'pv' : solveFor]: solved, ...(solveFor === 'pv' ? {} : { pv: res(fwd, 'pv') }) });
      if (solveFor === 'pv') expect(res(back, 'iLoop')).toBeCloseTo(9.3e-3, 12);
      // the solved supply or length puts the transmitter exactly at its minimum voltage at I_max
      else expect(res(back, 'vTxMax')).toBeCloseTo(def.defaults().vtxMin, 9);
    });
  it('length and supply solves are consistent with each other', () => {
    const l = res(page({ solveFor: 'len' }), 'len');
    expect(res(page({ solveFor: 'vs', len: l }), 'vs')).toBeCloseTo(24, 9);
  });
});

describe('4-20ma-transmitter: physics, warnings, examples, fuzz', () => {
  it('more cable or a higher alarm current needs more supply', () => {
    expect(res(run({ solveFor: 'vs', len: 1000 }), 'vs')).toBeGreaterThan(res(run({ solveFor: 'vs', len: 100 }), 'vs'));
    expect(res(run({ solveFor: 'vs', iMax: 23e-3 }), 'vs')).toBeGreaterThan(res(run({ solveFor: 'vs', iMax: 20e-3 }), 'vs'));
  });
  it('warnings: not enough voltage, ADC clipping, NE 43 failure, low design current, starved electronics', () => {
    expect(run({ vs: 12, rSense: 250 }).warnings.join(' ')).toMatch(/gets only/);
    expect(run({ vs: 12, rSense: 250 }).status?.text).toBe('NOT ENOUGH VOLTAGE');
    expect(run({ rSense: 250, adcVref: 5 }).warnings.join(' ')).toMatch(/would clip/);
    expect(run({ solveFor: 'pv', iLoop: 3.5e-3 }).warnings.join(' ')).toMatch(/failure/);
    expect(run({ iMax: 18e-3 }).warnings.join(' ')).toMatch(/below the top of the signal range/);
    expect(run({ vs: 12, vReg: 5, rSense: 2000 }).warnings.join(' ')).toMatch(/below its electronics supply/);
    expect(run({}).warnings).toEqual([]);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(e.state) })).ok, e.id).toBe(true);
  });
  it('gauge preset follows the conductor resistance', () => {
    const st = { ...def.defaults(), rWire: 0.1 };
    def.sync!(st);
    expect(st.gauge).toBe('custom');
  });
  it('fuzz: 400 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 400, 2024, (st, rnd) => {
      st.pvLo = -100 + 200 * rnd();
      st.pvHi = st.pvLo + 1 + 500 * rnd();
      st.pv = st.pvLo + (st.pvHi - st.pvLo) * (1.2 * rnd() - 0.1);
      st.iLo = rnd() < 0.7 ? 4e-3 : 5e-3 * rnd();
      st.iHi = st.iLo + 5e-3 + 20e-3 * rnd();
      st.iLoop = 25e-3 * rnd();
      st.vs = 10 + 30 * rnd();
      st.vtxMin = 15 * rnd();
      st.iMax = 20e-3 + 4e-3 * rnd();
      st.len = 3000 * rnd();
      st.rWire = 0.2 * rnd();
      st.rSense = 500 * rnd();
      st.rOther = 200 * rnd();
      st.vOther = 3 * rnd();
      st.rBarrier = rnd() < 0.5 ? 0 : 340;
    });
    expect(ok).toBeGreaterThan(250);
  });
});

describe('4-20ma-transmitter: mode-switch regressions (2026-11-30)', () => {
  it('a 0 Ω sense resistor gives no “Infinity” per LSB', () => {
    expect(JSON.stringify(page({ rSense: 0 }).results)).not.toMatch(/Infinity/);
  });
});

describe('4-20ma-transmitter: review regressions (2026-11-30)', () => {
  it('#5 a typed loop current out of range is worded about the current', () => {
    const r = page({ solveFor: 'pv', iLoop: 60e-3 });
    expect(r.error).toBe('The loop current (60.000 mA) is outside what a current loop carries (0 to 50 mA).');
  });
  it('#6 guaranteed transmitter power is V_tx,min × I_q (10.5 V × 3.6 mA = 37.8 mW)', () => {
    expect(res(run({}), 'pGuar')).toBeCloseTo(0.0378, 12);
  });
  it('#7 a design max between 20 and 21 mA warns about the alarm current', () => {
    expect(run({ iMax: 20.5e-3 }).warnings.join(' ')).toMatch(/upscale alarm/);
  });
  it('#8 0–20 mA: NE 43 does not apply, 0 mA is not a failure', () => {
    const r = run({ iLo: 0, solveFor: 'pv', iLoop: 0 });
    expect(r.warnings.join(' ')).not.toMatch(/failure/);
    expect(r.tables[0].rows.some((x) => /Failure/.test(String(x.name)))).toBe(false);
    expect(r.notes.join(' ')).toMatch(/live-zero 4–20 mA signals only/);
  });
  it('#9 the status also checks the current being evaluated (24 mA, 16.9 V, 250 Ω)', () => {
    const r = run({ solveFor: 'pv', iLoop: 24e-3, vs: 16.9, rSense: 250, adcVref: 6.5 });
    expect(r.status?.text).toBe('NOT ENOUGH VOLTAGE');
    expect(r.warnings.join(' ')).toMatch(/present loop current/);
  });
  it('#10 a supply below the transmitter minimum says so instead of “cut the loop resistance to 0 Ω”', () => {
    const w = run({ vs: 5 }).warnings.join(' ');
    expect(w).toMatch(/not above the transmitter’s minimum voltage/);
    expect(w).not.toMatch(/cut the loop resistance/);
  });
  it('#11 longest cable with no possible length is a §5b error naming the supply', () => {
    const r = page({ solveFor: 'len', vs: 12, rSense: 250 });
    expect(r.error).toBe('The loop supply (12 V) is too low for the transmitter minimum (10.5 V) plus the fixed loads (250 Ω) at 22.000 mA, even with no cable.');
    expect(r.errorDetail!.length).toBeGreaterThan(1);
  });
  it('#12 the part at fault is the supply, the fixed loads or the cable', () => {
    expect(run({ vs: 5 }).details!.fault).toBe('supply');
    expect(run({ vs: 12, rSense: 250 }).details!.fault).toBe('loads');
    expect(run({ vs: 15, len: 3000 }).details!.fault).toBe('cable');
  });
});

describe('4-20ma-transmitter: errors (§5b)', () => {
  const err = (p: Partial<LoopState>, msg: string) => {
    const r = page(p);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  };
  it('every failure path has a short message and an explanation', () => {
    err({ pv: 100 }, 'The process value (100 bar) is far outside the range: the current would be 164.000 mA.');
    err({ solveFor: 'len', rWire: 0 }, 'With zero resistance per conductor, any cable length works.');
    err({ pvHi: 0 }, 'The range high value must differ from the low value (both 0 bar).');
    err({ iHi: 4e-3 }, 'The current at the high value (4.000 mA) must be above the current at the low value (4.000 mA).');
    err({ iMax: 0 }, 'Design max current must be more than 0.');
    err({ iMinTx: 0 }, 'Lowest transmitter current must be more than 0.');
    err({ rSense: -1 }, 'Sense resistor cannot be negative.');
    err({ vs: NaN }, 'Loop supply is not a number.');
  });
});
