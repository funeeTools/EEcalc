import { describe, expect, it } from 'vitest';
import { def, type SpiState } from '@/calculators/spi-timing/def';
import { launchToSample, margins, periodLimits } from '@/calculators/spi-timing/model';
import { runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const n = 1e-9;
const run = (p: Partial<SpiState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => ({ ...def.defaults(), ...structuredClone(def.examples!.find((e) => e.id === id)!.state) }) as SpiState;

describe('SPI timing — published values', () => {
  it('Microchip ATmega8A Table 23-2: launch-to-sample phase per mode (low phase in modes 0 and 3, high phase in 1 and 2)', () => {
    expect([0, 1, 2, 3].map((m) => launchToSample(m as 0, 0.3))).toEqual([0.7, 0.3, 0.3, 0.7]);
    expect([0, 1, 2, 3].map((m) => launchToSample(m as 0, 0.5))).toEqual([0.5, 0.5, 0.5, 0.5]);
  });
  it('NXP AN4375 eq. 2/5/6: P1022 (setup 5 ns) + AT25DF641 (t_V 5 ns), no skew, full-period read path → T_in = 10 ns, 100 MHz', () => {
    const st = ex('an4375');
    const lim = periodLimits({ mode: 0, sampling: 'full', T: 0, d: 0.5, tCk: 0, tSuM: st.tSuM, tHM: st.tHM, tMoV: st.tMoV, tMoH: st.tMoH, tV: st.tV, tOH: st.tOH, tSuS: st.tSuS, tHS: st.tHS, tLine: 0, tIso: 0, tRc: 0, tHop: 0 }, false, st.fSlv);
    expect(lim.find((x) => x.key === 'misoSetup')!.tMin).toBeCloseTo(10e-9, 20);
    const r = runCompute(def, st as any);
    expect(res(r, 'fLim_misoSetup')).toBeCloseTo(100e6, 0);
    expect(res(r, 'fLim_fSlave')).toBeCloseTo(100e6, 0);
    // AN4375 also counts the output side as a full period; standard SPI gives MOSI half a period here (T ≥ 2 × 9.375 ns)
    expect(res(r, 'fLim_mosiSetup')).toBeCloseTo(1 / 18.75e-9, 0);
  });
  it('TI SBAS707B budget: the read loop of the default board (100 mm at 6.5 ps/mm) and the Python reference', () => {
    const r = run({});
    expect(res(r, 'loopMax')).toBeCloseTo(2 * 0.65e-9 + 5e-9, 20);
    expect(res(r, 'f')).toBeCloseTo(44247787.61, 1); // Python bisection 44247787.6145
    const iso = run(ex('isolated'));
    expect(res(iso, 'misoSetup')).toBeCloseTo(-4.265e-8, 18);
    expect(res(iso, 'misoHold')).toBeCloseTo(7.765e-8, 18);
    expect(res(iso, 'mosiSetup')).toBeCloseTo(1.5625e-8, 18);
    expect(res(iso, 'fMax')).toBeCloseTo(7390983.0008, 1);
    expect(res(runCompute(def, ex('len') as any), 'len')).toBeCloseTo(0.7692307692307685, 12);
  });
});

describe('SPI timing — solve round trips', () => {
  it('f → margin analysis puts the limiting margin at 0; solving again gives the same f', () => {
    const st = def.defaults();
    runCompute(def, st as any);
    const f = st.f;
    st.solveFor = 'margin';
    const r = runCompute(def, st as any);
    expect(Math.abs(res(r, 'misoSetup'))).toBeLessThan(1e-18);
    st.solveFor = 'f';
    runCompute(def, st as any);
    expect(Math.abs(st.f / f - 1)).toBeLessThan(1e-12);
  });
  it('len → analysis at that length gives zero MISO setup margin', () => {
    const st = ex('len');
    runCompute(def, st as any);
    st.solveFor = 'margin';
    expect(Math.abs(res(runCompute(def, st as any), 'misoSetup'))).toBeLessThan(1e-18);
  });
  it('margin → f: the analysis maximum equals the solved maximum', () => {
    const st = ex('chain');
    const fMax = res(runCompute(def, st as any), 'fMax');
    st.solveFor = 'f';
    runCompute(def, st as any);
    expect(Math.abs(st.f / fMax - 1)).toBeLessThan(1e-12);
  });
});

describe('SPI timing — errors', () => {
  const err = (p: Partial<SpiState>) => run(p).error;
  it('each failure has its message', () => {
    expect(err({ tV: 2 * n, tOH: 5 * n })).toBe('Output valid (2 ns) cannot be shorter than output hold (5 ns).');
    expect(err({ tMoV: 1 * n, tMoH: 2 * n })).toBe('MOSI valid delay (1 ns) cannot be shorter than MOSI hold (2 ns).');
    expect(err({ sampling: 'full', tHM: 5 * n, tOH: 0, len: 0 })).toBe('No SCLK frequency meets the MISO hold at the master with full-cycle sampling.');
    expect(err({ solveFor: 'len', f: 100e6 })).toBe('Even with no trace at all, SCLK (100 MHz) is too fast for the read loop.');
    expect(err({ solveFor: 'len', f: 1e3, sampling: 'full', tpd: 3.34e-9 })).toBe('At 1 kHz the read loop allows more than 100 km of trace.');
    const zero = { tCk: 0, tSuM: 0, tHM: 0, tMoV: 0, tMoH: 0, tV: 0, tOH: 0, tSuS: 0, tHS: 0, len: 0, cLoad: 0, fSlv: null };
    expect(err(zero)).toBe('These delays put no upper limit on SCLK.');
    expect(err({ ...zero, tSuM: 1e-12 })).toBe('The timing allows more than 2 GHz (500 GHz).');
    expect(err({ len: 1e5 })).toBe('The timing allows only 384.6 Hz, below the 1 kHz this page accepts.');
    expect(err({ f: 0, solveFor: 'margin' })).toBe('SCLK frequency and trace delay must be more than 0, and the high time between 0 and 100 %.');
    expect(err({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    expect(err({ mode: 7 as any })).toBe('Unknown SPI mode "7".');
    expect(run({ tV: 2 * n, tOH: 5 * n }).errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
});

describe('SPI timing — warnings and physics', () => {
  const w = (p: Partial<SpiState>) => run({ solveFor: 'margin', ...p }).warnings.join(' ');
  it('each warning fires', () => {
    expect(run(ex('isolated')).warnings.join(' ')).toMatch(/MISO arrives 42\.6 ns too late/);
    expect(w({ sampling: 'full', tHM: 5 * n, tOH: 0, len: 0 })).toMatch(/MISO changes 5 ns before/);
    expect(w({ tMoV: 20 * n })).toMatch(/MOSI misses the slave’s setup time/);
    expect(w({ tHS: 20 * n })).toMatch(/MOSI changes .* before the slave’s hold time ends/);
    expect(w({ nDev: 4, tV: 15 * n, f: 30e6 })).toMatch(/daisy chain, a device’s output reaches the next device/);
    expect(w({ nDev: 4, tHS: 20 * n, f: 40e6 })).toMatch(/daisy chain, the next device’s hold time is not met/);
    expect(w({ f: 150e6 })).toMatch(/above the slave’s maximum of 100 MHz/);
    expect(w({ tCsv: 30 * n })).toMatch(/first MISO bit is sampled on the first SCLK edge/);
    expect(w({ ...ex('chain'), solveFor: 'margin', fFrame: 1e6 })).toMatch(/devices fit in a frame/);
    expect(w({ rOut: 100, cLoad: 1e-9, f: 10e6 })).toMatch(/RC edge time/);
  });
  it('physics: longer traces lower f_max; delayed capture raises it; duty cycle moves it by mode', () => {
    expect(res(runCompute(def, { ...def.defaults(), len: 0.5 } as any), 'f')).toBeLessThan(res(runCompute(def, def.defaults() as any), 'f'));
    expect(res(runCompute(def, { ...def.defaults(), fSlv: null, sampling: 'full' } as any), 'f')).toBeGreaterThan(res(runCompute(def, { ...def.defaults(), fSlv: null } as any), 'f'));
    const at = (mode: 0 | 1, duty: number) => res(runCompute(def, { ...def.defaults(), mode, duty } as any), 'f');
    expect(at(0, 40)).toBeGreaterThan(at(1, 40)); // mode 0 reads in the low phase, 60 % of T
    const m = margins({ mode: 0, sampling: 'half', T: 100e-9, d: 0.5, tCk: 0, tSuM: 0, tHM: 0, tMoV: 0, tMoH: 0, tV: 0, tOH: 0, tSuS: 0, tHS: 0, tLine: 0, tIso: 0, tRc: 0, tHop: 0 });
    expect([m.misoSetup, m.misoHold, m.mosiSetup, m.mosiHold]).toEqual([50e-9, 50e-9, 50e-9, 50e-9]);
  });
  it('frame: CS time = lead + (B − 1)·T + first phase + lag', () => {
    const r = run({ solveFor: 'margin', f: 10e6, bits: 8, tLead: 20 * n, tLag: 20 * n, tIdle: 50 * n });
    expect(res(r, 'tCs')).toBeCloseTo(20e-9 + 7 * 100e-9 + 50e-9 + 20e-9, 20);
    expect(res(r, 'throughput')).toBeCloseTo(8 / (790e-9 + 50e-9), 0);
  });
});

describe('SPI timing — review regressions (0.1.1)', () => {
  it('first-bit margin counts t_CK and the RC delay on both CS and MISO', () => {
    const r = run({ solveFor: 'margin', tCsv: 30 * n, tCk: 1 * n, cLoad: 10e-12, rOut: 25 });
    const rc = Math.LN2 * 25 * 10e-12;
    expect(res(r, 'firstBit')).toBeCloseTo(20e-9 - (1e-9 + 30e-9 + 2 * (0.65e-9 + rc) + 5e-9), 20);
  });
  it('the AN4375 example says it gives 53 MHz on purpose', () => {
    const e = def.examples!.find((x) => x.id === 'an4375')!;
    expect(e.label).toMatch(/53 MHz/);
    expect(res(runCompute(def, ex('an4375') as any), 'f')).toBeCloseTo(1 / 18.75e-9, 0);
  });
});

describe('SPI timing — examples and fuzz', () => {
  it('examples compute; the first is the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(e.state) } as any).ok, e.id).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 5, (st, rnd) => {
      for (const k of ['tSuM', 'tHM', 'tMoV', 'tMoH', 'tV', 'tOH', 'tSuS', 'tHS', 'tCk', 'tIso']) st[k] = rnd() * 20e-9;
      st.tMoH = Math.min(st.tMoH, st.tMoV);
      st.tOH = Math.min(st.tOH, st.tV);
      if (rnd() < 0.7) st.len = rnd() * 0.5;
      if (rnd() < 0.7) st.f = 1e5 + rnd() * 5e7;
    });
    expect(ok).toBeGreaterThan(200);
  });
});
