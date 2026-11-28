import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import { def } from '@/calculators/inrush/def';

const fresh = () => (def.load ? def.load(null) : def.defaults()) as any;

describe('inrush — input errors (style guide §5b)', () => {
  it('no capacitor groups', () => {
    const s = fresh();
    s.groups = [];
    const r = runCompute(def, s);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('There are no capacitor groups.');
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  });
  it('a group without capacitors', () => {
    const s = fresh();
    s.groups[0].caps = [];
    const r = runCompute(def, s);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('Each capacitor group needs at least one capacitor.');
    expect(r.errorDetail?.length).toBeGreaterThan(0);
  });
});
