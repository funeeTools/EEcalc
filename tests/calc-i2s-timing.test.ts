import { describe, expect, it } from 'vitest';
import { def, type I2sState } from '@/calculators/i2s-timing/def';
import { divider, msbOffset, sckOf, slotBitLabel } from '@/calculators/i2s-timing/model';
import { runCompute } from '@/core/calc/page';
import { findField } from '@/core/calc/fields';
import type { SelectField } from '@/core/form/form';
import { fuzz, res } from './fuzz-gen3';

const n = 1e-9;
const run = (p: Partial<I2sState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => ({ ...def.defaults(), ...structuredClone(def.examples!.find((e) => e.id === id)!.state) }) as I2sState;
const custom = { txDev: 'custom' as const, rxDev: 'custom' as const };

describe('I²S timing — published values', () => {
  it('NXP UM11732 Tables 1–2 (2.5 MHz, T = 400 ns): t_dtr 300 < 0.8T = 320, t_sr 60 < 0.2T = 72, HIGH/LOW > 0.35T = 140', () => {
    const r = runCompute(def, ex('um11732') as any);
    expect(r.ok).toBe(true);
    expect(res(r, 'sck')).toBeCloseTo(2.5e6, 6);
    expect(res(r, 'specTdtr')).toBeCloseTo(0.75, 12);
    expect(res(r, 'specTsr')).toBeCloseTo(0.15, 12);
    expect(res(r, 'specPulse')).toBe(0.5);
    // with matched SCK and SD traces the margins are what the tables leave: 400 − 300 − 60 = 40 ns, hold 100 ns
    expect(res(r, 'setup')).toBeCloseTo(40e-9, 18);
    expect(res(r, 'hold')).toBeCloseTo(100e-9, 18);
    expect(r.notes.join(' ')).not.toMatch(/Outside the I²S/);
  });
  it('UM11732 §3: MSB one SCK after WS in I²S; SCK = f_s × slot × channels; 12.288 MHz / 48 kHz stereo 32-bit = 4', () => {
    expect(msbOffset('i2s', 32, 24)).toBe(1);
    expect(msbOffset('lj', 32, 24)).toBe(0);
    expect(msbOffset('rj', 32, 24)).toBe(8);
    expect(sckOf(48e3, 32, 2)).toBe(3.072e6);
    expect(divider(12.288e6, 3.072e6, 32, 2)).toEqual({ n: 4, sck: 3.072e6, fs: 48e3, err: 0 });
  });
  it('Python reference: PCM1808 → PCM5242 default margins and the highest rate at MCLK 24.576 MHz', () => {
    const r = run({});
    expect(res(r, 'setup')).toBeCloseTo(1.1424041666666657e-7, 18);
    expect(res(r, 'hold')).toBeCloseTo(1.4528041666666682e-7, 18);
    const st = ex('fsmax');
    runCompute(def, st as any);
    // PCM1808 needs 1.5 MCLK periods high and low → SCK ≤ 8.192 MHz = MCLK/3; the even divider 4 gives 96 kHz
    expect(st.fs).toBeCloseTo(96000, 6);
  });
});

describe('I²S timing — solve round trips', () => {
  it('fs → analysis at that rate: SCK is MCLK / an even divider, inside the timing limit; solving again gives the same rate', () => {
    for (const p of [{ mclk: 49.152e6, ...custom, tpwTx: 5 * n }, { ...custom, ref: 'rise' as const, tdMax: 30 * n, tdMin: 10 * n, tpwTx: 5 * n, tpwRx: 5 * n, fRx: null, mclk: 1e8 }]) {
      const st: I2sState = { ...def.defaults(), solveFor: 'fs', ...p };
      runCompute(def, st as any);
      const fs = st.fs;
      st.solveFor = 'margin';
      const r = runCompute(def, st as any);
      expect(r.ok).toBe(true);
      const nDiv = st.mclk / (fs * 64);
      expect(Math.abs(nDiv - Math.round(nDiv))).toBeLessThan(1e-9);
      expect(Math.round(nDiv) === 1 || Math.round(nDiv) % 2 === 0).toBe(true);
      expect(fs).toBeLessThanOrEqual(res(r, 'fsMax') * (1 + 1e-12));
      expect(res(r, 'setup')).toBeGreaterThanOrEqual(0);
      st.solveFor = 'fs';
      runCompute(def, st as any);
      expect(Math.abs(st.fs / fs - 1)).toBeLessThan(1e-12);
    }
  });
});

describe('I²S timing — errors', () => {
  const err = (p: Partial<I2sState>) => run(p).error;
  it('each failure has its message', () => {
    expect(err({ word: 32, slot: 24 })).toBe('Data word (32 bits) cannot be longer than the slot (24 bits).');
    expect(err({ ...custom, tdMax: -20 * n, tdMin: -10 * n })).toBe('Data delay max (−20 ns) cannot be less than the minimum (−10 ns).');
    expect(err({ mclk: 1e6 })).toBe('Master clock (1 MHz) is slower than the bit clock it must give (3.072 MHz).');
    const z = { ...custom, tdMax: 0, tdMin: 0, tSu: 0, tH: 0, tpwTx: 0, tpwRx: 0, fRx: null, lenCkTx: 0, lenCkRx: 0, lenSd: 0, solveFor: 'fs' as const };
    expect(err({ ...z, ref: 'rise', tH: 5 * n })).toBe('No sample rate meets the receiver’s hold time with these delays.');
    expect(err({ ...z, tpwRx: 5e-3 })).toBe('The timing only allows a sample rate of 1.563 Hz, below the 100 Hz this page accepts.');
    expect(err({ ...z, mclk: 1e9, slot: 4, word: 4 })).toBe('MCLK and the timing allow a sample rate above 100 MHz (125 MHz).');
    expect(err({ format: 'x' as any })).toBe('Unknown format "x".');
    expect(err({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    expect(run({ word: 32, slot: 24 }).errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
});

describe('I²S timing — warnings, notes and physics', () => {
  it('each warning fires', () => {
    const w = (p: Partial<I2sState>) => run(p).warnings.join(' ');
    expect(w({ ...custom, tdMax: 200 * n, fs: 192e3, mclk: 24.576e6 })).toMatch(/SD arrives .* too late/);
    expect(w({ ...custom, tH: 200 * n })).toMatch(/SD changes .* before the receiver’s hold time ends/);
    expect(w({ mclk: 3.072e6 })).toMatch(/shorter than the 488 ns the transmitter needs \(1\.5 MCLK periods\)/);
    expect(w({ ...custom, tpwRx: 200 * n })).toMatch(/shorter than the 200 ns the receiver needs/);
    expect(w({ ...custom, fRx: 1e6 })).toMatch(/above the receiver’s maximum of 1 MHz/);
    expect(run(ex('cd441')).warnings.join(' ')).toMatch(/does not divide evenly into SCK: dividing by 4 gives f_s = 48 kHz/);
    expect(run({}).notes.join(' ')).toMatch(/Outside the I²S specification’s ratios .*receiver hold above 0/);
    expect(run({ slot: 24 }).notes.join(' ')).toMatch(/BCK = 64 f_s only/);
  });
  it('physics: more SCK skew towards the transmitter costs setup and adds hold; TDM raises SCK', () => {
    const a = run({ role: 'rx', lenCkTx: 0.05 });
    const b = run({ role: 'rx', lenCkTx: 0.5 });
    expect(res(b, 'setup')).toBeLessThan(res(a, 'setup'));
    expect(res(b, 'hold')).toBeGreaterThan(res(a, 'hold'));
    expect(res(run(ex('tdm8')), 'sck')).toBeCloseTo(12.288e6, 3);
  });
  it('presets fill the device values; editing one switches to Custom', () => {
    const st = def.defaults();
    const sel = (key: string, v: string) => {
      (st as any)[key] = v;
      (findField(def.fields, key)!.field as SelectField).apply?.(v, st, st);
      return runCompute(def, st as any);
    };
    expect(sel('txDev', 'pcm1808c').ok).toBe(true);
    expect(st.role).toBe('tx');
    expect(st.tdMax).toBe(20e-9);
    expect(sel('txDev', 'pcm1808t').ok).toBe(true);
    expect(st.role).toBe('ext');
    st.tdMax = 30e-9;
    runCompute(def, st as any);
    expect(st.txDev).toBe('custom');
    expect(sel('rxDev', 'nxp').ok).toBe(true);
    expect(st.tSu).toBe(60e-9);
  });
});

describe('I²S timing — review regressions (0.1.1)', () => {
  it('◎ sample rate with the PCM1808 as controller: MCLK caps SCK (192 kHz at 64 f_s), no error', () => {
    const st = def.defaults();
    (findField(def.fields, 'txDev')!.field as SelectField).apply?.('pcm1808c', st, st);
    st.txDev = 'pcm1808c';
    st.solveFor = 'fs';
    const r = runCompute(def, st as any);
    expect(r.ok).toBe(true);
    expect(st.fs).toBeCloseTo(192000, 6);
    expect(r.results.find((x) => x.key === 'fs')!.note).toMatch(/MCLK/);
    // no timing limit at all: MCLK is the answer too
    expect(run({ ...custom, solveFor: 'fs', tdMax: 0, tdMin: 0, tSu: 0, tH: 0, tpwTx: 0, tpwRx: 0, fRx: null, lenCkTx: 0, lenCkRx: 0, lenSd: 0 }).ok).toBe(true);
  });
  it('right-justified: the bit before the WS edge is the previous LSB; I²S and LJ unchanged', () => {
    expect([-1, 0, 1].map((j) => slotBitLabel('rj', 32, 24, j))).toEqual(['LSB', '0', '0']);
    expect([-1, 0, 1, 2].map((j) => slotBitLabel('rj', 24, 24, j))).toEqual(['LSB', 'MSB', 'MSB−1', 'MSB−2']);
    expect([0, 1, 2].map((j) => slotBitLabel('i2s', 32, 32, j))).toEqual(['LSB', 'MSB', 'MSB−1']);
    expect([0, 1, 2].map((j) => slotBitLabel('i2s', 32, 24, j))).toEqual(['0', 'MSB', 'MSB−1']);
    expect([-1, 0].map((j) => slotBitLabel('lj', 32, 32, j))).toEqual(['LSB', 'MSB']);
  });
  it('odd MCLK divider and falling-edge hold get their notes', () => {
    expect(run({ mclk: 9.216e6 }).notes.join(' ')).toMatch(/MCLK \/ 3 is an odd divider/);
    expect(run({ ...custom, tH: 200 * n }).warnings.join(' ')).toMatch(/Lower SCK/);
  });
});

describe('I²S timing — examples and fuzz', () => {
  it('examples compute; the first is the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(e.state) } as any).ok, e.id).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 9, (st, rnd) => {
      if (rnd() < 0.7) st.fs = [8e3, 44.1e3, 48e3, 96e3, 192e3][Math.floor(rnd() * 5)];
      if (rnd() < 0.7) st.mclk = [12.288e6, 24.576e6, 49.152e6][Math.floor(rnd() * 3)];
      st.word = Math.min(st.word, st.slot);
      for (const k of ['tdMax', 'tdMin', 'tSu', 'tH', 'tpwTx', 'tpwRx']) st[k] = (rnd() - 0.1) * 50e-9;
      st.tpwTx = Math.abs(st.tpwTx);
      st.tpwRx = Math.abs(st.tpwRx);
      if (st.tdMax < st.tdMin) [st.tdMax, st.tdMin] = [st.tdMin, st.tdMax];
      for (const k of ['lenCkTx', 'lenCkRx', 'lenSd']) st[k] = rnd() * 0.3;
    });
    expect(ok).toBeGreaterThan(150);
  });
});
