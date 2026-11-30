import { describe, expect, it } from 'vitest';
import { def, spec } from '@/calculators/resistance-units/def';
import { convertUnit, pow10, unitOf } from '@/calculators/resistance-units/kit';
import { converterSuite, val } from './conv-kit-suite';

const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });

// published lines (1 from = factor to), typed from the SP 811 table, not from the page's unit list
converterSuite(spec, def, [
  { source: 'NIST SP 811 App. B.9', from: 'abohm', to: 'ohm', factor: 1e-09, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'statohm', to: 'ohm', factor: 898755200000.0, digits: 7 },
  { source: 'NIST SP 811 App. B.9', from: 'abmho', to: 'S', factor: 1000000000.0, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'statmho', to: 'S', factor: 1.11265e-12, digits: 7 },
  { source: 'NIST SP 811 App. B.9', from: 'mho', to: 'S', factor: 1, exact: true },
]);

describe('resistance units', () => {
  it('NIST SP 811 App. B.9: abohm = 1.0 E−09 Ω, abmho = 1.0 E+09 S, mho = 1 S (exact); statohm = 8.987 552 E+11 Ω, statmho = 1.112 650 E−12 S', () => {
    const r = run('ohm', 1);
    expect(val(r, 'abohm')).toBe(1e9);
    expect(val(r, 'statohm')! * 8.987552e11).toBeCloseTo(1, 6);
    const g = run('S', 1);
    expect(val(g, 'abmho')).toBe(1e-9);
    expect(val(g, 'mho')).toBe(1);
    expect(val(g, 'statmho')! * 1.11265e-12).toBeCloseTo(1, 6);
    expect(val(run('statohm', 1), 'ohm')! / 8.987552e11).toBeCloseTo(1, 6);
  });

  it('matches the independent Python reference (exact rationals, c = 29 979 245 800 cm/s)', () => {
    expect(val(run('kohm', 4.7), 'S')).toBeCloseTo(0.0002127659574468085, 18);
    expect(val(run('statohm', 1), 'ohm')).toBeCloseTo(898755178736.8176, 3);
    expect(val(run('statmho', 1), 'S')).toBeCloseTo(1.1126500560536185e-12, 26);
    expect(val(run('mS', 25), 'ohm')).toBeCloseTo(40, 12);
    expect(val(run('gigohm', 2.5), 'nS')).toBeCloseTo(0.4, 15);
  });

  it('SI prefixes convert by exact powers of ten (no float noise)', () => {
    expect(val(run('kohm', 4.7), 'uohm')).toBe(4.7e9);
    expect(val(run('kohm', 4.7), 'gigohm')).toBe(4.7e-6);
    expect(val(run('mohm', 0.5), 'ohm')).toBe(5e-4);
    expect(pow10(1.5, 25)).toBe(1.5e25);
    expect(convertUnit(1, unitOf(spec, 'megohm')!, unitOf(spec, 'uS')!)).toBe(1);
  });

  it('0 Ω is a short: conductance ∞ (null), and 0 S is an open circuit', () => {
    const r = run('ohm', 0);
    expect(r.ok).toBe(true);
    expect(val(r, 'S')).toBeNull();
    expect(r.results.find((x) => x.key === 'S')!.display).toBe('∞ S');
    expect(r.notes).toContain('A resistance of exactly 0 has an infinite reciprocal, shown as ∞ (the boxes show —).');
    const o = run('S', 0);
    expect(val(o, 'kohm')).toBeNull();
    expect(o.summary).toBe('∞ Ω = 0 S · input in Siemens');
  });

  it('error: a tiny non-zero value whose reciprocal leaves the range', () => {
    const r = run('ohm', 1e-15);
    expect(r.error).toBe('The resistance (10⁻¹⁵ Ω) is below the smallest non-zero resistance this page converts (10⁻¹² Ω).');
    const g = run('S', 1e-20);
    expect(g.error).toBe('The conductance (10⁻²⁰ S) is below the smallest non-zero conductance this page converts (10⁻¹⁸ S).');
    expect(run('ohm', -1).error).toBe('Resistance cannot be negative (−1 Ω).');
  });

  it('headline cards use the best SI prefix', () => {
    const r = def.compute(def.defaults());
    expect(r.results[0].display).toBe('4.7 kΩ');
    expect(r.results[1].display).toBe('212.765957447 µS');
  });
});
