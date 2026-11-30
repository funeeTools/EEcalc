import { describe, expect, it } from 'vitest';
import { def, spec } from '@/calculators/inductance-units/def';
import { converterSuite, val } from './conv-kit-suite';

const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });

// published lines (1 from = factor to), typed from the SP 811 table, not from the page's unit list
converterSuite(spec, def, [
  { source: 'NIST SP 811 App. B.9', from: 'abhenry', to: 'H', factor: 1e-09, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'stathenry', to: 'H', factor: 898755200000.0, digits: 7 },
]);

describe('inductance units', () => {
  it('NIST SP 811 App. B.9: abhenry = 1.0 E−09 H (exact), stathenry = 8.987 552 E+11 H', () => {
    expect(val(run('abhenry', 1), 'nH')).toBe(1);
    expect(val(run('H', 1), 'abhenry')).toBe(1e9);
    expect(val(run('stathenry', 1), 'H')! / 8.987552e11).toBeCloseTo(1, 6);
  });

  it('matches the independent Python reference', () => {
    expect(val(run('stathenry', 1), 'H')).toBeCloseTo(898755178736.8176, 3);
    expect(val(run('uH', 10), 'xl1M')).toBeCloseTo(62.83185307179586, 12);
    expect(val(run('abhenry', 1000), 'uH')).toBe(1);
    expect(val(run('pH', 450), 'nH')).toBe(0.45);
  });

  it('reactance rises as 2πfL; the 50 Ω frequency is consistent', () => {
    const r = run('uH', 10);
    expect(val(r, 'xl1M')! / val(r, 'xl1k')!).toBeCloseTo(1000, 9);
    expect(2 * Math.PI * val(r, 'f50')! * 10e-6).toBeCloseTo(50, 9);
  });

  it('0 H computes with a note; a negative value is refused', () => {
    expect(run('uH', 0).notes).toEqual(['An inductance of 0 has no reactance curve (it is a short circuit at every frequency).']);
    expect(run('mH', -2).error).toBe('Inductance cannot be negative (−2 mH).');
  });
});
