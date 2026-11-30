import { describe, expect, it } from 'vitest';
import { def, spec } from '@/calculators/current-units/def';
import { converterSuite, val } from './conv-kit-suite';

const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });

// published lines (1 from = factor to), typed from the SP 811 table, not from the page's unit list
converterSuite(spec, def, [
  { source: 'NIST SP 811 App. B.9', from: 'abampere', to: 'A', factor: 10, exact: true },
  { source: 'NIST SP 811 App. B.9', from: 'statampere', to: 'A', factor: 3.335641e-10, digits: 7 },
]);

describe('current units', () => {
  it('NIST SP 811 App. B.9: abampere = biot = 1.0 E+01 A (exact), statampere = 3.335 641 E−10 A', () => {
    expect(val(run('abampere', 1), 'A')).toBe(10);
    expect(val(run('statampere', 1), 'A')! / 3.335641e-10).toBeCloseTo(1, 6);
  });

  it('matches the independent Python reference', () => {
    expect(val(run('statampere', 1), 'A')).toBeCloseTo(3.3356409519815207e-10, 24);
    expect(val(run('mA', 20), 'dbua')).toBeCloseTo(86.02059991327963, 11);
    expect(val(run('uA', 100), 'dbua')).toBeCloseTo(40, 12);
    expect(val(run('A', -2.5), 'mA')).toBe(-2500);
  });

  it('negative currents convert with their sign; the level uses the magnitude and says so', () => {
    const r = run('A', -2.5);
    expect(r.results[0].display).toBe('−2.5 A');
    expect(val(r, 'dbua')).toBeCloseTo(127.95880017344075, 11);
    expect(r.notes).toContain('A negative current flows against the reference arrow; the level in dBµA uses its magnitude.');
  });

  it('zero current: level −∞ shown as text, value null', () => {
    const r = run('mA', 0);
    expect(val(r, 'dbua')).toBeNull();
    expect(r.results.find((x) => x.key === 'dbua')!.display).toBe('−∞ dBµA (zero current)');
    expect(run('kA', 2e6).error).toBe('Current (2 × 10⁶ kA) is beyond the largest size this page converts (10⁶ kA either way).');
  });
});
