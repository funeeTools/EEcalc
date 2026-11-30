import { describe, expect, it } from 'vitest';
import { def, type UartState } from '@/calculators/uart-baud-rate/def';
import { characterBits, frameBits, parseHex, receiverTolerance, sampling } from '@/calculators/uart-baud-rate/frame';
import { GEN, budget, design, registerText, stmTolerance, worstSample } from '@/calculators/uart-baud-rate/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<UartState>) => def.compute({ ...def.defaults(), ...p } as UartState);

describe('UART — vendor tables', () => {
  it('ATmega8A data sheet §24.12 "Examples of baud rate setting" (UBRR and error)', () => {
    const rows: [number, number, 'avr' | 'avr2x', number, number][] = [
      [16e6, 115200, 'avr', 8, -3.5],
      [16e6, 115200, 'avr2x', 16, 2.1],
      [16e6, 57600, 'avr', 16, 2.1],
      [16e6, 57600, 'avr2x', 34, -0.8],
      [16e6, 9600, 'avr', 103, 0.2],
      [14.7456e6, 115200, 'avr', 7, 0],
      [14.7456e6, 9600, 'avr2x', 191, 0],
      [8e6, 115200, 'avr2x', 8, -3.5],
    ];
    for (const [f, b, g, ubrr, e] of rows) {
      const r = run({ gen: g, fclk: f, baud: b, solveFor: 'div' });
      expect(res(r, 'div'), `${f} ${b} ${g}`).toBe(ubrr);
      expect(res(r, 'err') * 100, `${f} ${b} ${g}`).toBeCloseTo(e, 0.6);
    }
    // the "Max" rows: UBRR = 0 gives f/16 and f/8
    expect(run({ gen: 'avr', solveFor: 'baud', fclk: 16e6, div: 0 }).results.find((x) => x.key === 'baud')!.value).toBe(1e6);
    expect(run({ gen: 'avr2x', solveFor: 'baud', fclk: 14.7456e6, div: 0 }).results.find((x) => x.key === 'baud')!.value).toBeCloseTo(1.8432e6, 6);
  });
  it('ATmega8A Tables 24-2/24-3: R_slow and R_fast for D = 5…10, normal and double speed', () => {
    const normal = [[93.2, 106.67], [94.12, 105.79], [94.81, 105.11], [95.36, 104.58], [95.81, 104.14], [96.17, 103.78]];
    const double = [[94.12, 105.66], [94.92, 104.92], [95.52, 104.35], [96.0, 103.9], [96.39, 103.53], [96.7, 103.23]];
    normal.forEach(([sl, fa], i) => {
      const t = receiverTolerance(5 + i, sampling(16, true));
      expect(t.rSlow * 100).toBeCloseTo(sl, 2);
      expect(t.rFast * 100).toBeCloseTo(fa, 2);
    });
    double.forEach(([sl, fa], i) => {
      const t = receiverTolerance(5 + i, sampling(8, true));
      expect(t.rSlow * 100).toBeCloseTo(sl, 2);
      expect(t.rFast * 100).toBeCloseTo(fa, 2);
    });
  });
  it('STM32 RM0402 Table 139 (8 MHz and 12 MHz, oversampling by 16 and 8) and the BRR examples', () => {
    const cases: [number, number, 'stm16' | 'stm8', number, number][] = [
      [8e6, 57600, 'stm16', 8.6875, 57554],
      [8e6, 115200, 'stm16', 4.3125, 115942],
      [8e6, 460800, 'stm16', 1.0625, 470588],
      [12e6, 38400, 'stm16', 19.5625, 38339],
      [8e6, 9600, 'stm8', 104.125, 9604],
      [12e6, 38400, 'stm8', 39.125, 38339],
    ];
    for (const [f, b, g, div, act] of cases) {
      const d = design(GEN[g], f, b)!;
      expect(d.div, `${f} ${b} ${g}`).toBe(div);
      expect(Math.round(d.actual)).toBeCloseTo(act, -0.5);
    }
    expect(registerText('stm16', 25.625)).toContain('BRR 0x019A');
    expect(registerText('stm8', 25.625)).toContain('BRR 0x0195');
    expect(registerText('stm8', 27.75)).toContain('BRR 0x01B6');
  });
  it('TL16C550D: divisor = XIN / (16 × baud): 1.8432 MHz, DL 12 → 9600 Bd', () => {
    const r = run({ gen: 'x16', solveFor: 'div', fclk: 1.8432e6, baud: 9600 });
    expect(res(r, 'div')).toBe(12);
    expect(res(r, 'err')).toBe(0);
    expect(registerText('x16', 12)).toBe('DLM 0x00, DLL 0x0C');
  });
});

describe('UART — independent Python reference', () => {
  it('default STM32 16 MHz 115 200 8N1 with ±0.01 % / ±1 %', () => {
    const r = run({});
    expect(res(r, 'div')).toBe(8.6875);
    expect(res(r, 'err')).toBeCloseTo(-0.0007993605115907965, 14);
    expect(res(r, 'headroom')).toBeCloseTo(0.022390909090909128, 12); // STM32 window ±3.33 % (fraction ≠ 0)
    expect(r.status?.text).toBe('PASS');
  });
  it('AVR 16 MHz 115 200 U2X = 0 fails by 0.15 %', () => {
    const r = run({ gen: 'avr' });
    expect(res(r, 'headroom')).toBeCloseTo(-0.001521093285799191, 12);
    expect(r.status?.text).toBe('FAIL');
  });
  it('single-sample receiver widens only the slow side (16×, D = 8: 0.9473684, 1.0457516)', () => {
    const t = receiverTolerance(8, sampling(16, false));
    expect(t.rSlow).toBeCloseTo(0.9473684210526315, 14);
    expect(t.rFast).toBeCloseTo(1.0457516339869282, 14);
  });
});

describe('UART — solving', () => {
  it('round trips: divisor ↔ baud ↔ clock', () => {
    const r = rng(5);
    for (const gen of Object.keys(GEN) as UartState['gen'][]) {
      for (let i = 0; i < 20; i++) {
        const fclk = 1e6 * 10 ** (2 * r());
        const baud = 1200 * 10 ** (2.5 * r());
        const a = run({ gen, fclk, baud, solveFor: 'div' });
        if (!a.ok) continue;
        const div = res(a, 'div');
        const b = run({ gen, fclk, div, solveFor: 'baud' });
        expect(Math.abs(res(b, 'baud') / res(a, 'actual') - 1)).toBeLessThan(1e-12);
        const c = run({ gen, baud: res(b, 'baud'), div, solveFor: 'fclk' });
        expect(Math.abs(res(c, 'fclk') / fclk - 1)).toBeLessThan(1e-9);
        const d = run({ gen, fclk: res(c, 'fclk'), baud: res(b, 'baud'), solveFor: 'div' });
        expect(res(d, 'div')).toBe(div);
      }
    }
  });
  it('switching generator recomputes the divisor, or shows the nearest setting when the rate is out of reach', () => {
    const gen = (def.fields[0] as { fields: { key?: string; apply?: (v: unknown, s: Record<string, unknown>, r: Record<string, unknown>) => void }[] }).fields.find((f) => f.key === 'gen')!;
    const a: Record<string, unknown> = { ...def.defaults(), solveFor: 'fclk', gen: 'avr' };
    gen.apply!('avr', a, a);
    expect(a.solveFor).toBe('div');
    const b: Record<string, unknown> = { ...def.defaults(), fclk: 8e6, baud: 18.887, gen: 'stm16' };
    gen.apply!('stm16', b, b);
    expect(b.solveFor).toBe('baud');
    expect(b.div).toBe(GEN.stm16.max);
    expect(b.nominal).toBe(18.887);
    expect(run(b as Partial<UartState>).ok).toBe(true);
  });
  it('crystal for exact rates: UBRR 7 at 115 200 Bd needs 14.7456 MHz', () => {
    expect(res(run({ gen: 'avr', solveFor: 'fclk', div: 7, baud: 115200 }), 'fclk')).toBeCloseTo(14.7456e6, 3);
  });
});

describe('UART — errors (§5b)', () => {
  it('each failure path reports its message', () => {
    expect(run({ gen: 'avr', fclk: 1e6, baud: 1e6 }).error).toBe('The target baud rate (1 MBd) is too high for a 1 MHz clock: this generator reaches at most 62.5 kBd.');
    expect(run({ gen: 'avr', fclk: 100e6, baud: 300 }).error).toBe('The target baud rate (300 Bd) is too low for a 100 MHz clock: this generator reaches down to 1.526 kBd.');
    expect(run({ gen: 'avr', solveFor: 'baud', div: 5000 }).error).toBe('The divisor (5000) is outside what this register holds (0 to 4095).');
    expect(run({ gen: 'stm16', solveFor: 'fclk', div: 8.68 }).error).toBe('The divisor (8.68) is not a setting this register can hold: the nearest is 8.6875.');
    expect(run({ gen: 'x16', solveFor: 'baud', div: 12.5 }).error).toBe('The divisor (12.5) is not a setting this register can hold: the nearest is 13.');
    expect(run({ gen: 'bogus' as never }).error).toBe('Unknown generator "bogus".');
    expect(run({ data: 10 }).error).toBe('Data bits must be a whole number from 5 to 9.');
    expect(run({ stop: 3 }).error).toBe('Stop bits must be 1, 1.5 or 2.');
    expect(run({ tol1: 100 }).error).toBe('Clock tolerances must be between 0 and 100 %.');
    expect(run({ solveFor: 'x' as never }).error).toBe('Unknown solve-for choice "x".');
    expect(run({ fclk: NaN }).error).toBe('Peripheral clock is not a number.');
    for (const p of [{ gen: 'avr' as const, fclk: 1e6, baud: 1e6 }, { stop: 3 }]) expect(run(p).errorDetail!.length).toBeGreaterThan(0);
  });
  it('the 16× limit points at the clock that would work', () => {
    const r = run({ gen: 'avr', fclk: 1e6, baud: 1e6 });
    expect(JSON.stringify(r.errorDetail)).toContain('16 MHz');
  });
});

describe('UART — physics and warnings', () => {
  it('the window narrows with longer frames and with 8× sampling', () => {
    let prev = 1;
    for (let d = 5; d <= 10; d++) {
      const t = receiverTolerance(d, sampling(16, true));
      const w = Math.min(1 - t.rSlow, t.rFast - 1);
      expect(w).toBeLessThan(prev);
      prev = w;
      const t8 = receiverTolerance(d, sampling(8, true));
      expect(Math.min(1 - t8.rSlow, t8.rFast - 1)).toBeLessThan(w);
    }
  });
  it('frame bits and the LSB-first character', () => {
    expect(frameBits({ data: 8, parity: 'even', stop: 1 })).toBe(11);
    expect(frameBits({ data: 7, parity: 'none', stop: 1.5 })).toBe(9.5);
    expect(characterBits({ data: 8, parity: 'even', stop: 1 }, 0x55).map((b) => b.level)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1]);
    expect(characterBits({ data: 7, parity: 'odd', stop: 1 }, 0x01).map((b) => b.level)).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseHex('0x4A,55 93e5')).toEqual([0x4a, 0x55, 0x93, 0xe5]);
  });
  it('warnings: divisor alone, clock tolerances, more than half the window, AVR 1.5 stop bits', () => {
    expect(run({ gen: 'avr' }).warnings[0]).toContain('The divisor alone is −3.55 % off');
    expect(run({ tol1: 3, tol2: 3 }).warnings[0]).toContain('The clock tolerances (±3 % and ±3 %) use up the receiver window');
    expect(run({ gen: 'avr2x' }).warnings[0]).toContain('takes more than half of the');
    expect(run({ gen: 'avr', baud: 9600, stop: 1.5 }).warnings).toContain('AVR USARTs send 1 or 2 stop bits only; 1.5 is not available there.');
    expect(run({}).warnings).toEqual([]);
  });
});

describe('UART — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 360 random states through runCompute', () => {
    const ok = fuzz(def, 360, 11, (st, rnd) => {
      st.fclk = 1e5 * 10 ** (3.5 * rnd());
      st.baud = 100 * 10 ** (4.5 * rnd());
      const g = GEN[st.gen as UartState['gen']];
      st.div = Math.min(g.max, Math.max(g.min, Math.round((2 + 400 * rnd()) / g.step) * g.step));
      st.tol1 = 5 * rnd();
      st.tol2 = 5 * rnd();
    });
    expect(ok).toBeGreaterThan(250);
    const r = rng(8);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  }, 60000);
});

describe('UART — review fixes (0.1.1)', () => {
  it('analysis mode measures the error against the nominal rate (AVR 16 MHz, UBRR 8: −3.55 %, FAIL)', () => {
    const r = run({ gen: 'avr', solveFor: 'baud', div: 8, nominal: 115200 });
    expect(res(r, 'baud')).toBeCloseTo(111111.111, 2);
    expect(res(r, 'err')).toBeCloseTo(-0.035493827160493874, 12);
    expect(r.status?.text).toBe('FAIL');
    // and agrees with the divisor mode
    expect(res(run({ gen: 'avr' }), 'headroom')).toBeCloseTo(res(r, 'headroom'), 12);
  });
  it('a generator switch that cannot reach the target keeps it as the nominal rate (1.5 MBd: stm8 → stm16)', () => {
    const gen = (def.fields[0] as { fields: { key?: string; apply?: (v: unknown, s: Record<string, unknown>, r: Record<string, unknown>) => void }[] }).fields.find((f) => f.key === 'gen')!;
    const st: Record<string, unknown> = { ...def.defaults(), gen: 'stm16', baud: 1.5e6 };
    gen.apply!('stm16', st, st);
    const r = run(st as Partial<UartState>);
    expect(st.solveFor).toBe('baud');
    expect(res(r, 'err')).toBeCloseTo(1e6 / 1.5e6 - 1, 12);
    expect(r.status?.text).toBe('FAIL');
  });
  it('STM32 receivers use RM0402 Tables 150/151 (16×: 3.75 / 3.33 %, ONEBIT 4.375 / 3.88 %; 8×: 2.50 / 2.00 %; M = 1 rows)', () => {
    const w = (os: number, one: boolean, d: number, f: boolean) => +((stmTolerance(os, one, d, f).rFast - 1) * 100).toFixed(3);
    expect([w(16, false, 8, false), w(16, false, 8, true), w(16, true, 8, false), w(16, true, 8, true)]).toEqual([3.75, 3.33, 4.375, 3.88]);
    expect([w(8, false, 8, false), w(8, false, 8, true), w(8, true, 8, false), w(8, true, 8, true)]).toEqual([2.5, 2, 3.75, 3]);
    expect([w(16, false, 9, false), w(16, false, 9, true), w(8, false, 9, false), w(8, true, 9, true)]).toEqual([3.41, 3.03, 2.27, 2.73]);
    expect(res(run({ fclk: 16e6, baud: 1e6 }), 'rFast')).toBeCloseTo(1.0375, 12); // divisor 1.0: no fraction
    expect(run({}).notes.join()).toContain('STM32 reference manual');
    expect(run({ gen: 'x16' }).notes.join()).not.toContain('Other UARTs sample in the same place');
  });
  it('the drawn stop-bit offset and the verdict agree: ±0.5 bit exactly at the window edge', () => {
    const r = run({ gen: 'avr' });
    expect(Math.abs(res(r, 'stopOffset'))).toBeGreaterThan(0.5);
    expect(r.status?.text).toBe('FAIL');
    const ok = run({});
    expect(Math.abs(res(ok, 'stopOffset'))).toBeLessThan(0.5);
    const tol = { rSlow: 0.95, rFast: 1.05 };
    const smp = { s: 16, sf: 8, sm: 9 };
    for (const e of [0.05, -0.05]) {
      const b = budget(0, 0, 0, tol);
      b.rx = { lo: 1 + e, hi: 1 + e };
      b.tx = { lo: 1, hi: 1 };
      expect(Math.abs(worstSample(b, tol, 8, null).offset)).toBeCloseTo(0.5, 12);
    }
    const avr = { rSlow: 144 / 151, rFast: 160 / 153 };
    const b2 = budget(0, 0, 0, avr);
    b2.rx = { lo: avr.rFast, hi: avr.rFast };
    expect(worstSample(b2, avr, 8, smp).offset).toBeCloseTo(0.5, 12);
    b2.rx = { lo: avr.rSlow, hi: avr.rSlow };
    expect(worstSample(b2, avr, 8, smp).offset).toBeCloseTo(-0.5, 12);
  });
  it('OVER8 = 1 rounds to the nearest 1/8 as in RM0402 (a 0.95 fraction gives 9.0)', () => {
    const d = design(GEN.stm8, 8 * 8.95 * 115200, 115200)!;
    expect(d.div).toBe(9);
  });
  it('the baud-rate label fits the 22-character guide', () => {
    const f = (def.fields[0] as { fields: { key?: string; label?: string }[] }).fields.find((x) => x.key === 'baud')!;
    expect(f.label!.length).toBeLessThanOrEqual(22);
  });
});
