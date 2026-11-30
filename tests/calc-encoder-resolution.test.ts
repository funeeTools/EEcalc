import { describe, expect, it } from 'vitest';
import { def, type EncoderState } from '@/calculators/encoder-resolution/def';
import { RPM, grayBit, grayTrack } from '@/calculators/encoder-resolution/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<EncoderState>) => def.compute({ ...def.defaults(), ...p });

describe('encoder: data sheet', () => {
  it('Broadcom HEDS-55xx data sheet: f = rpm × N/60, 100 kHz count frequency → 12 000 rpm for N = 500 (option A)', () => {
    const r = run({});
    expect(res(r, 'fA')).toBeCloseTo(25000, 9); // 3000 rpm × 500 / 60
    expect(res(r, 'nMaxEnc') / RPM).toBeCloseTo(12000, 9);
    expect(r.status?.text).toBe('WITHIN LIMIT');
    expect(run({ n: 12001 * RPM }).status?.text).toBe('OVER LIMIT');
  });
});

describe('encoder: Python cross-check (independent script)', () => {
  it('defaults: 2000 counts, 0.18°, 100 kHz count rate, M 30 rpm, T 7.5 rpm', () => {
    const r = run({});
    expect(res(r, 'cpr')).toBe(2000);
    expect((res(r, 'res') * 180) / Math.PI).toBeCloseTo(0.18, 14);
    expect(res(r, 'fCount')).toBeCloseTo(100000, 8);
    expect(res(r, 'dnM') / RPM).toBeCloseTo(30, 10);
    expect(res(r, 'dnT') / RPM).toBeCloseTo(7.5, 10);
  });
  it('17-bit absolute: 9.8876953125 arcsec; 2500 lines ×4 on a 5 mm lead: 0.5 µm', () => {
    expect((res(run({ type: 'absolute', bits: 17 }), 'res') * 648000) / Math.PI).toBeCloseTo(9.8876953125, 10);
    expect(res(run({ ppr: 2500, load: 'screw', lead: 5e-3 }), 'linRes')).toBeCloseTo(5e-7, 18);
  });
  it('12-line Hall encoder ×4 on 30:1: 1440 counts per output turn (0.25°)', () => {
    const r = run({ ppr: 12, gear: 30 });
    expect(res(r, 'cOut')).toBeCloseTo(1440, 9);
    expect((res(r, 'resOut') * 180) / Math.PI).toBeCloseTo(0.25, 12);
  });
});

describe('encoder: solve round trip and decoding', () => {
  it('0.01° with ×4 needs 9000 lines; feeding them back gives 0.01°', () => {
    const r = run({ solveFor: 'ppr', res: (0.01 * Math.PI) / 180 });
    expect(res(r, 'ppr')).toBeCloseTo(9000, 9);
    expect((res(run({ ppr: res(r, 'ppr') }), 'res') * 180) / Math.PI).toBeCloseTo(0.01, 12);
  });
  it('a non-integer line count notes the whole number to use', () => {
    const r = run({ solveFor: 'ppr', res: (0.07 * Math.PI) / 180 });
    expect(r.notes.join(' ')).toMatch(/at least 1286/);
  });
  it('×1, ×2, ×4 decoding scale the counts and the count rate, not f_A', () => {
    for (const k of [1, 2, 4]) {
      const r = run({ decode: k });
      expect(res(r, 'cpr')).toBe(500 * k);
      expect(res(r, 'fA')).toBeCloseTo(25000, 9);
      expect(res(r, 'fCount')).toBeCloseTo(25000 * k, 9);
    }
  });
});

describe('encoder: errors, physics, warnings, examples, fuzz', () => {
  it('error: target resolution coarser than one line', () => {
    const r = run({ solveFor: 'ppr', res: 3 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The target resolution (171.9°) is coarser than one line per turn with ×4 decoding can give.');
    expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
  it('M and T resolutions cross at the reported speed; T is finer below it', () => {
    const r = run({});
    const wx = res(r, 'nCross');
    const at = (w: number) => run({ n: w });
    expect(res(at(wx), 'dnT')).toBeCloseTo(res(at(wx), 'dnM'), 9);
    expect(res(at(wx / 3), 'dnT')).toBeLessThan(res(at(wx / 3), 'dnM'));
    expect(res(at(wx * 3), 'dnT')).toBeGreaterThan(res(at(wx * 3), 'dnM'));
  });
  it('warnings: over the encoder limit, over the counter limit, absolute half-turn, slow T clock', () => {
    expect(run({ n: 20000 * RPM }).warnings.join(' ')).toMatch(/encoder output frequency limit/);
    expect(run({ fCnt: 50e3 }).warnings.join(' ')).toMatch(/counter count rate limit/);
    expect(run({ type: 'absolute', ts: 0.1 }).warnings.join(' ')).toMatch(/more than half a turn/);
    expect(run({ fClk: 10e3 }).warnings.join(' ')).toMatch(/timer clock is slower/);
    expect(run({}).warnings).toEqual([]);
  });
  it('every example computes; the first equals the defaults; absolute falls back to the resolution solve', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...structuredClone(e.state) })).ok, e.id).toBe(true);
    expect(run({ type: 'absolute', solveFor: 'ppr' }).solveFor).toBe('res');
  });
  it('fuzz: 400 random states never throw and never give NaN', () => {
    const ok = fuzz(def, 400, 17, (st) => def.sync!(st));
    expect(ok).toBeGreaterThan(200);
  });
});

describe('encoder: review 2026-11-30 regressions', () => {
  it('the drawn absolute-disc tracks form a valid b-bit Gray code: 2^b distinct codes, one bit changes per sector', () => {
    for (const b of [1, 2, 3, 5]) {
      const n = 2 ** b;
      const codes = Array.from({ length: n }, (_, k) => Array.from({ length: b }, (_, j) => grayBit(j, (k + 0.5) / n)).join(''));
      expect(new Set(codes).size, `${b} bits`).toBe(n);
      for (let k = 0; k < n; k++) {
        const a = codes[k];
        const c = codes[(k + 1) % n];
        expect([...a].filter((x, i) => x !== c[i]).length, `${b} bits, sector ${k}`).toBe(1);
      }
    }
    // 3 bits: inner tracks are one 180° arc and two 90° arcs
    expect(grayTrack(1).sectors).toBe(2);
    expect(grayTrack(2).sectors).toBe(4);
  });
});
