import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import { type CapCodeState, bestCode, def } from '@/calculators/capacitor-code/def';
import { decodeCode, decodeDielectric, encodeDigits, encodeLetter } from '@/calculators/capacitor-code/model';

const run = (p: Partial<CapCodeState>) => def.compute({ ...def.defaults(), ...p } as CapCodeState);
const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as any;
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('capacitor code', () => {
  it('KEMET ordering information (C1062, 2014): 2.2 pF = 229, 0.5 pF = 508; KEMET C320: 102 = 1000 pF', () => {
    expect(decodeCode('229').pF).toBe(2.2);
    expect(decodeCode('508').pF).toBe(0.5);
    expect(decodeCode('102').pF).toBe(1000);
    expect(encodeDigits(2.2, 2)!.code).toBe('229');
    expect(encodeDigits(0.5, 2)!.code).toBe('508');
  });

  it('decodes 3-digit, 4-digit, plain, R and letter codes (Python reference values)', () => {
    expect(res(run({ code: '104K' }), 'c')).toBeCloseTo(100e-9, 20);
    expect(res(run({ code: '4702' }), 'c')).toBeCloseTo(47e-9, 20);
    expect(res(run({ code: '47' }), 'c')).toBeCloseTo(47e-12, 24);
    expect(res(run({ code: '4R7' }), 'c')).toBeCloseTo(4.7e-12, 24);
    expect(res(run({ code: '4n7J' }), 'c')).toBeCloseTo(4.7e-9, 22);
    expect(res(run({ code: '2u2' }), 'c')).toBeCloseTo(2.2e-6, 18);
    expect(res(run({ code: 'R47' }), 'c')).toBeCloseTo(0.47e-12, 26);
    expect(res(run({ code: '100' }), 'c')).toBeCloseTo(10e-12, 24);
  });

  it('tolerance letters: K ±10 %, C ±0.25 pF, Z +80/−20 %', () => {
    expect(decodeCode('104K').tol!.text).toBe('±10 %');
    expect(run({ code: '104K' }).results.find((x) => x.key === 'tolerance')!.note).toBe('90 nF … 110 nF');
    expect(run({ code: '229C', diel: 'C0G' }).results.find((x) => x.key === 'tolerance')!.note).toBe('1.95 pF … 2.45 pF');
    expect(run({ code: '475Z' }).results.find((x) => x.key === 'tolerance')!.note).toBe('3.76 µF … 8.46 µF');
  });

  it('EIA temperature characteristic codes (KEMET application notes, Tables 1 and 2)', () => {
    expect(decodeDielectric('X7R')).toMatchObject({ cls: 'II', tLow: -55, tHigh: 125, dPlus: 15, dMinus: 15 });
    expect(decodeDielectric('Y5V')).toMatchObject({ tLow: -30, tHigh: 85, dPlus: 22, dMinus: 82 });
    expect(decodeDielectric('Z5U')).toMatchObject({ tLow: 10, tHigh: 85, dPlus: 22, dMinus: 56 });
    expect(decodeDielectric('NP0')).toMatchObject({ code: 'C0G', cls: 'I', tc: 0, tcTol: 30 });
    expect(decodeDielectric('U2J')).toMatchObject({ tc: -750, tcTol: 120 });
    expect(decodeDielectric('X9Q')).toBeNull();
    const w = run({ diel: 'X9Q' });
    expect(w.ok).toBe(true);
    expect(w.warnings.some((x) => x.startsWith('The dielectric code “X9Q” is not'))).toBe(true);
  });

  it('encodes: 4.75 nF needs the 4-digit code (warns), letter codes', () => {
    const r = run({ mode: 'encode', c: 4.75e-9, tol: 'F' });
    expect(r.ok).toBe(true);
    expect(res(r, 'code3')).toBe('482F'); // 47.5 rounds to 48
    expect(res(r, 'code4')).toBe('4751');
    expect(res(r, 'letterCode')).toBe('4n75F');
    expect(r.warnings[0]).toMatch(/^4.75 nF needs more than two significant digits/);
    expect(encodeLetter(100e3)!.code).toBe('100n');
    expect(encodeLetter(2.2e6)!.code).toBe('2µ2');
    expect(encodeLetter(4.7, true)!.code).toBe('4R7');
    const none = run({ mode: 'encode', c: 5e-3 });
    expect(none.status?.text).toBe('NO 3-DIGIT CODE');
  });

  it('round trip: decode → value → best code → decode gives the same value', () => {
    for (const code of ['104', '229', '508', '4751', '475', '4n7', '33']) {
      const c = res(run({ code }), 'c');
      const back = res(run({ code: bestCode(c)! }), 'c');
      expect(Math.abs(back - c) / c).toBeLessThan(1e-6);
    }
  });

  it('errors: unreadable, zero, too large, empty, encode out of range', () => {
    expect(run({ code: 'ABC' }).error).toBe('The code (ABC) is not a capacitance marking this page can read.');
    expect(run({ code: '000' }).error).toBe('The code (000) gives zero capacitance.');
    expect(run({ code: '99999999u' }).error).toBe('The code (99999999u) gives 100 F, more than this page accepts (10 F).');
    expect(run({ code: '  ' }).error).toBe('Enter the code printed on the capacitor.');
    expect(run({ mode: 'encode', c: 100 }).error).toBe('Capacitance (100 F) must be between 1 fF and 10 F.');
    expect(run({ mode: 'encode', c: NaN }).error).toBe('Capacitance is not a number.');
    expect(run({ code: '1R' }).ok).toBe(true);
  });

  it('warns about a pF tolerance letter on a large value', () => {
    expect(run({ code: '104C' }).warnings[0]).toMatch(/^Tolerance letter C \(±0.25 pF\) is an absolute tolerance/);
  });

  it('examples compute; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state as Partial<CapCodeState>).ok, ex.id).toBe(true);
  });

  it('fuzz: 400 random states through runCompute', () => {
    const rnd = rng(11);
    const parts = ['1', '0', '4', '7', '9', '8', 'R', 'n', 'u', 'K', 'J', 'Z', 'C', 'p', '.', 'x'];
    for (let i = 0; i < 400; i++) {
      const code = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => parts[Math.floor(rnd() * parts.length)]).join('');
      const st = { ...def.defaults(), mode: rnd() < 0.5 ? 'decode' : 'encode', code, c: 10 ** (rnd() * 16 - 15), tol: ['', 'B', 'K', 'Z'][Math.floor(rnd() * 4)], diel: ['', 'X7R', 'C0G', 'Q', 'Y5V'][Math.floor(rnd() * 5)], eseries: ['E6', 'E12', 'E24', 'E96'][Math.floor(rnd() * 4)] } as CapCodeState;
      let r;
      expect(() => (r = runCompute(def as any, st)), JSON.stringify(st)).not.toThrow();
      r = r!;
      if (!r.ok) {
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  });

  it('review 0.1.1: tolerance letter after a unit letter (100nJ, 47pK, 10uM, 1µJ, p5J)', () => {
    expect(decodeCode('100nJ')).toMatchObject({ pF: 100e3, tol: { letter: 'J' } });
    expect(decodeCode('47pK')).toMatchObject({ pF: 47, tol: { letter: 'K' } });
    expect(decodeCode('10uM')).toMatchObject({ pF: 10e6, tol: { letter: 'M' } });
    expect(decodeCode('1µJ')).toMatchObject({ pF: 1e6, tol: { letter: 'J' } });
    expect(decodeCode('p5J')).toMatchObject({ pF: 0.5, tol: { letter: 'J' } });
  });

  it('review 0.1.1: round trip over letter codes with every tolerance letter', () => {
    for (const pF of [0.5, 2.2, 4.7, 47, 470, 4700, 1e5, 2.2e6, 1e6, 4.7e7, 4.7e9]) {
      const lc = encodeLetter(pF)!;
      for (const t of ['B', 'C', 'D', 'F', 'G', 'J', 'K', 'M', 'Z']) {
        const d = decodeCode(lc.code + t);
        expect(Math.abs(d.pF - lc.pF) / lc.pF, lc.code + t).toBeLessThan(1e-9);
        expect(d.tol!.letter).toBe(t);
      }
    }
  });

  it('review 0.1.1: typographic minus in temperature ranges; no impractical letter codes', () => {
    expect(run({ diel: 'X7R' }).results.find((x) => x.key === 'tRange')!.display).toBe('−55 … +125 °C');
    expect(encodeLetter(10e12)).toBeNull();
    expect(encodeLetter(0.001)).toBeNull();
    const big = run({ mode: 'encode', c: 10 });
    expect(big.results.find((x) => x.key === 'letterCode')!.display).toBe('none');
    expect(bestCode(10)).toBe('10000000µ'); // fallback kept so Make → Read never leaves a stale code
  });
});
