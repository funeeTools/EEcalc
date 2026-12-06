import { describe, expect, it } from 'vitest';
import { def, type TwrState } from '@/calculators/trace-width-resistance/def';
import { MIL, OZ, analyse, ipcArea, ipcCurrent, ipcRise, otherLayerWidth } from '@/calculators/trace-width-resistance/model';
import { hjFactor, skinDepth } from '@/calculators/skin-effect/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<TwrState>) => def.compute({ ...def.defaults(), ...p } as TwrState);
const det = (r: CalcReport) => r.details as any;

describe('trace width & resistance — published values', () => {
  it('IEC 60028: 1 m of 1 mm² annealed copper at 20 °C is 1/58 Ω = 17.241 mΩ', () => {
    const r = run({ solveFor: 'dT', w: 1e-3, t: 1e-3, len: 1, i: 1e-3, tcMode: 'fixed', tc: 20 });
    expect(res(r, 'r')).toBeCloseTo(0.017241379, 8);
    expect(res(r, 'rdc20')).toBeCloseTo(1 / 58, 12);
  });
  it('IEC 60028 tempco: +0.393 %/°C, so copper at 85 °C has 1.2555 × its 20 °C resistance', () => {
    const r = run({ solveFor: 'dT', tcMode: 'fixed', tc: 85, i: 1e-3 });
    expect(res(r, 'r') / res(r, 'rdc20')).toBeCloseTo(1.25545, 12);
  });
  it('Bogatin, Signal and Power Integrity ch. 9: 1 oz copper has a sheet resistance of about 0.5 mΩ/square', () => {
    const r = run({ solveFor: 'dT', i: 1e-3, tcMode: 'fixed', tc: 25 });
    expect(res(r, 'sheet')).toBeGreaterThan(0.49e-3);
    expect(res(r, 'sheet')).toBeLessThan(0.51e-3);
  });
  it('Ramo, Whinnery & Van Duzer §3.16: copper skin depth is 66 µm at 1 MHz and 2.09 µm at 1 GHz', () => {
    const r = run({ solveFor: 'dT', f: 1e6, tcMode: 'fixed', tc: 20 });
    expect(res(r, 'delta')).toBeCloseTo(66.09e-6, 8);
    expect(skinDepth(1 / 58e6, 1e9)).toBeCloseTo(2.090e-6, 9);
  });
  it('IPC-2221 fit, closed form: 3 A, 10 °C, outer, 1 oz needs 74.16 mil² = 54.15 mil (user regression point)', () => {
    const r = run({});
    expect(r.ok).toBe(true);
    expect(res(r, 'w') / MIL).toBeCloseTo(54.145, 2);
    expect(ipcArea('external', 3, 10) / (MIL * MIL)).toBeCloseTo(74.1616, 3);
  });
  it('IPC-2221: the inner-layer chart is the outer chart at half the current, so an inner trace needs 2^(1/0.725) = 2.60× the width', () => {
    expect(ipcCurrent('internal', 20, 1e-8) / ipcCurrent('external', 20, 1e-8)).toBeCloseTo(0.5, 12);
    expect(otherLayerWidth('external', 1e-3) / 1e-3).toBeCloseTo(2 ** (1 / 0.725), 12);
    const outer = res(run({ solveFor: 'w' }), 'w');
    const inner = res(run({ solveFor: 'w', stack: 'inner-plane' }), 'w');
    expect(inner / outer).toBeCloseTo(2 ** (1 / 0.725), 9);
  });
  it('Hammerstad–Jensen: K = 1 + (2/π)·atan(1.4) = 1.6051 when the roughness equals the skin depth', () => {
    expect(hjFactor(1e-6, 1e-6)).toBeCloseTo(1 + (2 / Math.PI) * Math.atan(1.4), 14);
    expect(hjFactor(1e-3, 1e-6)).toBeCloseTo(2, 6);
  });
});

describe('trace width & resistance — independent Python reference (bisection, written from the sources)', () => {
  it('default: W = 1.37528 mm, R = 19.0797 mΩ, ΔV = 57.239 mV', () => {
    const r = run({});
    expect(res(r, 'w')).toBeCloseTo(0.0013752838362969307, 15);
    expect(res(r, 'r')).toBeCloseTo(0.01907966292840965, 12);
    expect(res(r, 'v')).toBeCloseTo(0.05723898878522894, 12);
  });
  it('current-sense trace: 10 mΩ over 30 mm at 2 A needs W = 1.53536 mm (copper at 28.32 °C)', () => {
    const r = run({ solveFor: 'wR', i: 2, r: 0.01, len: 0.03 });
    expect(res(r, 'w')).toBeCloseTo(0.0015353601942774285, 13);
    expect(det(r).tc).toBeCloseTo(28.318957355121192, 8);
  });
  it('5 GHz stripline, rough ½ oz: R = 5.67933 Ω, rise 1.62612 °C', () => {
    const r = run({ solveFor: 'dT', stack: 'inner-both', w: 0.15e-3, t: 0.5 * OZ, i: 0.02, len: 0.05, f: 5e9, rough: 1.5e-6 });
    expect(res(r, 'r')).toBeCloseTo(5.67932642650088, 8);
    expect(res(r, 'dT')).toBeCloseTo(1.6261166061637553, 8);
  });
  it('buck switch node at 2 MHz, copper entered at 70 °C: R = 4.03725 mΩ; with T_A 60 °C + rise: 3.98711 mΩ', () => {
    const b = { solveFor: 'dT' as const, w: 2e-3, t: 2 * OZ, i: 3, len: 0.02, f: 2e6, rough: 1e-6 };
    expect(res(run({ ...b, tcMode: 'fixed', tc: 70 }), 'r')).toBeCloseTo(0.004037247220267526, 12);
    const r = run({ ...b, ta: 60 });
    expect(res(r, 'r')).toBeCloseTo(0.003987113463219175, 12);
    expect(res(r, 'dT')).toBeCloseTo(2.4805434183098924, 8);
  });
});

describe('trace width & resistance — solve round trips', () => {
  const starts: Partial<TwrState>[] = [
    {},
    { stack: 'inner-free', f: 3e6, rough: 2e-6, w: 0.4e-3, t: 2 * OZ, i: 2.5, ta: 50 },
    { stack: 'outer-free', f: 50e6, tcMode: 'fixed', tc: 80, w: 3e-3, i: 7 },
    { stack: 'inner-both', f: 1e9, rough: 0.5e-6, w: 0.1e-3, t: 0.5 * OZ, i: 0.3 },
  ];
  for (const [n, p] of starts.entries())
    it(`start ${n}: every solve option gives back the analysed state to 1e-6`, () => {
      const st: any = { ...def.defaults(), ...p, solveFor: 'dT' };
      const a = runCompute(def, st);
      expect(a.ok).toBe(true);
      for (const o of def.solve!.options) {
        const s2 = structuredClone(st);
        s2.solveFor = o.key;
        const r = runCompute(def, s2);
        expect(r.ok, o.key).toBe(true);
        for (const k of ['w', 'i', 'len', 'dT', 'r', 'v', 'tc']) expect(Math.abs(s2[k] - st[k]) / Math.abs(st[k]), `${o.key}: ${k}`).toBeLessThan(1e-6);
      }
    });
});

describe('trace width & resistance — physics sanity', () => {
  it('rise grows with current and falls with width; R falls with width; DC equals the low-frequency limit', () => {
    const p = { layer: 'external' as const, ret: 'one' as const, w: 1e-3, t: OZ, len: 0.05, i: 3, ta: 25, tcFixed: null, f: 0, rough: 0, rho20: 1 / 58e6, alpha: 0.00393 };
    expect(analyse({ ...p, i: 4 }).rise).toBeGreaterThan(analyse(p).rise);
    expect(analyse({ ...p, w: 2e-3 }).rise).toBeLessThan(analyse(p).rise);
    expect(analyse({ ...p, w: 2e-3 }).r).toBeLessThan(analyse(p).r);
    expect(analyse({ ...p, f: 1 }).r).toBeCloseTo(analyse(p).r, 15);
    expect(ipcRise('external', ipcCurrent('external', 37, 5e-8), 5e-8)).toBeCloseTo(37, 10);
  });
  it('high frequency: R_ac/R_dc tends to T/δ (one plane), T/2δ (two planes) and the perimeter ratio (no plane)', () => {
    const base = { solveFor: 'dT' as const, w: 1e-3, t: 2 * OZ, f: 1e9, i: 0.01, tcMode: 'fixed' as const, tc: 20 };
    const d = skinDepth(1 / 58e6, 1e9);
    expect(res(run({ ...base, stack: 'outer-plane' }), 'ratio')).toBeCloseTo((2 * OZ) / d, 9);
    expect(res(run({ ...base, stack: 'inner-both' }), 'ratio')).toBeCloseTo((2 * OZ) / (2 * d), 9);
    const ring = 1e-3 * 2 * OZ - (1e-3 - 2 * d) * (2 * OZ - 2 * d);
    expect(res(run({ ...base, stack: 'outer-free' }), 'ratio')).toBeCloseTo((1e-3 * 2 * OZ) / ring, 9);
  });
  it('AC heats more: the loss-equivalent current I·√(R_ac/R_dc) sets the rise', () => {
    const dc = run({ solveFor: 'dT', f: 0 });
    const ac = run({ solveFor: 'dT', f: 20e6 });
    expect(res(ac, 'dT')).toBeGreaterThan(res(dc, 'dT'));
    expect(det(ac).iEq).toBeCloseTo(3 * Math.sqrt(det(ac).ratio), 12);
    expect(det(ac).rise).toBeCloseTo(ipcRise('external', det(ac).iEq, det(ac).area), 9);
  });
  it('zero length: no resistance, drop or loss, and the heating is unchanged', () => {
    const r = run({ solveFor: 'dT', len: 0 });
    expect(r.ok).toBe(true);
    expect(res(r, 'r')).toBe(0);
    expect(res(r, 'p')).toBe(0);
    expect(res(r, 'dT')).toBeCloseTo(res(run({ solveFor: 'dT' }), 'dT'), 12);
  });
});

describe('trace width & resistance — warnings', () => {
  const has = (r: CalcReport, re: RegExp) => r.warnings.some((w) => re.test(w)) || r.notes.some((w) => re.test(w));
  it('chart span, hot laminate, fine line, roughness saturation, narrow AC trace, cold copper, entered temperature', () => {
    const big = run({ solveFor: 'w', i: 40, dT: 30, t: OZ, ta: 40 });
    expect(has(big, /Outside the IPC-2221 chart span: current 40 A/)).toBe(true);
    expect(has(big, /width .* mil \(charts: up to 400 mil\)/)).toBe(true);
    expect(has(run({ solveFor: 'w', dT: 5 }), /rise 5 °C \(charts: 10–100 °C\)/)).toBe(true);
    expect(has(run({ solveFor: 'dT', w: 0.3e-3 }), /beyond the IPC charts/)).toBe(true);
    expect(has(run({ solveFor: 'w', dT: 90 }), /above about 105 °C/)).toBe(true);
    expect(has(run({ solveFor: 'dT', w: 0.08e-3, i: 0.1 }), /below 0\.1 mm \(4 mil\)/)).toBe(true);
    expect(has(run({ solveFor: 'dT', f: 10e9, rough: 3e-6, i: 0.1 }), /near its saturation at 2/)).toBe(true);
    expect(has(run({ solveFor: 'dT', f: 100e6, w: 20e-6, i: 0.01, stack: 'outer-free' }), /skin depths wide/)).toBe(true);
    expect(has(run({ solveFor: 'dT', ta: -80 }), /outside −50 to \+300 °C/)).toBe(true);
    expect(has(run({ solveFor: 'dT', tcMode: 'fixed', tc: 25 }), /The IPC estimate puts the copper at/)).toBe(true);
  });
});

describe('trace width & resistance — errors (§5b)', () => {
  const err = (p: Partial<TwrState> | Record<string, unknown>) => run(p as Partial<TwrState>).error;
  it('input errors', () => {
    expect(err({ w: NaN })).toBe('Trace width is not a number.');
    expect(err({ solveFor: 'x' })).toBe('Unknown solve-for choice “x”.');
    expect(err({ stack: 'x' })).toBe('Unknown layer choice “x”.');
    expect(err({ tcMode: 'x' })).toBe('Unknown copper-temperature mode “x”.');
    expect(err({ t: 0 })).toBe('Copper thickness must be more than 0.');
    expect(err({ rho20: 0 })).toBe('Resistivity at 20 °C must be more than 0.');
    expect(err({ alpha: -1e-3 })).toBe('Tempco at 20 °C cannot be negative.');
    expect(err({ len: -1 })).toBe('Trace length cannot be negative.');
    expect(err({ f: -1 })).toBe('Frequency cannot be negative.');
    expect(err({ rough: -1e-6 })).toBe('Copper roughness cannot be negative.');
    expect(err({ solveFor: 'dT', i: 0 })).toBe('Current must be more than 0.');
    expect(err({ solveFor: 'dT', w: 0 })).toBe('Trace width must be more than 0.');
    expect(err({ solveFor: 'w', dT: 0 })).toBe('The temperature rise must be more than 0 when it sets the design.');
    expect(err({ solveFor: 'wR', r: 0 })).toBe('The resistance limit must be more than 0.');
    expect(err({ solveFor: 'lenV', v: 0 })).toBe('The voltage-drop limit must be more than 0.');
    expect(err({ solveFor: 'wV', len: 0 })).toBe('Trace length must be more than 0 when a resistance or drop limit sets the width.');
    expect(err({ ta: -100, alpha: 0.01 })).toBe('The ambient temperature (−100 °C) is below −80 °C, where the linear resistivity law reaches zero.');
    expect(err({ tcMode: 'fixed', tc: -100, alpha: 0.01 })).toBe('The copper temperature (−100 °C) is below −80 °C, where the linear resistivity law reaches zero.');
  });
  it('no-solution outcomes name the limit', () => {
    expect(err({ solveFor: 'w', i: 1e5, dT: 1 })).toBe('The current (100 kA) would need a trace wider than 1 m to stay within a 1 °C rise.');
    expect(err({ solveFor: 'w', i: 1e-5, dT: 100 })).toBe('Heating does not limit the width: even a 1 µm trace stays within a 100 °C rise at 10 µA.');
    expect(err({ solveFor: 'i', w: 1, t: 1e-3, dT: 1e5 })).toBe('The temperature rise limit (100000 °C) is above 500 °C.');
    expect(err({ solveFor: 'i', w: 1e-6, t: 1e-6, dT: 1e-9 })).toBe('Even 1 µA heats this trace by more than 0.000000001 °C.');
    expect(err({ solveFor: 'wR', r: 1e-9, len: 1 })).toBe('Even a 1 m wide trace exceeds the resistance limit (1 nΩ) over 1 m.');
    expect(err({ solveFor: 'wR', r: 1e3, len: 1e-3, i: 1e-6 })).toBe('The resistance does not set the width: even a 1 µm trace stays within the resistance limit (1 kΩ).');
    expect(err({ solveFor: 'wV', v: 1e-9 })).toBe('Even a 1 m wide trace exceeds the drop limit (1 nV) over 50 mm.');
    expect(err({ solveFor: 'lenR', r: 1e-12 })).toBe('The resistance limit (1 pΩ) is reached within 1 µm of trace.');
    expect(err({ solveFor: 'lenV', v: 1e3 })).toBe('The trace could be longer than 100 m before reaching the drop limit (1 kV).');
    expect(err({ solveFor: 'dT', i: 100, w: 0.1e-3 })).toBe('The trace would heat up by more than 500 °C: 100 A is far too much current for a 100 µm wide trace.');
    for (const p of [{ solveFor: 'w', i: 1e5, dT: 1 }, { solveFor: 'lenV', v: 1e3 }]) expect(run(p as any).errorDetail!.length).toBeGreaterThan(1);
  });
});

describe('trace width & resistance — review regressions (2026-12-05)', () => {
  it('copper temperature entered: a rise over 500 °C no longer refuses R, ΔV and P (fail tone + warning)', () => {
    const r = runCompute(def, { ...def.defaults(), solveFor: 'dT', tcMode: 'fixed', tc: 25, i: 5, w: 0.1e-3 } as any);
    expect(r.ok).toBe(true);
    expect(res(r, 'dT')).toBeGreaterThan(500);
    expect(r.results.find((x) => x.key === 'dT')!.tone).toBe('fail');
    expect(res(r, 'r')).toBeGreaterThan(0);
    expect(r.warnings.join(' ')).toMatch(/it would fuse/);
    expect(run({ solveFor: 'dT', i: 5, w: 0.1e-3 }).ok).toBe(false);
    expect(run({ solveFor: 'w', dT: 600 }).error).toBe('The temperature rise limit (600 °C) is above 500 °C.');
  });
  it('◎ on R or ΔV after ℓ = 0 reseeds the limit and solves the length instead of a red error', () => {
    for (const key of ['r', 'v']) {
      const st: any = { ...def.defaults(), solveFor: 'dT', len: 0 };
      runCompute(def, st);
      expect(st[key]).toBe(0);
      const f = (def.fields[2] as any).fields.find((x: any) => x.key === key);
      f.onUnsolve(st, st);
      expect(st.solveFor).toBe(key === 'r' ? 'lenR' : 'lenV');
      expect(runCompute(def, st).ok).toBe(true);
    }
  });
});

describe('trace width & resistance — examples, units and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('a solved length in mil moves to a readable imperial unit (no 2.5 million mil)', () => {
    const st: any = { ...def.defaults(), solveFor: 'lenV', v: 10, lenUnit: 'mil' };
    const r = runCompute(def, st);
    expect(r.ok).toBe(true);
    expect(st.lenUnit).toBe('ft');
    expect(st.len / 0.3048).toBeGreaterThan(1);
  });
  it('the copper-weight preset follows the thickness', () => {
    const st: any = { ...def.defaults(), t: 2 * OZ };
    def.sync!(st);
    expect(st.copper).toBe('2');
    st.t = 50e-6;
    def.sync!(st);
    expect(st.copper).toBe('custom');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 11, (st, rnd) => {
      st.len = 10 ** (-4 + 3.5 * rnd());
      st.i = 10 ** (-3 + 4 * rnd());
      st.w = 10 ** (-5 + 3 * rnd());
      st.dT = 10 ** (-1 + 2.5 * rnd());
      st.r = 10 ** (-5 + 5 * rnd());
      st.v = 10 ** (-5 + 4 * rnd());
      st.tc = st.ta + 40 * rnd();
    });
    expect(ok).toBeGreaterThan(200);
    const r = rng(5);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
  it('computes well under 50 ms (AC width solve)', () => {
    const t0 = performance.now();
    for (let k = 0; k < 10; k++) run({ solveFor: 'wV', stack: 'inner-free', f: 30e6, rough: 1e-6 });
    expect((performance.now() - t0) / 10).toBeLessThan(50);
  });
});
