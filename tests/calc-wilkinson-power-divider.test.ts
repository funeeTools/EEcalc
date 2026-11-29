import { describe, expect, it } from 'vitest';
import { def, type WilkState } from '@/calculators/wilkinson-power-divider/def';
import { physLine } from '@/calculators/wilkinson-power-divider/lines';
import { design, sAt } from '@/calculators/wilkinson-power-divider/model';
import { abs } from '@/calculators/wilkinson-power-divider/network';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const st = (p: Partial<WilkState> = {}): WilkState => ({ ...def.defaults(), ...p });
const run = (p: Partial<WilkState>) => def.compute(st(p));

describe('Wilkinson — published worked example', () => {
  it('Pozar, Microwave Engineering 4e, example 7.4 (P₃/P₂ = 1/3, Z₀ = 50 Ω): Z₀₃ 131.6, Z₀₂ 43.9, R 115.5, R₂ 28.9, R₃ 86.6 Ω', () => {
    const r = run({ ratioDb: 10 * Math.log10(1 / 3), outputs: 'direct', eseries: 'ideal' });
    expect(res(r, 'z03')).toBeCloseTo(131.6, 1);
    expect(res(r, 'z02')).toBeCloseTo(43.87, 2);
    expect(res(r, 'r')).toBeCloseTo(115.47, 2);
    expect(res(r, 'r2')).toBeCloseTo(28.87, 2);
    expect(res(r, 'r3')).toBeCloseTo(86.60, 2);
    expect(res(r, 'p2')).toBeCloseTo(10 * Math.log10(0.75), 9);
  });
  it('equal split: √2·Z₀ arms, 2Z₀ resistor, −3.01 dB to each port, perfect match and isolation at f₀', () => {
    const d = design(50, 1);
    expect(d.z02).toBeCloseTo(70.7107, 4);
    expect(d.r).toBe(100);
    const S = sAt(50, d, 1, d.r, true);
    expect(abs(S[0][0])).toBeLessThan(1e-12);
    expect(abs(S[1][2])).toBeLessThan(1e-12);
    expect(abs(S[1][1])).toBeLessThan(1e-12);
    expect(abs(S[1][0])).toBeCloseTo(Math.SQRT1_2, 12);
  });
});

describe('Wilkinson — Python reference (scratch R4/ref.py, nodal Z-matrix solution)', () => {
  it('S-parameters off f₀ match the independent solver', () => {
    const d1 = design(50, 1);
    const S = sAt(50, d1, 1.3, d1.r, true);
    expect(abs(S[0][0])).toBeCloseTo(0.15848135190070714, 12);
    expect(abs(S[1][0])).toBeCloseTo(0.6981703449372955, 12);
    expect(abs(S[1][2])).toBeCloseTo(0.16578512760358938, 12);
    expect(abs(S[1][1])).toBeCloseTo(0.02809726934693504, 12);
    const d3 = design(50, 1 / 3);
    const T = sAt(50, d3, 1.3, d3.r, true);
    expect(abs(T[0][0])).toBeCloseTo(0.23095700218627055, 12);
    expect(abs(T[2][0])).toBeCloseTo(0.47183579652706703, 12);
    expect(abs(T[1][2])).toBeCloseTo(0.1478901567697115, 12);
  });
  it('microstrip widths and λ/4 lengths (Hammerstad–Jensen + Kirschning–Jansen re-implemented)', () => {
    const l = physLine('ms', 70.71067811865476, 1.6e-3, 35e-6, 4.4, 2.4e9)!;
    expect(rel(l.w, 0.001569955317540141)).toBeLessThan(1e-9);
    expect(rel(l.quarter, 0.017556318138753534)).toBeLessThan(1e-9);
    expect(rel(physLine('ms', 50, 1.6e-3, 35e-6, 4.4, 2.4e9)!.w, 0.0030168603855359223)).toBeLessThan(1e-9);
  });
});

describe('Wilkinson — physics and limits', () => {
  it('the default equal divider holds 20 dB on all four over 36 % of f₀, symmetric about f₀', () => {
    const r = run({});
    expect(res(r, 'bw') / 2.4e9).toBeCloseTo(0.361, 2);
    const b = (r.details as any).band;
    expect(b.lo + b.hi).toBeCloseTo(2, 6);
  });
  it('an E24 resistor keeps the split and the input match, and limits only the isolation', () => {
    const exact = run({ ratioDb: 3, eseries: 'ideal' });
    const e24 = run({ ratioDb: 3, eseries: 'E24' });
    expect(res(exact, 'iso')).toBeGreaterThan(150);
    expect(res(e24, 'iso')).toBeLessThan(80);
    expect(res(e24, 's21')).toBeCloseTo(res(exact, 's21'), 9);
  });
  it('swapping the split mirrors the ports', () => {
    const a = run({ ratioDb: 4, eseries: 'ideal' });
    const b = run({ ratioDb: -4, eseries: 'ideal' });
    expect(res(a, 'z02')).toBeCloseTo(res(b, 'z03'), 9);
    expect(res(a, 'p2')).toBeCloseTo(res(b, 'p3'), 9);
  });
  it('warnings: line beyond microstrip, line outside 20–150 Ω, thick substrate, target not met', () => {
    expect(run({ ratioDb: 10, material: 'RO4003C', er: 3.55, h: 0.813e-3 }).warnings.some((w) => /no microstrip width between 1 µm and 1 m gives 294.9 Ω/.test(w))).toBe(true);
    expect(run({ ratioDb: 6 }).warnings.some((w) => /outside the 20–150 Ω/.test(w))).toBe(true);
    expect(run({ f0: 30e9 }).warnings.some((w) => /wavelengths thick/.test(w))).toBe(true);
    expect(run({ rl: 50, eseries: 'E24', ratioDb: 3 }).warnings.some((w) => /does not reach 50 dB/.test(w))).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
  it('error: a non-number from the API', () => {
    const r = def.compute({ ...st(), z0: NaN });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('System impedance is not a number.');
  });
});

describe('Wilkinson — review regressions', () => {
  it('ERROR-TEXT (review): the split limit note quotes the real arm impedance (15 dB → 677 Ω = 13.5 Z₀, 10 dB → 5.9 Z₀)', () => {
    expect(design(50, 10 ** 1.5).z02).toBeCloseTo(677, 0);
    expect(design(50, 10).z02 / 50).toBeCloseTo(5.9, 1);
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? [x]).find((x) => x.key === 'ratioDb');
    expect(f.limitNote).toMatch(/13\.5 Z₀ \(677 Ω in a 50 Ω system; a 10 dB split needs 5\.9 Z₀\)/);
  });
});

describe('Wilkinson — fuzz and examples', () => {
  it('300 random states through runCompute: no throw, finite, clean text, never refused', () => {
    const ok = fuzz(def, 300, 42);
    expect(ok).toBe(300);
  });
  it('first example equals the defaults; every example computes; compute stays fast', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const t0 = performance.now();
      const r = runCompute(def, st(ex.state));
      expect(performance.now() - t0).toBeLessThan(200);
      expect(r.ok, ex.id).toBe(true);
    }
  });
});
