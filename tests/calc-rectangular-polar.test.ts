import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import { type RpState, def } from '@/calculators/rectangular-polar/def';
import { reciprocal, toPolar, toRect } from '@/calculators/rectangular-polar/model';

const run = (p: Partial<RpState>) => def.compute({ ...def.defaults(), ...p } as RpState);
const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as any;
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('rectangular ↔ polar', () => {
  // No verified published worked example was available: values are from Python cmath (an independent implementation).
  it('3 + j4 = 5 ∠ 53.13010235415598° (Python cmath.polar)', () => {
    const r = run({});
    expect(val(r, 'mag')).toBe(5);
    expect(val(r, 'deg')).toBeCloseTo(53.13010235415598, 12);
    expect(val(r, 'rad')).toBeCloseTo(0.9272952180016122, 14);
  });

  it('atan2 quadrants and the ±180° / 0–360° ranges', () => {
    expect(toPolar(-1, -1).deg).toBeCloseTo(-135, 12);
    expect(toPolar(-1, -1, '0to360').deg).toBeCloseTo(225, 12);
    expect(toPolar(-1, 1).deg).toBeCloseTo(135, 12);
    expect(toPolar(-2, 0).deg).toBe(180);
    expect(toPolar(0, -3).deg).toBe(-90);
    expect(toPolar(0, -3, '0to360').deg).toBe(270);
  });

  it('polar → rectangular (Python cmath.rect: 10∠120° = −5 + j8.660254037844387), exact on the axes', () => {
    const r = run({ given: 'deg', mag: 10, deg: 120 });
    expect(val(r, 'a')).toBeCloseTo(-5, 12);
    expect(val(r, 'b')).toBeCloseTo(8.660254037844387, 12);
    expect(toRect(10, 180)).toEqual({ a: -10, b: 0 });
    const q = run({ given: 'rad', mag: 2, rad: -Math.PI / 2, range: '0to360' });
    expect(val(q, 'b')).toBeCloseTo(-2, 14);
    expect(val(q, 'norm')).toBeCloseTo(270, 10);
  });

  it('zero vector: angle undefined, no NaN', () => {
    const r = run({ a: 0, b: 0 });
    expect(r.ok).toBe(true);
    expect(val(r, 'deg')).toBeNull();
    expect(r.results.find((x) => x.key === 'deg')!.display).toBe('not defined (z = 0)');
    expect(reciprocal(0, 0)).toBeNull();
    for (const x of r.results) expect(x.display).not.toMatch(/NaN|Infinity/);
  });

  it('impedance 50 − j25 Ω at 10 MHz (Python: Y = 0.016 + j0.008 S, C_s = 636.6 pF, R_p = 62.5 Ω, C_p = 127.3 pF)', () => {
    const r = run({ quantity: 'impedance', a: 50, b: -25, f: 10e6 });
    expect(val(r, 'G')).toBeCloseTo(0.016, 15);
    expect(val(r, 'B')).toBeCloseTo(0.008, 15);
    expect(val(r, 'Cs')).toBeCloseTo(6.366197723675814e-10, 20);
    expect(val(r, 'Rp')).toBeCloseTo(62.5, 12);
    expect(val(r, 'Cp')).toBeCloseTo(1.2732395447351626e-10, 20);
    expect(val(r, 'Ls')).toBeNull();
    expect(val(r, 'Q')).toBeCloseTo(0.5, 14);
  });

  it('warns about a negative resistance', () => {
    expect(run({ quantity: 'impedance', a: -10, b: 5 }).warnings[0]).toMatch(/^The resistance is negative/);
  });

  it('round trip: rect → polar → rect and polar → rect → polar', () => {
    const rnd = rng(3);
    for (let i = 0; i < 100; i++) {
      const a = (rnd() - 0.5) * 1e4;
      const b = (rnd() - 0.5) * 1e4;
      const p = run({ a, b, range: rnd() < 0.5 ? 'pm180' : '0to360' });
      const back = run({ given: 'deg', mag: val(p, 'mag'), deg: val(p, 'deg') });
      expect(Math.abs(val(back, 'a') - a)).toBeLessThan(1e-6);
      expect(Math.abs(val(back, 'b') - b)).toBeLessThan(1e-6);
      const backR = run({ given: 'rad', mag: val(p, 'mag'), rad: val(p, 'rad') });
      expect(Math.abs(val(backR, 'a') - a)).toBeLessThan(1e-6);
    }
  });

  it('errors: too large, negative magnitude, huge angle, zero frequency, not a number, unknown form', () => {
    expect(run({ a: 1e15, b: 1e15 }).error).toBe('The magnitude (1.41421e15) is more than this calculator accepts (1e15).');
    expect(run({ given: 'deg', mag: -1 }).error).toBe('Magnitude cannot be negative.');
    expect(run({ given: 'deg', mag: 1, deg: 4e8 }).error).toBe('The angle (1111111.11 turns) is more than this calculator accepts (a million turns either way).');
    expect(run({ quantity: 'impedance', f: 0 }).error).toBe('Frequency must be more than 0.');
    expect(run({ a: NaN }).error).toBe('Real part is not a number.');
    expect(run({ given: 'x' as any }).error).toBe('Unknown input form "x".');
  });

  it('examples compute; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state as Partial<RpState>).ok, ex.id).toBe(true);
  });

  it('fuzz: 400 random states through runCompute', () => {
    const rnd = rng(5);
    for (let i = 0; i < 400; i++) {
      const e = () => (rnd() - 0.5) * 10 ** (rnd() * 18 - 3);
      const st = {
        ...def.defaults(), given: (['rect', 'deg', 'rad'] as const)[Math.floor(rnd() * 3)], quantity: rnd() < 0.5 ? 'complex' : 'impedance', range: rnd() < 0.5 ? 'pm180' : '0to360',
        a: rnd() < 0.1 ? 0 : e(), b: rnd() < 0.1 ? 0 : e(), mag: rnd() < 0.1 ? 0 : Math.abs(e()), deg: e() % 4e8, rad: e() % 7e6, f: 10 ** (rnd() * 15 - 3),
      } as RpState;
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

  it('review 0.1.1: Z = 0 gives R_p, Q, power factor “not defined” (not “infinite (open)”)', () => {
    const r = run({ quantity: 'impedance', a: 0, b: 0 });
    for (const k of ['Rp', 'Q', 'pf', 'G', 'B']) {
      const x = r.results.find((i) => i.key === k)!;
      expect(x.value, k).toBeNull();
      expect(x.display, k).toBe('not defined (z = 0)');
    }
  });

  it('review 0.1.1: an angle just below 360° never prints as 360°; magnitude error carries Ω', () => {
    const r = run({ a: 1, b: -1e-13, range: '0to360' });
    expect(r.results.find((x) => x.key === 'deg')!.display).not.toBe('360°');
    expect(r.results.find((x) => x.key === 'deg')!.display).toMatch(/^359\.9999/);
    expect(run({ quantity: 'impedance', a: 1e15, b: 1e15 }).error).toBe('The magnitude (1.41421e15 Ω) is more than this calculator accepts (1e15 Ω).');
  });
});
