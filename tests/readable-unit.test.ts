import { describe, expect, it } from 'vitest';
import { readableUnit } from '@/core/calc/page';

describe('readableUnit: a solved value moves to the prefixed unit that reads 1…9999', () => {
  it('moves between SI prefixes of the same unit', () => {
    expect(readableUnit({ 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6 }, 'kΩ', 0.0009)).toBe('Ω');
    expect(readableUnit({ mm: 1e-3, 'µm': 1e-6 }, 'mm', 2e-6)).toBe('µm');
  });
  it('never treats mil, ft or m² as prefixed units (their first letter is not a prefix)', () => {
    const len = { mm: 1e-3, mil: 25.4e-6, in: 0.0254 };
    expect(readableUnit(len, 'mil', 1e-9)).toBe('mil');
    expect(readableUnit({ m: 1, ft: 0.3048 }, 'ft', 1e5)).toBe('ft');
    const area = { 'm²': 1, 'cm²': 1e-4, 'mm²': 1e-6 };
    expect(readableUnit(area, 'm²', 3e-6)).toBe('mm²');
    expect(readableUnit(area, 'mm²', 5)).toBe('m²');
  });
});
