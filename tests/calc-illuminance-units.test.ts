import { describe, expect, it } from 'vitest';
import { def, spec, FT2 } from '@/calculators/illuminance-units/def';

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

describe('illuminance units', () => {
  it('NIST SP 811 (2008) Appendix B.9 and Table 10: footcandle = 10.763 91 lx, phot = 10⁴ lx; SI K_cd = 683 lm/W', () => {
    expect(val(run('fc', 1), 'lx')).toBeCloseTo(1.076391e1, 5);
    expect(FT2).toBe(0.09290304);
    expect(val(run('phot', 1), 'lx')).toBe(1e4);
    expect(val(run('lx', 683), 'irr555')).toBe(1);
  });

  it('matches the independent Python conversion (reference values)', () => {
    expect(val(run('fc', 50), 'lx')).toBeCloseTo(538.1955208354861, 11);
    expect(val(run('lx', 500), 'fc')).toBeCloseTo(46.45152, 12);
    expect(val(run('phot', 1), 'fc')).toBeCloseTo(929.0304, 11);
    expect(val(run('lx', 500), 'irr555')).toBeCloseTo(0.7320644216691069, 15);
  });

  it('round trip: every unit fed back in reproduces the value (every ◎ option)', () => {
    const keys = spec.units.map((u) => u.key);
    for (const x of [9.4, 1e-3, 0.125, 3.3e4]) {
      const base = run('lx', x);
      for (const k of keys) expect(val(run(k, val(base, k)), 'lx') / x, `${x} via ${k}`).toBeCloseTo(1, 12);
    }
  });

  it('the lux-to-W/m² caveat is always in the notes; graph hidden at 0', () => {
    expect(run('lx', 500).notes.join(' ')).toContain('Lux cannot be converted to W/m² in general');
    expect(run('lx', 0).graphs).toEqual([]);
    expect(run('lx', 500).graphs[0].id).toBe('flux');
  });

  it('errors: out of range, not a number', () => {
    expect(run('lx', 2e9).error).toBe('Illuminance (2 × 10⁹ lx) is more than the largest value this page converts (10⁹ lx).');
    expect(run('fc', Number.NaN).error).toBe('Footcandles is not a number.');
  });

  it('examples are ok and the first equals the defaults', () => {
    const ex = def.examples!;
    expect(ex.length).toBeGreaterThanOrEqual(3);
    expect(ex[0].id).toBe('default');
    expect(ex[0].state).toEqual(def.defaults());
    for (const e of ex) expect(def.compute({ ...def.defaults(), ...e.state } as never).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states over every field range and input row never throw and display cleanly', () => {
    const r = rng(13);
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
