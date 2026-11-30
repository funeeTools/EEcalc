import { describe, expect, it } from 'vitest';
import { def, type LinState, linChecksum } from '@/calculators/lin-bus-timing/def';
import { breakLimits, bus, frameTimes, maxLength, protectedId } from '@/calculators/lin-bus-timing/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<LinState>) => def.compute({ ...def.defaults(), ...p } as LinState);

describe('LIN — LIN 2.2A worked values', () => {
  it('§2.3.2 eq. 3–8: 19.2 kbit/s, 8 data bytes → 124 bits = 6.458 ms nominal, 9.042 ms maximum', () => {
    const t = frameTimes(19200, 8);
    expect(t.headerNom).toBeCloseTo(34 / 19200, 15);
    expect(t.responseNom).toBeCloseTo(90 / 19200, 15);
    expect(t.frameNom).toBeCloseTo(0.006458333333333334, 15);
    expect(t.frameMax).toBeCloseTo(0.009041666666666667, 15);
  });
  it('§2.8.2 PID table: ID 0 → 0x80, 1 → 0xC1, 2 → 0x42, 12 → 0x4C, 59 → 0xFB, 60 → 0x3C, 62 → 0xFE', () => {
    const t: [number, number][] = [[0, 0x80], [1, 0xc1], [2, 0x42], [3, 0x03], [12, 0x4c], [59, 0xfb], [60, 0x3c], [61, 0x7d], [62, 0xfe]];
    for (const [id, pid] of t) expect(protectedId(id), `ID ${id}`).toBe(pid);
  });
  it('§2.8.3 Table 2.5: checksum of 4A 55 93 E5 is 0xE6', () => {
    expect(linChecksum([0x4a, 0x55, 0x93, 0xe5])).toBe(0xe6);
    const r = run({ hex: '4A 55 93 E5', nData: 4 });
    expect(res(r, 'csClassic')).toBe(0xe6);
    // enhanced = classic sum including the PID (ID 0x10 → PID 0x50)
    expect(res(r, 'csEnhanced')).toBe(linChecksum([protectedId(0x10), 0x4a, 0x55, 0x93, 0xe5]));
    expect(protectedId(0x10)).toBe(0x50);
  });
  it('Table 6.11 / eq. 13–15: master + 4 slaves on 10 m (Python: τ = 1.852941 µs)', () => {
    const r = run({});
    expect(res(r, 'tau')).toBeCloseTo(1.852941176470588e-6, 18);
    expect(res(r, 'cBus')).toBeCloseTo(2.1e-9, 20);
    expect(res(r, 'rBus')).toBeCloseTo(882.3529411764705, 9);
    // longest bus: τ ≤ 5 µs limits it to 45.7 m, so the 40 m rule applies
    expect(maxLength(4, 1e3, 30e3, 220e-12, 220e-12, 100e-12).len).toBeCloseTo((5e-6 / 882.3529411764705 - 1.1e-9) / 100e-12, 9);
    expect(res(r, 'lenMax')).toBe(40);
  });
  it('slave break detection window (11-bit threshold, 13-bit break, 9-bit runs), exact in frequency terms', () => {
    const b = breakLimits(0);
    expect(b.low).toBeCloseTo(11 / 13 - 1, 14);
    expect(b.high).toBeCloseTo(11 / 9 - 1, 14);
  });
});

describe('LIN — independent Python reference and round trips', () => {
  it('Python: slot, jitter and rate solves', () => {
    expect(res(run({}), 'slot')).toBeCloseTo(0.009141666666666666, 15);
    expect(res(run({ solveFor: 'jitter', rate: 10416.667, nData: 4, slot: 0.02 }), 'jitter')).toBeCloseTo(0.00871040036126719, 14);
    const r = run({ solveFor: 'rate', nData: 2, slot: 0.05, jitter: 0.5e-3, nSlaves: 15, cS: 250e-12, cLine: 150e-12, len: 35 });
    expect(res(r, 'rate')).toBeCloseTo(1810.10101010101, 9);
    expect(res(r, 'tau')).toBeCloseTo(6.146666666666666e-6, 17);
  });
  it('slot → rate → jitter → slot recovers every value to 1e-9', () => {
    const r = rng(3);
    for (let i = 0; i < 40; i++) {
      const st = { rate: 1000 * 20 ** r(), nData: 1 + Math.floor(8 * r()), jitter: 2e-3 * r() };
      const a = run({ ...st, solveFor: 'slot' });
      const slot = res(a, 'slot');
      const b = run({ ...st, slot, solveFor: 'rate' });
      expect(Math.abs(res(b, 'rate') / st.rate - 1)).toBeLessThan(1e-9);
      const c = run({ ...st, slot, solveFor: 'jitter' });
      expect(Math.abs(res(c, 'jitter') - st.jitter)).toBeLessThan(1e-12);
    }
  });
});

describe('LIN — errors (§5b)', () => {
  it('each failure path reports its message', () => {
    expect(run({ solveFor: 'rate', slot: 1e-3, jitter: 2e-3 }).error).toBe('The master jitter (2 ms) is longer than the frame slot (1 ms), leaving no time for the frame.');
    expect(run({ solveFor: 'rate', slot: 2e-3, jitter: 2e-3 }).error).toBe('The master jitter (2 ms) fills the frame slot (2 ms), leaving no time for the frame.');
    expect(run({ solveFor: 'rate', slot: 5e-3, jitter: 0 }).error).toBe('The frame slot (5 ms) is too short for 8 data bytes even at 20 kbit/s.');
    expect(run({ solveFor: 'jitter', slot: 5e-3 }).error).toBe('The frame slot (5 ms) is shorter than the longest allowed frame (9.042 ms).');
    expect(run({ nData: 9 }).error).toBe('Data bytes must be a whole number from 1 to 8.');
    expect(run({ fid: 64 }).error).toBe('Frame identifier must be a whole number from 0 to 63.');
    expect(run({ hex: '4A ZZ' }).error).toBe('"ZZ" in the data is not a hex byte.');
    expect(run({ solveFor: 'q' as never }).error).toBe('Unknown solve-for choice "q".');
    expect(run({ rate: NaN }).error).toBe('Bit rate is not a number.');
    expect(run({ solveFor: 'jitter', slot: 5e-3 }).errorDetail!.length).toBeGreaterThan(1);
  });
});

describe('LIN — limits and warnings', () => {
  it('bus limits: τ too long, too short, C_BUS, length, node count', () => {
    const w = (p: Partial<LinState>) => run(p).warnings.join(' | ');
    expect(w({ nSlaves: 15, len: 35, cLine: 150e-12, cS: 250e-12 })).toContain('is above 5 µs');
    expect(w({ nSlaves: 1, len: 0, cM: 100e-12, cS: 100e-12 })).toContain('below the 1 µs minimum');
    expect(w({ nSlaves: 1, len: 0, cM: 100e-12, cS: 100e-12 })).toContain('below the 1 nF minimum');
    expect(w({ nSlaves: 4, len: 30, cM: 8e-9, rM: 1e3 })).toContain('exceeds 10 nF');
    expect(w({ len: 45, cLine: 50e-12 })).toContain('at most 40 m');
    expect(w({ nSlaves: 20, len: 1 })).toContain('more than the 16');
    expect(run({}).warnings).toEqual([]);
    expect(bus(4, 1e3, 30e3, 220e-12, 220e-12, 100e-12, 0).tau).toBeLessThan(bus(4, 1e3, 30e3, 220e-12, 220e-12, 100e-12, 10).tau);
  });
  it('clock tolerances: master, slave with and without sync, slave to slave, break detection', () => {
    const w = (p: Partial<LinState>) => run(p).warnings.join(' | ');
    expect(w({ tolM: 0.6 })).toContain('outside ±0.5 %');
    expect(w({ slave: 'res', tolS: 1.6 })).toContain('within ±1.5 %');
    expect(w({ tolS: 2.5 })).toContain('within ±2 % of the master');
    expect(w({ tolUnsync: 15 })).toContain('within ±14 %');
    expect(w({ tolS: 1.2, slToSl: true })).toContain('Two slaves at opposite limits');
    expect(w({ tolS: 6 })).toContain('outside the byte sampling window');
    // a ±14 % RC slave is still inside the ±18 % break window, but ±19 % is not (and fails ±14 % first)
    expect(run({ tolUnsync: 13.9 }).status?.text).toBe('PASS');
    // a 5 % fast master shortens the break: an RC slave at ±12 % may then miss it (limit 11/13·1.05 − 1 = −11.2 %)
    expect(w({ tolM: 5, tolUnsync: 12 })).toContain('can miss the break');
    expect(run({ tolM: 0.4, tolUnsync: 13.9 }).warnings.join()).not.toContain('can miss the break');
    expect(run({ solveFor: 'jitter', slot: 12e-3 }).notes.join()).toContain('not a whole number of 5 ms ticks');
  });
});

describe('LIN — review fixes (0.1.1)', () => {
  it('the lowest bit rate never goes below LIN’s 1 kbit/s (150 ms and 1 s slots)', () => {
    for (const slot of [0.15, 1]) {
      const r = run({ solveFor: 'rate', slot, jitter: 0, nData: 1 });
      expect(r.ok).toBe(true);
      expect(res(r, 'rate')).toBe(1000);
      expect(r.results.find((x) => x.key === 'rate')!.note).toContain('any LIN rate fits');
    }
  });
  it('the slave-to-slave 2 % rule counts only with slave-to-slave frames (synced slave at ±1.5 %)', () => {
    expect(run({ tolS: 1.5 }).status?.text).toBe('PASS');
    expect(run({ tolS: 1.5, slToSl: true }).status?.text).toBe('CHECK');
    expect(run({ tolS: 1.5 }).warnings).toEqual([]);
  });
  it('the 1 kbit/s limit note agrees with the field minimum', () => {
    const f = (def.fields[0] as { fields: { key?: string; min?: number }[] }).fields.find((x) => x.key === 'rate')!;
    expect(f.min).toBe(1000);
  });
  it('break window: ±14 % RC slave with a ±0.5 % master is inside −15.0 … +21.6 %', () => {
    const r = run({ tolM: 0.5, tolUnsync: 14 - 1e-9 });
    expect(r.results.find((x) => x.key === 'brk')!.display).toBe('-15.0 … +21.6 %');
  });
  it('the drawing’s status lines get the bus and clock verdicts (long-bus and RC-slave examples; node tests have no DOM)', () => {
    const det = (id: string) => def.compute({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state } as LinState).details as { busOk: boolean; tolOk: boolean };
    expect(det('long-bus')).toMatchObject({ busOk: false, tolOk: true });
    expect(det('rc-slave')).toMatchObject({ busOk: true, tolOk: false });
    expect(det('body-19k2')).toMatchObject({ busOk: true, tolOk: true });
  });
});

describe('LIN — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 340 random states through runCompute', () => {
    const ok = fuzz(def, 340, 21, (st, rnd) => {
      st.rate = 1000 * 20 ** rnd();
      st.slot = 0.005 * 40 ** rnd();
      st.jitter = 3e-3 * rnd();
      st.len = 60 * rnd();
      st.hex = rnd() < 0.3 ? '4A 55 93' : '';
    });
    expect(ok).toBeGreaterThan(200);
    const r = rng(8);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  }, 60000);
});

describe('LIN — labels (0.1.1)', () => {
  it('input labels ≤ 22 characters and symbols ≤ 6 characters', () => {
    const rows: { label: string; symbol?: string }[] = [];
    const walk = (fs: unknown[]) => fs.forEach((f) => { const x = f as { kind: string; label?: string; symbol?: string; fields?: unknown[] }; if (x.fields) walk(x.fields); else if (x.label && x.kind !== 'text') rows.push({ label: x.label, symbol: x.symbol }); });
    walk(def.fields);
    expect(rows.filter((r) => r.label.length > 22 || (r.symbol ?? '').replace('_', '').length > 6)).toEqual([]);
  });
});
