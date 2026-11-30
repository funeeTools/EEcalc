import { describe, expect, it } from 'vitest';
import { def, type LoadCellState } from '@/calculators/load-cell-amplifier/def';
import { AMPS, classesFor, flickerK, noise, rgFor } from '@/calculators/load-cell-amplifier/model';
import { runCompute } from '@/core/calc/page';
import { BAD, fuzz, rel, res } from './r4-helpers';

const run = (p: Partial<LoadCellState>) => def.compute({ ...def.defaults(), ...p });
const INA = (amp: 'ina128' | 'ina129' | 'ina125' | 'ina333'): Partial<LoadCellState> => ({ amp, en: AMPS[amp].en, vpp: AMPS[amp].vpp, adcNoise: 0 });

describe('load-cell-amplifier: data-sheet examples', () => {
  it('HX711: gain 128 with AVDD = 5 V is a ±20 mV full-scale input (±0.5·AVDD/G = 19.53 mV)', () => {
    // 19.53 mV from the cell exactly fills the positive range
    const r = run({ sens: 0.5 / 128, vex: 5 });
    expect(res(r, 'fill')).toBeCloseTo(100, 10);
  });
  it('INA128 gain table: G = 100 needs R_G = 505.1 Ω, nearest 1 % 511 Ω', () => {
    const r = run({ ...INA('ina128'), solveFor: 'gain', fill: 100, ratiometric: false, vref: 1, vex: 5, sens: 2e-3 });
    expect(res(r, 'gain')).toBeCloseTo(100, 10);
    expect(res(r, 'rg')).toBeCloseTo(505.05, 2);
    expect(res(r, 'rgE96')).toBe(511);
  });
  it('INA129 (49.4 kΩ) G = 100 → 499 Ω; INA125 (4 + 60 kΩ/R_G) G = 100 → 625 Ω, nearest 1 % 619 Ω', () => {
    expect(rgFor(AMPS.ina129, 100)).toBeCloseTo(498.99, 2);
    expect(rgFor(AMPS.ina125, 100)).toBeCloseTo(625, 9);
    const r = run({ ...INA('ina125'), solveFor: 'gain', fill: 100, ratiometric: false, vref: 1, vex: 5, sens: 2e-3 });
    expect(res(r, 'rgE96')).toBe(619);
  });
  it('INA333: the 1 µV p-p figure is explained by its flat 50 nV/√Hz alone (no 1/f term)', () => {
    expect(flickerK(50e-9, 1e-6)).toBe(0);
    expect(6.6 * 50e-9 * Math.sqrt(9.9)).toBeCloseTo(1.04e-6, 8);
  });
  it('OIML R 76 Table 3: 10 kg with e = 1 g (n = 10 000) is class III (and II); e = 5 g, n = 600 is III and IIII', () => {
    expect(classesFor(1, 10000).sort()).toEqual(['II', 'III']);
    expect(classesFor(5, 600).sort()).toEqual(['III', 'IIII']);
    expect(classesFor(0.1, 50).length).toBe(0);
  });
});

describe('load-cell-amplifier: Python reference (MT-048 noise integration)', () => {
  it('INA128 example: G = 106.25, 95 916 noise-free counts (Python 95916.3)', () => {
    const r = run(def.examples!.find((e) => e.id === 'ina128')!.state);
    expect(res(r, 'gain')).toBeCloseTo(106.25, 10);
    expect(rel(res(r, 'nfCounts'), pyNf(8e-9, 0.2e-6, 0.1, 10, 350, 106.25, 0.5e-6, (2 * 2.5) / 2 ** 24, 20e-3))).toBeLessThan(1e-12);
  });
  it('defaults (HX711): 29 960 noise-free counts', () => {
    expect(res(run({}), 'nfCounts')).toBeCloseTo(pyNf(0, 0, 0.1, 10, 350, 128, 6.4e-6, 5 / 2 ** 24, 10e-3), 6);
    expect(Math.round(res(run({}), 'nfCounts'))).toBe(29960);
  });
  it('1/f fit: INA128 corner ≈ 0.97 Hz from 8 nV/√Hz and 0.2 µV p-p', () => {
    const k = flickerK(8e-9, 0.2e-6);
    expect(k / 64e-18).toBeCloseTo(0.96588, 4);
    const n = noise(8e-9, k, 0.1, 10, 0, 1e9, 0, 0);
    expect(6.6 * n.total).toBeCloseTo(0.2e-6, 14);
  });
});

/** Independent re-statement of the noise sum (MT-048), for the checks above. */
function pyNf(en: number, vpp: number, fL: number, fH: number, rb: number, g: number, adc: number, lsb: number, vfs: number): number {
  const K = Math.max(0, ((vpp / 6.6) ** 2 - en * en * 9.9) / Math.log(100));
  const v = K * Math.log(fH / fL) + en * en * (fH - fL) + 4 * 1.380649e-23 * 298.15 * rb * (fH - fL) + (adc ** 2 + lsb ** 2 / 12) / g ** 2;
  return vfs / (6.6 * Math.sqrt(v));
}

describe('load-cell-amplifier: solve round trips', () => {
  it('gain ↔ fill, excitation ↔ fill (fixed reference)', () => {
    const base: Partial<LoadCellState> = { ...INA('ina128'), ratiometric: false, vref: 2.5, gain: 173.4, vex: 7.3 };
    const fill = res(run(base), 'fill');
    expect(rel(res(run({ ...base, solveFor: 'gain', fill, gain: 1 }), 'gain'), 173.4)).toBeLessThan(1e-12);
    expect(rel(res(run({ ...base, solveFor: 'vex', fill, vex: 1 }), 'vex'), 7.3)).toBeLessThan(1e-12);
  });
  it('ratiometric: the fill does not depend on the excitation', () => {
    expect(res(run({ vex: 3.3 }), 'fill')).toBeCloseTo(res(run({ vex: 5 }), 'fill') * 1, 12);
  });
});

describe('load-cell-amplifier: errors and warnings', () => {
  it('each error message', () => {
    expect(run({ solveFor: 'vex' }).error).toBe('The excitation cannot set the fill while the ADC reference follows the excitation.');
    expect(run({ fH: 0.05 }).error).toBe('The noise bandwidth (50 mHz) must be above the low-frequency limit (100 mHz).');
    expect(run({ e: 0 }).error).toBe('Scale interval must be more than 0.');
    expect(run({ cap: 0 }).error).toBe('Capacity, rated output and bridge resistance must be more than 0.');
    expect(run({ solveFor: 'zz' as never }).error).toBe('Unknown solve-for choice "zz".');
  });
  it('warnings: clipping, PGA gains, overload, minimum gain, flicker, low µV/e, excitation', () => {
    expect(run({ gain: 300 }).warnings.join(' ')).toMatch(/At full load the amplifier output \(3 V\) exceeds/);
    expect(run({ gain: 220 }).warnings.join(' ')).toMatch(/only offers gains of 32, 64, 128/);
    expect(run({ ...INA('ina128'), gain: 235 }).warnings.join(' ')).toMatch(/full-load signal fills 94 %/);
    expect(run({ load: 20 }).warnings.join(' ')).toMatch(/above the capacity/);
    expect(run({ ...INA('ina125'), gain: 3 }).warnings.join(' ')).toMatch(/cannot go below a gain of 4/);
    const fine = run({ e: 0.1e-3 }).warnings.join(' ');
    expect(fine).toMatch(/display would flicker/);
    expect(fine).toMatch(/OIML R 76 \(C\.3\.1\.1\)/);
    expect(run({ ratiometric: false, vex: 20 }).warnings.join(' ')).toMatch(/above the maximum excitation/);
    expect(run({}).warnings).toEqual([]);
  });
  it('switching from the HX711 to an in-amp clears the HX711 noise entry', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [])).find((x) => x.kind === 'select' && x.key === 'amp') as unknown as { apply: (v: string, s: Record<string, unknown>) => void };
    const s: Record<string, unknown> = { ...def.defaults(), amp: 'ina128' };
    f.apply('ina128', s);
    expect(s.adcNoise).toBe(0);
    expect(s.en).toBe(8e-9);
  });
});

describe('load-cell-amplifier: examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(e.state) });
      expect(r.ok, e.id).toBe(true);
      expect(JSON.stringify(r.results)).not.toMatch(BAD);
    }
  });
  it('360 random states through runCompute', () => {
    const ok = fuzz(def, 360, 5, (s, rnd) => {
      s.ratiometric = rnd() < 0.5;
      s.e = rnd() < 0.3 ? null : s.e;
      if (s.fL >= s.fH) s.fL = s.fH / 10;
    });
    expect(ok).toBeGreaterThan(200);
  });
});

describe('load-cell-amplifier: review 1 regressions (0.1.1)', () => {
  const ampField = () => def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [])).find((x) => x.kind === 'select' && x.key === 'amp') as unknown as { apply: (v: string, s: Record<string, unknown>) => void };
  it('choosing Generic from the HX711 default applies the generic noise values and clears the HX711 ADC noise', () => {
    const s: Record<string, unknown> = { ...def.defaults(), amp: 'generic' };
    ampField().apply('generic', s);
    expect(s).toMatchObject({ en: AMPS.generic.en, vpp: AMPS.generic.vpp, adcNoise: 0 });
  });
  it('OIML R 76 4.2.2.1: e must be 1, 2 or 5 × 10ᵏ — 0.3 g gets no class and a warning', () => {
    const r = run({ e: 0.3e-3 });
    expect(r.results.find((x) => x.key === 'classes')!.display).toBe('e not 1, 2 or 5 × 10ᵏ');
    expect(r.warnings.join(' ')).toMatch(/OIML R 76 \(4\.2\.2\.1\) requires 1, 2 or 5 × 10ᵏ/);
    expect(run({ e: 2e-3 }).results.find((x) => x.key === 'classes')!.display).toBe('II, III');
  });
});
