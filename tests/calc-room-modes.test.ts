import { describe, expect, it } from 'vitest';
import { def, defaults } from '@/calculators/room-modes/def';
import { bonello, bs1116Ratios, countModes, listModes, modeCountEstimate } from '@/calculators/room-modes/model';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const run = (p: Record<string, unknown>) => def.compute({ ...defaults(), ...p } as any);

describe('room modes — physics', () => {
  it('Python reference values (independent brute-force enumeration)', () => {
    // ref_all.py: L 5.7, W 4.3, H 2.7 m, 20 °C, f ≤ 200 Hz → 86 modes (14 axial, 42 tangential, 30 oblique)
    const c = 343.2;
    const n = countModes(c, 5.7, 4.3, 2.7, 200);
    expect([n.axial, n.tangential, n.oblique]).toEqual([14, 42, 30]);
    const r = run({});
    expect(res(r, 'nModes')).toBe(86);
    expect(rel(res(r, 'fLowest'), 343.2 / 11.4)).toBeLessThan(1e-12); // 30.105 Hz
    expect(rel(res(r, 'fSchroeder'), 2000 * Math.sqrt(0.4 / (5.7 * 4.3 * 2.7)))).toBeLessThan(1e-12); // 155.0 Hz
    expect(rel(res(r, 'bandwidth'), 2.198 / 0.4)).toBeLessThan(1e-3); // 3 ln10 / (π T)
  });

  it('hand-calculated example: 3 m cube at 343.2 m/s — first axial modes coincide at 57.2 Hz, Bonello fails', () => {
    const r = run({ preset: 'cube', length: 3, width: 3, height: 3 });
    const m = listModes(343.2, 3, 3, 3, 60);
    expect(m.slice(0, 3).map((x) => +x.f.toFixed(2))).toEqual([57.2, 57.2, 57.2]);
    expect(res(r, 'bonello')).toBe(0);
    expect(r.warnings.some((w) => w.startsWith('Axial modes of different dimensions coincide'))).toBe(true);
  });

  it('statistical count (Morse–Bolt / Kuttruff) approaches the exact count', () => {
    const exact = (f: number) => Object.values(countModes(343.2, 7, 5, 3, f)).reduce((a, b) => a + b, 0);
    expect(exact(400)).toBe(854); // Python brute force
    for (const f of [200, 400]) expect(rel(modeCountEstimate(343.2, 7, 5, 3, f), exact(f))).toBeLessThan(0.08);
  });

  it('ITU-R BS.1116-3 §8.2.2.3 proportion check', () => {
    expect(bs1116Ratios(5.7, 4.3, 2.7).ok).toBe(true);
    expect(bs1116Ratios(3, 3, 3).ok).toBe(false); // l/h = 1 < 1.1 w/h
    expect(bs1116Ratios(9, 3, 2.7).ok).toBe(false); // l/h = 3.33 ≥ 3
  });

  it('Bonello: a drop in modes per third octave fails the band', () => {
    const m = listModes(343.2, 3, 3, 3, 400);
    const b = bonello(m);
    expect(b.pass).toBe(false);
    expect(b.bands.some((x) => x.drop)).toBe(true);
  });

  it('modes scale with temperature through c (√T)', () => {
    const a = res(run({ temp: 0 }), 'fLowest');
    const b = res(run({ temp: 30 }), 'fLowest');
    expect(rel(b / a, Math.sqrt(303.15 / 273.15))).toBeLessThan(1e-12);
  });

  it('larger room → lower first mode and more modes', () => {
    expect(res(run({ length: 8 }), 'fLowest')).toBeLessThan(res(run({}), 'fLowest'));
    expect(res(run({ length: 8 }), 'nModes')).toBeGreaterThan(res(run({}), 'nModes'));
  });
});

describe('room modes — errors, warnings, examples', () => {
  it('no mode below the top frequency', () => {
    const r = run({ length: 1, width: 1, height: 1, fMax: 20 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('No room mode lies below the top frequency (20 Hz): the lowest mode of this room is 172 Hz.');
    expect(r.errorDetail!.length).toBeGreaterThanOrEqual(3);
  });
  it('non-numeric input', () => {
    expect(run({ length: Number.NaN }).error).toBe('Length is not a number.');
  });
  it('warnings: Bonello, BS.1116, coincident axial modes; note: list capped', () => {
    const cube = run({ preset: 'cube', length: 3, width: 3, height: 3 });
    expect(cube.warnings.some((w) => w.startsWith('Bonello criterion fails'))).toBe(true);
    expect(cube.warnings.some((w) => w.startsWith('The proportions (1 : 1.00 : 1.00) are outside the ITU-R BS.1116 range'))).toBe(true);
    const big = run({ length: 30, width: 25, height: 20, fMax: 500 });
    expect(big.ok).toBe(true);
    expect(big.notes.some((n) => n.includes('the list, the table and the graph stop at'))).toBe(true);
  });
  it('defaults pass every check without warnings; every example computes', () => {
    expect(run({}).warnings).toEqual([]);
    expect(def.examples![0].state).toEqual(defaults());
    for (const ex of def.examples!) expect(run(ex.state as any).ok, ex.id).toBe(true);
  });
  it('a preset sets W and L from H; editing a dimension switches back to Custom', () => {
    const s: any = { ...defaults(), preset: 'sepB', height: 2.8, width: 3.584, length: 4.312 };
    runCompute(def, s);
    expect(s.preset).toBe('sepB');
    s.length = 5;
    runCompute(def, s);
    expect(s.preset).toBe('custom');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 11);
    expect(ok).toBeGreaterThan(300);
  });
  it('computes well under 50 ms in the worst case', () => {
    const t = performance.now();
    run({ length: 30, width: 30, height: 30, fMax: 500 });
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('room modes — review 2026-11-30 regressions', () => {
  it('BS.1116 uses the entered height, not the smallest dimension', () => {
    // 4.52 × 2.93 m plan, 4.0 m ceiling: w/h = 0.73, so the upper bound 4.5 w/h − 4 is negative → outside
    const r = run({ length: 4.52, width: 2.93, height: 4 });
    expect(res(r, 'bs1116')).toBe(0);
    expect(r.results.find((x) => x.key === 'ratio')!.display).toBe('1 : 0.73 : 1.13');
  });
});
