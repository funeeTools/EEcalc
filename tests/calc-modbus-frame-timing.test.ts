import { describe, expect, it } from 'vitest';
import { def, type ModbusState } from '@/calculators/modbus-frame-timing/def';
import { charBits, crc16, frameChars, lrc, pduSizes, silentIntervals } from '@/calculators/modbus-frame-timing/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<ModbusState>) => def.compute({ ...def.defaults(), ...p } as ModbusState);

describe('Modbus — specification values', () => {
  it('Modbus over Serial Line V1.02 §2.5: 11-bit RTU, 10-bit ASCII characters; no parity → 2 stop bits', () => {
    expect(charBits('rtu', 'even')).toBe(11);
    expect(charBits('rtu', 'none')).toBe(11);
    expect(charBits('rtu', 'none1')).toBe(10);
    expect(charBits('ascii', 'odd')).toBe(10);
    expect(charBits('ascii', 'none')).toBe(10);
  });
  it('§2.5.1.1: t1.5/t3.5 are 1.5/3.5 characters up to 19200 Bd, 750 µs / 1.750 ms above', () => {
    const a = silentIntervals(9600, 11, true);
    expect(a.t35).toBeCloseTo((3.5 * 11) / 9600, 15);
    expect(a.t15).toBeCloseTo((1.5 * 11) / 9600, 15);
    expect(silentIntervals(19200, 11, true).t35).toBeCloseTo((3.5 * 11) / 19200, 15);
    expect(silentIntervals(38400, 11, true)).toEqual({ t15: 750e-6, t35: 1.75e-3, fixedUsed: true });
    expect(silentIntervals(38400, 11, false).t35).toBeCloseTo((3.5 * 11) / 38400, 15);
  });
  it('Application Protocol §6.3 and §6.12 examples: FC03 request 5 / reply 2 + 2N; FC16 request 6 + 2N, reply 5', () => {
    // §6.3: read 3 registers → byte count 06; §6.12: write 2 registers → byte count 04
    expect(pduSizes(3, 3)).toEqual({ req: 5, resp: 8 });
    expect(pduSizes(16, 2)).toEqual({ req: 10, resp: 5 });
    // §6.1: read 19 coils → byte count 03; §6.11: write 10 coils → byte count 02
    expect(pduSizes(1, 19)).toEqual({ req: 5, resp: 5 });
    expect(pduSizes(15, 10)).toEqual({ req: 8, resp: 5 });
    expect(pduSizes(6, 1)).toEqual({ req: 5, resp: 5 });
    expect(frameChars('rtu', 5)).toBe(8);
    expect(frameChars('ascii', 5)).toBe(17);
  });
  it('§6.2.2 CRC-16 (catalogue check value 0x4B37 for "123456789") and §6.2.1 LRC', () => {
    expect(crc16([...'123456789'].map((c) => c.charCodeAt(0)))).toBe(0x4b37);
    expect(crc16([1, 3, 0, 0, 0, 10])).toBe(0xcdc5);
    expect(lrc([1, 3, 0, 0, 0, 10])).toBe(0xf2);
    const r = run({});
    expect(r.results.find((x) => x.key === 'crc')!.display).toBe('C5 CD');
    expect(r.results.find((x) => x.key === 'crcOk')).toBeUndefined();
    expect(run({ hex: '01 03 00 00 00 0A C5 CD' }).results.find((x) => x.key === 'crcOk')!.display).toBe('valid (C5 CD)');
    expect(run({ mode: 'ascii', hex: ':01030000000AF2' }).results.find((x) => x.key === 'lrcOk')!.display).toBe('valid (F2)');
    expect(run({ mode: 'ascii' }).results.find((x) => x.key === 'frame')!.display).toBe(':01030000000AF2 CR LF');
  });
});

describe('Modbus — independent Python reference', () => {
  it('cycle times and the solved baud rate', () => {
    expect(res(run({}), 'tCycle')).toBeCloseTo(0.10364583333333333, 15);
    expect(res(run({ mode: 'ascii', baud: 9600 }), 'tCycle')).toBeCloseTo(0.30333333333333334, 15);
    expect(res(run({ fn: 16, qty: 60, nPoll: 1, baud: 9600 }), 'tCycle')).toBeCloseTo(0.16598958333333333, 15);
    expect(res(run({ solveFor: 'baud', qty: 20, nPoll: 10, tCycle: 0.25, tResp: 3e-3 }), 'baud')).toBeCloseTo(28790.12345679012, 4);
  });
  it('round trip: cycle → baud → cycle to 1e-6', () => {
    const r = rng(4);
    let n = 0;
    for (let i = 0; i < 60; i++) {
      const st: Partial<ModbusState> = { baud: 300 * 300 ** r(), qty: 1 + Math.floor(100 * r()), nPoll: 1 + Math.floor(10 * r()), tResp: 0.01 * r(), mode: r() < 0.5 ? 'rtu' : 'ascii' };
      const a = run({ ...st, solveFor: 'tCycle' });
      const b = run({ ...st, tCycle: res(a, 'tCycle'), solveFor: 'baud' });
      if (Math.abs((st.baud as number) / 19200 - 1) < 1e-3) continue;
      expect(Math.abs(res(b, 'baud') / (st.baud as number) - 1), JSON.stringify(st)).toBeLessThan(1e-6);
      n++;
    }
    expect(n).toBeGreaterThan(50);
  });
  it('a target inside the 19200 Bd step is met just above 19200 Bd', () => {
    const at = res(run({ baud: 19200 }), 'tCycle');
    const above = res(run({ baud: 19200.01 }), 'tCycle');
    expect(above).toBeLessThan(at);
    const r = run({ solveFor: 'baud', tCycle: (at + above) / 2 });
    expect(res(r, 'baud') / 19200 - 1).toBeLessThan(1e-6);
    expect(r.results.find((x) => x.key === 'baud')!.note).toContain('just above 19200 Bd');
  });
});

describe('Modbus — errors (§5b)', () => {
  it('each failure path reports its message', () => {
    expect(run({ fn: 3, qty: 126 }).error).toBe('Quantity (126) is more than function 03 allows (125).');
    expect(run({ solveFor: 'baud', tCycle: 0.01 }).error).toBe('The polling cycle (10 ms) cannot be met even at 1 MBd: it takes at least 28.5 ms.');
    expect(run({ fn: 7 as never }).error).toBe('Unknown function code "7".');
    expect(run({ hex: '01 0G' }).error).toBe('"0G" in the data is not a hex byte.');
    expect(run({ solveFor: 'z' as never }).error).toBe('Unknown solve-for choice "z".');
    expect(run({ baud: NaN }).error).toBe('Baud rate is not a number.');
    expect(run({ tResp: NaN }).error).toBe('Slave response delay is not a number.');
    expect(run({ solveFor: 'baud', tCycle: 0.01 }).errorDetail!.length).toBeGreaterThan(1);
  });
  it('the function select clamps the quantity instead of failing', () => {
    const fnField = (def.fields[1] as { fields: { key?: string; apply?: (v: unknown, s: Record<string, unknown>, r: Record<string, unknown>) => void }[] }).fields.find((f) => f.key === 'fn')!;
    const st: Record<string, unknown> = { ...def.defaults(), fn: 1, qty: 2000 };
    st.fn = 3;
    fnField.apply!(3, st, st);
    expect(st.qty).toBe(125);
  });
});

describe('Modbus — physics and warnings', () => {
  it('cycle falls with baud rate and rises with quantity, slaves and delay', () => {
    const c = (p: Partial<ModbusState>) => res(run(p), 'tCycle');
    expect(c({ baud: 9600 })).toBeGreaterThan(c({ baud: 19200 }));
    expect(c({ qty: 100 })).toBeGreaterThan(c({ qty: 10 }));
    expect(c({ nPoll: 5 })).toBeGreaterThan(c({ nPoll: 4 }));
    expect(c({ tResp: 20e-3 })).toBeGreaterThan(c({ tResp: 5e-3 }));
    // a response delay below t3.5 is raised to it
    expect(c({ tResp: 0 })).toBeCloseTo(c({ tResp: (3.5 * 11) / 19200 }), 15);
  });
  it('warnings: pause over t1.5, gap under t3.5, no parity with 1 stop bit; ASCII pause limit', () => {
    expect(run({ baud: 115200, tPause: 1e-3 }).warnings[0]).toContain('exceed t1.5 (750 µs)');
    expect(run({ baud: 115200, tPause: 1e-3 }).status?.text).toBe('FAIL');
    expect(run({ tGap: 1e-3 }).warnings.join()).toContain('shorter than t3.5');
    expect(run({ parity: 'none1' }).warnings.join()).toContain('outside the specification');
    expect(run({ mode: 'ascii', tPause: 1.5 }).warnings.join()).toContain('over 1 s');
    expect(run({}).warnings).toEqual([]);
  });
});

describe('Modbus — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 320 random states through runCompute', () => {
    const ok = fuzz(def, 320, 17, (st, rnd) => {
      st.baud = 300 * 400 ** rnd();
      st.qty = Math.max(1, Math.round(125 * rnd()));
      st.tCycle = 0.05 * 100 ** rnd();
      st.tResp = 0.02 * rnd();
      st.tPause = rnd() < 0.5 ? 0 : 2e-3 * rnd();
      st.fixed = rnd() < 0.7;
      st.hex = rnd() < 0.5 ? '01 03 00 00 00 0A' : rnd() < 0.5 ? '01 03 00 00 00 0A C5 CD' : '';
      if ((st.fn === 16 && st.qty > 123) || (st.fn === 15 && st.qty > 1968)) st.qty = 100;
    });
    expect(ok).toBeGreaterThan(200);
    const r = rng(8);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  }, 60000);
});

describe('Modbus — review fixes (0.1.1)', () => {
  it('input labels stay within 22 characters so they do not wrap at phone width', () => {
    const labels: string[] = [];
    const walk = (fs: unknown[]) => fs.forEach((f) => { const x = f as { kind: string; label?: string; fields?: unknown[] }; if (x.fields) walk(x.fields); else if (x.label && x.kind !== 'text') labels.push(x.label); });
    walk(def.fields);
    expect(labels.filter((l) => l.length > 22)).toEqual([]);
  });
});
