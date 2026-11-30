import { describe, expect, it } from 'vitest';
import { def, phiSpec, bSpec, hSpec, MU0, OE, areaText } from '@/calculators/magnetic-flux-units/def';

type Rep = ReturnType<typeof def.compute>;
const val = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (g: 'gPhi' | 'gB' | 'gH', given: string, value: number) => def.compute({ ...def.defaults(), [g]: given, [given]: value } as never);
const SECS = [['gPhi', phiSpec], ['gB', bSpec], ['gH', hSpec]] as const;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const numFields = (def.fields as any[]).flatMap((s) => s.fields ?? []).filter((f: any) => f.kind === 'number');

describe('magnetic flux units', () => {
  it('NIST SP 811 (2008) Table 10 and App. B.9: Mx = 10⁻⁸ Wb, G = 10⁻⁴ T, γ = 1 nT, Oe = 1000/4π A/m (7.957 747 E+01)', () => {
    expect(val(run('gPhi', 'Mx', 1), 'Wb')).toBe(1e-8);
    expect(val(run('gB', 'G', 1), 'T')).toBe(1e-4);
    expect(val(run('gB', 'gamma', 1), 'nT')).toBe(1);
    expect(val(run('gH', 'Oe', 1), 'Am')).toBeCloseTo(7.957747e1, 5);
    expect(OE).toBe(1000 / (4 * Math.PI));
  });

  it('matches the independent Python conversion (reference values)', () => {
    expect(val(run('gB', 'G', 5000), 'T')).toBeCloseTo(0.5, 15);
    expect(val(run('gH', 'kOe', 12), 'kAm')).toBeCloseTo(954.9296585513721, 11);
    expect(val(run('gPhi', 'kMx', 30), 'uWb')).toBeCloseTo(300, 11);
    expect(val(run('gH', 'kAm', 1), 'BofH') * 1e3).toBeCloseTo(1.2566370614359172, 14);
    expect(val(run('gB', 'mT', 300), 'HofB') / OE).toBeCloseTo(2999.9999999999995, 9);
  });

  it('round trip: every unit of every section fed back in reproduces the value (every ◎ option)', () => {
    for (const [g, sp] of SECS) {
      const base0 = sp.units[0].key;
      for (const x of [9.4, -0.125, 2.5e-3]) {
        const base = run(g, base0, x);
        for (const u of sp.units) expect(val(run(g, u.key, val(base, u.key)), base0) / x, `${g} ${x} via ${u.key}`).toBeCloseTo(1, 12);
      }
    }
  });

  it('sections are independent; relations B₀ = µ₀H, A = Φ/B; 1 Oe goes with 1 G in vacuum', () => {
    const a = run('gB', 'T', 1);
    const b = run('gB', 'T', 2);
    expect(val(a, 'Wb')).toBe(val(b, 'Wb'));
    expect(val(a, 'Am')).toBe(val(b, 'Am'));
    expect(val(run('gH', 'Oe', 1), 'BofH') / 1e-4).toBeCloseTo(1, 14);
    expect(MU0).toBe(4e-7 * Math.PI);
    const d = def.compute(def.defaults());
    expect(val(d, 'area')).toBeCloseTo(1e-4, 15);
    expect(areaText(1e-4)).toBe('100 mm²');
    expect(areaText(0.5)).toBe('0.5 m²');
    const z = run('gB', 'T', 0);
    expect(z.ok).toBe(true);
    expect(val(z, 'area')).toBeNull();
    expect(z.graphs).toEqual([]);
    expect(run('gPhi', 'Wb', -1e-5).notes.join(' ')).toContain('opposite signs');
  });

  it('errors: out of range in each section, not a number', () => {
    expect(run('gB', 'T', 2e4).error).toBe('Flux density (20000 T) is beyond the largest size this page converts (10000 T either way).');
    expect(run('gPhi', 'Wb', -2e6).error).toBe('Magnetic flux (−2 × 10⁶ Wb) is beyond the largest size this page converts (10⁶ Wb either way).');
    expect(run('gH', 'Am', 2e10).error).toBe('Field strength (2 × 10¹⁰ A/m) is beyond the largest size this page converts (10¹⁰ A/m either way).');
    expect(run('gB', 'G', Number.NaN).error).toBe('Gauss (CGS) is not a number.');
  });

  it('examples are ok and the first equals the defaults', () => {
    const ex = def.examples!;
    expect(ex.length).toBeGreaterThanOrEqual(3);
    expect(ex[0].id).toBe('default');
    expect(ex[0].state).toEqual(def.defaults());
    for (const e of ex) expect(def.compute({ ...def.defaults(), ...e.state } as never).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states over every field range and input row never throw and display cleanly', () => {
    const r = rng(15);
    for (let i = 0; i < 360; i++) {
      const s: any = def.defaults();
      for (const f of numFields) {
        const lo = Number.isFinite(f.min) ? f.min : -1e6;
        const hi = Number.isFinite(f.max) ? f.max : 1e6;
        const u = r();
        s[f.key] = u < 0.05 ? hi * (1 + r()) : u < 0.1 ? lo - 1 : u < 0.5 ? lo + r() * (hi - lo) : Math.max(lo, hi * 10 ** (-12 * r())) * (lo < 0 && r() < 0.3 ? -1 : 1);
      }
      for (const [g, sp] of SECS) s[g] = sp.units[(i + g.length) % sp.units.length].key;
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
