import { describe, expect, it } from 'vitest';
import { def, spec, OZ_CU } from '@/calculators/length-units/def';

type Rep = ReturnType<typeof def.compute>;
const val = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (given: string, value: number, more: Record<string, unknown> = {}) => def.compute({ ...def.defaults(), given, [given]: value, ...more } as never);

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const numFields = (def.fields as any[]).flatMap((s) => s.fields ?? []).filter((f: any) => f.kind === 'number');

describe('length units', () => {
  it('NIST SP 811 (2008) Appendix B.9 table: in, ft, yd, mi, nmi, mil, µin, Å to metres (exact)', () => {
    const r = run('m', 1);
    expect(1 / val(r, 'inch')).toBeCloseTo(2.54e-2, 15);
    expect(1 / val(r, 'ft')).toBeCloseTo(3.048e-1, 15);
    expect(1 / val(r, 'yd')).toBeCloseTo(9.144e-1, 15);
    expect(val(run('mi', 1), 'm')).toBe(1609.344);
    expect(val(run('nmi', 1), 'm')).toBe(1852);
    expect(val(run('mil', 1), 'mm')).toBe(0.0254);
    expect(val(run('uin', 1), 'nm')).toBe(25.4);
    expect(val(run('angstrom', 1), 'nm')).toBe(0.1);
  });

  it('matches the independent Python conversion (reference values)', () => {
    expect(val(run('mm', 1.6), 'mil')).toBeCloseTo(62.99212598425197, 11);
    expect(val(run('nmi', 20), 'mi')).toBeCloseTo(23.01558896047085, 12);
    expect(val(run('uin', 30), 'nm')).toBeCloseTo(762, 10);
    expect(val(run('ozcu', 2), 'um')).toBeCloseTo(69.58, 10);
  });

  it('round trip: every unit fed back in reproduces the value (every ◎ option)', () => {
    const keys = spec.units.map((u) => u.key);
    for (const x of [9.4, 1e-3, 0.125, 3.3e4]) {
      const base = run('m', x);
      for (const k of keys) expect(val(run(k, val(base, k)), 'm') / x, `${x} via ${k}`).toBeCloseTo(1, 12);
    }
  });

  it('copper weight is the 34.79 µm site convention; electrical length t = L/c and f = c/L', () => {
    expect(OZ_CU).toBe(34.79e-6);
    const r = run('m', 1);
    expect(val(r, 'tLight')).toBeCloseTo(3.3356409519815204e-9, 20);
    expect(val(r, 'fWave')).toBe(299792458);
    const z = run('m', 0);
    expect(z.ok).toBe(true);
    expect(val(z, 'fWave')).toBeNull();
  });

  it('errors: out of range, negative, not a number', () => {
    expect(run('m', 2e9).error).toBe('Length (2 × 10⁹ m) is more than the largest value this page converts (10⁹ m).');
    expect(run('mil', -1).error).toBe('Length cannot be negative (−1 mil).');
    expect(run('mm', Number.NaN).error).toBe('Millimetres is not a number.');
  });

  it('examples are ok and the first equals the defaults', () => {
    const ex = def.examples!;
    expect(ex.length).toBeGreaterThanOrEqual(3);
    expect(ex[0].id).toBe('default');
    expect(ex[0].state).toEqual(def.defaults());
    for (const e of ex) expect(def.compute({ ...def.defaults(), ...e.state } as never).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states over every field range and input row never throw and display cleanly', () => {
    const r = rng(11);
    for (let i = 0; i < 360; i++) {
      const s: any = def.defaults();
      for (const f of numFields) {
        const lo = Number.isFinite(f.min) ? f.min : -1e6;
        const hi = Number.isFinite(f.max) ? f.max : 1e6;
        const u = r();
        s[f.key] = u < 0.05 ? hi * (1 + r()) : u < 0.1 ? lo - 1 : u < 0.5 ? lo + r() * (hi - lo) : Math.max(lo, hi * 10 ** (-12 * r())) * (lo < 0 && r() < 0.3 ? -1 : 1);
      }
      const ks = spec.units.map((u) => u.key);
      s.given = ks[i % ks.length];
      const rep = def.compute(s);
      if (!rep.ok) {
        expect(rep.error, JSON.stringify(s)).toBeTruthy();
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      for (const it of rep.results) {
        expect(it.value === null || Number.isFinite(it.value as number), `${it.key}`).toBe(true);
        expect(String(it.display)).not.toMatch(/NaN|undefined|Infinity/);
      }
      expect(rep.summary ?? '').not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});
