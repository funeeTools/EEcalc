import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import { type TempState, def } from '@/calculators/temperature-converter/def';
import { convertDT, convertT } from '@/calculators/temperature-converter/model';

const run = (p: Partial<TempState>) => def.compute({ ...def.defaults(), ...p } as TempState);
const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('temperature converter', () => {
  it('NIST SP 811 App. B.9: T/K = t/°C + 273.15, T/K = (t/°F + 459.67)/1.8, T/K = (T/°R)/1.8', () => {
    const r = run({ given: 'c', c: 25 });
    expect(val(r, 'k')).toBeCloseTo(298.15, 12);
    expect(val(r, 'f')).toBeCloseTo(77, 12);
    expect(val(r, 'r')).toBeCloseTo(536.67, 12);
    // Python (fractions) reference values
    expect(val(run({ given: 'f', f: 98.6 }), 'c')).toBeCloseTo(37, 12);
    expect(val(run({ given: 'r', r: 491.67 }), 'c')).toBeCloseTo(0, 12);
    expect(val(run({ given: 'k', k: 1000 }), 'f')).toBeCloseTo(1340.33, 10);
    expect(val(run({ given: 'c', c: -40 }), 'f')).toBe(-40);
  });

  it('NIST SP 811 §8.5 example: gallium point − water triple point Δt = 29.7546 °C = 29.7546 K (difference mode)', () => {
    const r = run({ mode: 'diff', dGiven: 'c', dc: 29.7546 });
    expect(r.ok).toBe(true);
    expect(val(r, 'dk')).toBe(29.7546);
    expect(val(r, 'df')).toBeCloseTo(53.55828, 10);
    expect(val(r, 'dr')).toBeCloseTo(53.55828, 10);
    // and as absolute temperatures: 273.16 K + 29.7546 K = 302.9146 K = 29.7646 °C
    expect(val(run({ given: 'k', k: 302.9146 }), 'c')).toBeCloseTo(29.7646, 10);
  });

  it('differences convert without the offset (the common error is shown separately)', () => {
    const r = run({ mode: 'diff', dGiven: 'c', dc: 10 });
    expect(val(r, 'df')).toBeCloseTo(18, 12);
    expect(val(r, 'wrongF')).toBeCloseTo(50, 12);
    expect(convertDT(9, 'f', 'k')).toBeCloseTo(5, 12);
  });

  it('thermal voltage and kT noise floor from the exact SI constants (Python reference)', () => {
    expect(val(run({ given: 'c', c: 25 }), 'vt')).toBeCloseTo(0.02569257912108585, 15);
    expect(val(run({ given: 'k', k: 290 }), 'noise')).toBeCloseTo(-173.97518719422808, 9);
    const z = run({ given: 'k', k: 0 });
    expect(z.ok).toBe(true);
    expect(val(z, 'noise')).toBeNull();
    expect(val(z, 'c')).toBe(-273.15);
    expect(val(z, 'f')).toBe(-459.67);
  });

  it('absolute zero typed in any scale gives the exact absolute zero in every scale', () => {
    for (const [u, x] of [['c', -273.15], ['f', -459.67], ['r', 0], ['k', 0]] as const) {
      const r = run({ given: u, [u]: x } as Partial<TempState>);
      expect(r.ok, u).toBe(true);
      expect([val(r, 'c'), val(r, 'k'), val(r, 'f'), val(r, 'r')]).toEqual([-273.15, 0, -459.67, 0]);
    }
  });

  it('error: below absolute zero', () => {
    expect(run({ given: 'c', c: -300 }).error).toBe('The temperature (−300 °C) is below absolute zero (−273.15 °C).');
    expect(run({ given: 'f', f: -500 }).error).toBe('The temperature (−500 °F) is below absolute zero (−459.67 °F).');
    expect(run({ given: 'k', k: -1 }).errorDetail?.length).toBeGreaterThanOrEqual(2);
  });

  it('error: too hot, too large a difference, not a number, unknown unit', () => {
    expect(run({ given: 'k', k: 2e9 }).error).toBe('The temperature (2 × 10⁹ K) is more than this calculator accepts (10⁹ K).');
    expect(run({ mode: 'diff', dGiven: 'k', dk: -2e9 }).error).toBe('The difference (−2 × 10⁹ K) is more than this calculator accepts (10⁹ K either way).');
    expect(run({ given: 'c', c: NaN }).error).toBe('Celsius is not a number.');
    expect(run({ given: 'x' as any }).error).toBe('Unknown input unit "x".');
  });

  it('round trip: every computed scale fed back as the input reproduces the others', () => {
    const r0 = run({ given: 'c', c: 123.456 });
    for (const u of ['k', 'f', 'r'] as const) {
      const r = run({ given: u, [u]: val(r0, u) } as Partial<TempState>);
      expect(Math.abs(val(r, 'c') - 123.456)).toBeLessThan(1e-6);
    }
    const d0 = run({ mode: 'diff', dGiven: 'f', df: -7.2 });
    const d1 = run({ mode: 'diff', dGiven: 'k', dk: val(d0, 'dk') });
    expect(Math.abs(val(d1, 'df') + 7.2)).toBeLessThan(1e-9);
  });

  it('monotonic: a higher reading in one scale is higher in all', () => {
    let prev = -Infinity;
    for (let c = -273.15; c < 1000; c += 37.3) {
      const f = convertT(c, 'c', 'f');
      expect(f).toBeGreaterThan(prev);
      prev = f;
    }
  });

  it('examples compute; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state as Partial<TempState>).ok, ex.id).toBe(true);
  });

  it('fuzz: 400 random states through runCompute never throw and stay finite', () => {
    const rnd = rng(7);
    const units = ['c', 'k', 'f', 'r'] as const;
    for (let i = 0; i < 400; i++) {
      const u = units[Math.floor(rnd() * 4)];
      const mode = rnd() < 0.5 ? 'abs' : 'diff';
      const big = 10 ** (rnd() * 10 - 1);
      const st = { ...def.defaults(), mode, given: u, dGiven: u, [u]: convertT(rnd() * big, 'k', u), ['d' + u]: (rnd() - 0.5) * big } as TempState;
      let r;
      expect(() => (r = runCompute(def as any, st))).not.toThrow();
      r = r!;
      if (!r.ok) {
        expect(r.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
        continue;
      }
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      expect(runCompute(def as any, { ...st }).results.map((x: { display: string }) => x.display)).toEqual(r.results.map((x: { display: string }) => x.display));
    }
  });

  it('review 0.1.1: kT in zJ, readable error magnitudes in the typed unit, −1e−13 K shown as 0 K', () => {
    expect(run({ given: 'c', c: 25 }).results.find((x) => x.key === 'kt')!.display).toBe('4.1164 zJ = 25.693 meV');
    expect(run({ given: 'k', k: 2e9 }).error).toBe('The temperature (2 × 10⁹ K) is more than this calculator accepts (10⁹ K).');
    const d = run({ mode: 'diff', dGiven: 'f', df: 1e12 });
    expect(d.error).toBe('The difference (10¹² °F) is more than this calculator accepts (1.8 × 10⁹ °F either way).');
    expect(String(d.errorDetail![0])).toContain('1.8 × 10⁹ °F');
    expect(String(d.errorDetail![0])).not.toContain('billion');
    const z = run({ given: 'k', k: -1e-13 });
    expect(z.ok).toBe(true);
    expect(val(z, 'k')).toBe(0);
    expect(z.summary).not.toMatch(/e[−-]13/);
  });
});
