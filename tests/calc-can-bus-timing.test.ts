import { describe, expect, it } from 'vitest';
import { def, type CanState } from '@/calculators/can-bus-timing/def';
import { dfClassic, dfFd } from '@/calculators/can-bus-timing/model';
import { runCompute } from '@/core/calc/page';
import { findField } from '@/core/calc/fields';
import type { SelectField } from '@/core/form/form';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<CanState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => ({ ...def.defaults(), ...structuredClone(def.examples!.find((e) => e.id === id)!.state) }) as CanState;

describe('CAN bit timing — published values', () => {
  it('Bosch (Hartwich & Bassemir 1999) §4: Prop_Seg 1, PS1 = PS2 = SJW = 4 gives the largest tolerance, 1.58 %, usable to 125 kbit/s over 40 m', () => {
    const { c1, c2 } = dfClassic(4, 4, 4, 10);
    expect(Math.min(c1, c2)).toBeCloseTo(4 / 252, 12);
    expect(+(Math.min(c1, c2) * 100).toFixed(2)).toBe(1.59);
    const r = run(ex('bosch-max'));
    expect(r.ok).toBe(true);
    expect(res(r, 'rate')).toBe(125e3);
    expect(res(r, 'df')).toBeCloseTo(4 / 252, 12);
    // Prop_Seg = 1 tq = 0.8 µs covers 2 × (200 ns node delay + 40 m × 5 ns/m)
    expect(res(r, 'lMax')).toBeCloseTo(40, 9);
  });
  it('Microchip DS70005629C §14.6.3.8: CAN FD 500 kbit/s / 2 Mbit/s at 80 MHz, 80 % → BRP 1, 1+127+32, SJW 32; data 1+31+8, SJW 8; 0.78 %', () => {
    const st = ex('mchp-fd');
    const r = runCompute(def, st as any);
    expect(r.ok).toBe(true);
    expect([st.brp, st.tseg1, st.tseg2, st.sjw]).toEqual([1, 127, 32, 32]);
    expect([st.dbrp, st.dtseg1, st.dtseg2, st.dsjw]).toEqual([1, 31, 8, 8]);
    expect(res(r, 'df')).toBeCloseTo(0.0078125, 12);
    expect(+(res(r, 'df') * 100).toFixed(2)).toBe(0.78);
    // eq. 14-9: T_PROP = 2·(255 ns + 40 m × 5 ns/m) = 910 ns
    expect(res(r, 'tProp')).toBeCloseTo(910e-9, 15);
    // the same five conditions straight from eq. 14-12…14-16 with Microchip's own split (NPRSEG 95 → PHSEG1 32)
    expect(Math.min(...dfFd({ brp: 1, nbt: 160, ps1: 32, ps2: 32, sjw: 32 }, { brp: 1, nbt: 40, ps1: 31, ps2: 8, sjw: 8 }))).toBeCloseTo(0.0078125, 12);
  });
  it('Python reference (independent implementation)', () => {
    let r = run(ex('mcp-500k'));
    expect(res(r, 'df')).toBeCloseTo(0.0048543689320388345, 14);
    expect(res(r, 'lMax')).toBeCloseTo(48.99999999999999, 9);
    const fdA = { proto: 'fd' as const, ctl: 'fd' as const, solveFor: 'rate' as const, fclk: 40e6, len: 20, tLoop: 190e-9, tExtra: 60e-9 };
    r = run({ ...fdA, brp: 1, tseg1: 31, tseg2: 8, sjw: 3, dbrp: 1, dtseg1: 5, dtseg2: 2, dsjw: 2 });
    expect(res(r, 'df')).toBeCloseTo(0.0029296875, 14);
    expect(res(r, 'lMax')).toBeCloseTo(20, 9);
    r = run({ ...fdA, fclk: 80e6, len: 10, brp: 2, tseg1: 63, tseg2: 16, sjw: 16, dbrp: 1, dtseg1: 15, dtseg2: 4, dsjw: 4 });
    expect(res(r, 'df')).toBeCloseTo(0.004032258064516129, 14);
    expect(res(r, 'lMax')).toBeCloseTo(67.5, 9);
    expect(res(r, 'drate')).toBe(4e6);
  });
});

describe('CAN bit timing — solve round trips', () => {
  it('design → analyse the written registers → the target rate and sample point', () => {
    for (const id of ['mcp-500k', 'mchp-fd', 'fd-5m']) {
      const st = ex(id);
      runCompute(def, st as any);
      const tgt = { rate: def.examples!.find((e) => e.id === id)!.state.rate ?? 500e3, sp: st.sp };
      st.solveFor = 'rate';
      const r = runCompute(def, st as any);
      expect(r.ok).toBe(true);
      expect(Math.abs(st.rate / tgt.rate - 1)).toBeLessThan(1e-9);
      expect(Math.abs(st.sp - tgt.sp)).toBeLessThan(1e-6);
    }
  });
  it('analyse → design for the rate found → the same registers', () => {
    const st = ex('mchp-fd');
    runCompute(def, st as any);
    const regs = [st.brp, st.tseg1, st.tseg2, st.sjw, st.dbrp, st.dtseg1, st.dtseg2, st.dsjw];
    st.solveFor = 'rate';
    runCompute(def, st as any);
    st.solveFor = 'timing';
    runCompute(def, st as any);
    expect([st.brp, st.tseg1, st.tseg2, st.sjw, st.dbrp, st.dtseg1, st.dtseg2, st.dsjw]).toEqual(regs);
  });
});

describe('CAN bit timing — errors', () => {
  const err = (p: Partial<CanState>) => run(p).error;
  it('each failure has its message', () => {
    expect(err({ solveFor: 'rate', sjw: 3, tseg2: 2 })).toBe('Sync jump width (3 tq) cannot be longer than phase segment 2 (2 tq).');
    expect(err({ solveFor: 'rate', proto: 'fd', ctl: 'fd', dtseg1: 3, dtseg2: 6, dsjw: 5 })).toBe('Data SJW (5 tq) cannot be longer than data TSEG1 (3 tq).');
    expect(err({ fclk: 7.3728e6 })).toBe('No prescaler gives 500 kbit/s from a 7.3728 MHz CAN clock.');
    expect(err({ proto: 'fd', ctl: 'fd', fclk: 80e6, drate: 7e6 })).toBe('No data prescaler gives 7 Mbit/s from a 80 MHz CAN clock.');
    expect(err({ ctl: 'fd', fclk: 4e6, rate: 1e6 })).toBe('1 Mbit/s from a 4 MHz CAN clock leaves too few time quanta per bit for the segments.');
    expect(err({ ctl: 'fd', sp: 2.43 })).toBe('The sample point (2.43 %) cannot be placed in a 32 tq bit.');
    expect(err({ proto: 'fd', ctl: 'iso' })).toBe('The CAN 2.0 register ranges have no data phase.');
    expect(err({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    expect(err({ len: -1 })).toBe('Delays, length and tolerance cannot be negative.');
    for (const p of [{ sjw: 3, tseg2: 2, solveFor: 'rate' as const }, { fclk: 7.3728e6 }]) expect(run(p).errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
});

describe('CAN bit timing — warnings and physics', () => {
  const warns = (p: Partial<CanState>) => run(p).warnings.join(' ');
  it('each warning fires', () => {
    expect(run(ex('too-long')).warnings.join(' ')).toMatch(/leaves no phase segment 1/);
    expect(run(ex('too-long')).status?.text).toBe('CHECK TIMING');
    expect(warns({ solveFor: 'rate', brp: 1, tseg1: 16, tseg2: 3, sjw: 1 })).toMatch(/Prop_Seg can be at most 8 tq/);
    expect(warns({ solveFor: 'rate', ctl: 'fd', len: 94 })).toMatch(/less than SJW = 2 tq/);
    expect(warns({ dfOsc: 0.01 })).toMatch(/These settings allow only 0\.485 %/);
    expect(warns({ ctl: 'fd', fclk: 14.7456e6, rate: 125e3 })).toMatch(/No prescaler divides/);
    expect(warns({ solveFor: 'rate', tseg2: 1, sjw: 1 })).toMatch(/shorter than the 2 tq information processing time/);
    expect(warns({ solveFor: 'rate', brp: 1, tseg1: 5, tseg2: 2, sjw: 1, len: 5 })).toMatch(/above the 1 Mbit\/s/);
    expect(warns({ solveFor: 'rate', brp: 40 })).toMatch(/Outside the CAN 2\.0 minimum ranges \(Bosch\): BRP 40/);
    const fdA = { ...ex('mchp-fd'), solveFor: 'rate' as const, brp: 1, tseg1: 127, tseg2: 32, sjw: 32 };
    expect(warns({ ...fdA, brp: 2, tseg1: 63, tseg2: 16, sjw: 16, dbrp: 1, dtseg1: 31, dtseg2: 8, dsjw: 8 })).toMatch(/data time quantum .* is shorter than the nominal one/);
    expect(warns({ ...fdA, dbrp: 8, dtseg1: 31, dtseg2: 8, dsjw: 8 })).toMatch(/data bit rate \(250 kbit\/s\) is below/);
    expect(run(ex('fd-5m')).warnings.join(' ')).toMatch(/Enable transmitter delay compensation/);
  });
  it('limits: more loop delay → shorter bus; later sample point → longer bus; larger SJW → more tolerance', () => {
    const a = { solveFor: 'rate' as const, ctl: 'fd' as const, fclk: 80e6, brp: 1, tseg1: 127, tseg2: 32, sjw: 16 };
    expect(res(run({ ...a, tLoop: 150e-9 }), 'lMax')).toBeGreaterThan(res(run({ ...a, tLoop: 250e-9 }), 'lMax'));
    expect(res(run({ ...a, tseg1: 135, tseg2: 24 }), 'lMax')).toBeGreaterThan(res(run(a), 'lMax'));
    expect(res(run({ ...a, sjw: 32 }), 'df')).toBeGreaterThanOrEqual(res(run(a), 'df'));
    // the bus may only grow while the shrinking Phase_Seg1 still covers the clocks: PS1 ≥ 5 here → Prop_Seg ≤ 5 tq → 11.5 m
    const tl = run({ solveFor: 'rate', ctl: 'fd', fclk: 16e6, brp: 2, tseg1: 10, tseg2: 5, sjw: 4, dfOsc: 0.0099, len: 10 });
    expect(res(tl, 'lMax')).toBeCloseTo(11.5, 9);
    expect(tl.results.find((x) => x.key === 'lMax')!.note).toMatch(/limit: clock tolerance/);
    // no loop delay and no cable: Prop_Seg is the 1 tq minimum
    expect(res(run({ ...a, tLoop: 0, len: 0 }), 'prop')).toBe(1);
  });
});

describe('CAN bit timing — review regressions (0.1.1)', () => {
  it('classical condition labels: I = phase segments (1.587 %), II = SJW (2 %) for the Bosch example', () => {
    const r = run(ex('bosch-max'));
    const I = r.results.find((x) => x.label === 'Condition I: phase segments (13 bits)')!;
    const II = r.results.find((x) => x.label === 'Condition II: SJW (10 bits)')!;
    expect(I.value as number).toBeCloseTo(4 / 252, 12);
    expect(II.value as number).toBeCloseTo(0.02, 12);
  });
  it('the length-vs-rate graph uses the same limit as the card (49 m at the defaults, not 86.5 m)', () => {
    const r = run({});
    const m = r.graphs.find((g) => g.id === 'len-rate')!.markers![0];
    expect(m.y).toBeCloseTo(res(r, 'lMax'), 9);
    expect(m.y).toBeCloseTo(49, 9);
  });
  it('Prop_Seg shows what is needed next to what is assigned', () => {
    const p = run({ len: 0, tLoop: 0, solveFor: 'rate' }).results.find((x) => x.key === 'prop')!;
    expect(p.label).toBe('Prop_Seg (assigned)');
    expect(p.value).toBe(5);
    expect(p.note).toMatch(/^needed 1 tq/);
  });
});

describe('CAN bit timing — examples, fuzz, switches', () => {
  it('examples compute; the first is the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(e.state) } as any);
      expect(r.ok, e.id).toBe(true);
      expect(r.graphs.length, e.id).toBeGreaterThan(0);
    }
    expect(run({}).warnings).toEqual([]);
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 11, (st, rnd) => {
      if (st.proto === 'fd' && rnd() < 0.8) st.ctl = 'fd';
      if (rnd() < 0.5) st.fclk = [8e6, 16e6, 40e6, 80e6][Math.floor(rnd() * 4)];
      if (rnd() < 0.5) st.rate = [125e3, 250e3, 500e3, 1e6][Math.floor(rnd() * 4)];
      st.sjw = Math.min(st.sjw, st.tseg1, st.tseg2);
      st.dsjw = Math.min(st.dsjw, st.dtseg1, st.dtseg2);
    });
    expect(ok).toBeGreaterThan(150);
  });
  it('protocol and register-range selects keep a valid pair', () => {
    const st = def.defaults();
    const sel = (key: string, v: string) => {
      (st as any)[key] = v;
      (findField(def.fields, key)!.field as SelectField).apply?.(v, st, st);
      return runCompute(def, st as any);
    };
    expect(sel('proto', 'fd').ok).toBe(true);
    expect(st.ctl).toBe('fd');
    expect(sel('ctl', 'iso').ok).toBe(true);
    expect(st.proto).toBe('classic');
  });
  it('computes in well under 50 ms', () => {
    const t0 = performance.now();
    run(ex('mchp-fd'));
    expect(performance.now() - t0).toBeLessThan(50);
  });
});
