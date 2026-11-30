import { describe, expect, it } from 'vitest';
import { def, spec, BTU_IT, FT_LBF } from '@/calculators/energy-units/def';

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

describe('energy units', () => {
  it('NIST SP 811 (2008) Appendix B.9 and footnote 9: kWh, cal_th, cal_IT, Btu_IT, ft·lbf, erg; SI 2019 eV', () => {
    const r = run('J', 1);
    expect(val(run('kWh', 1), 'J')).toBe(3.6e6);
    expect(val(run('calth', 1), 'J')).toBe(4.184);
    expect(val(run('calIT', 1), 'J')).toBe(4.1868);
    expect(BTU_IT).toBe(1055.05585262);
    expect(FT_LBF).toBeCloseTo(1.355818, 6);
    expect(val(r, 'erg')).toBe(1e7);
    expect(val(run('eV', 1), 'J')).toBe(1.602176634e-19);
  });

  it('matches the independent Python conversion (reference values)', () => {
    expect(val(run('mAh', 0, { mAh: 20000, Vbat: 3.7 }), 'Wh')).toBeCloseTo(74, 11);
    expect(val(run('btu', 12000), 'kWh')).toBeCloseTo(3.5168528420666667, 13);
    expect(val(run('eV', 1.12), 'uJ') * 1e15).toBeCloseTo(179.443783008, 8);
    expect(val(run('Wh', 1), 'btu')).toBeCloseTo(3.4121416331279417, 13);
  });

  it('round trip: every unit fed back in reproduces the value (every ◎ option)', () => {
    const keys = spec.units.map((u) => u.key);
    for (const x of [9.4, 1e-3, 0.125, 3.3e4]) {
      const base = run('J', x);
      for (const k of keys) expect(val(run(k, val(base, k)), 'J') / x, `${x} via ${k}`).toBeCloseTo(1, 12);
    }
  });

  it('battery helper: mAh ↔ Wh at a voltage, round trip through the capacity row', () => {
    const d = def.compute(def.defaults());
    expect(val(d, 'mAh')).toBeCloseTo(3000, 9);
    const back = run('mAh', 0, { mAh: val(d, 'mAh'), Vbat: 3.6 });
    expect(val(back, 'Wh')).toBeCloseTo(10.8, 12);
    expect(back.results.find((x) => x.key === 'J')?.solved).toBe(true);
    expect(back.results.find((x) => x.key === 'mAh')?.note).toBe('input');
    expect(back.summary).toContain('input in mAh at 3.6 V');
    // doubling the voltage doubles the energy of the same charge
    expect(val(run('mAh', 0, { mAh: 1000, Vbat: 7.2 }), 'Wh') / val(run('mAh', 0, { mAh: 1000, Vbat: 3.6 }), 'Wh')).toBeCloseTo(2, 14);
    expect(val(back, 'coulomb')).toBeCloseTo(10800, 9);
  });

  it('errors: out of range, voltage, capacity', () => {
    expect(run('J', 2e18).error).toBe('Energy (2 × 10¹⁸ J) is more than the largest value this page converts (10¹⁸ J).');
    expect(run('Wh', 1, { Vbat: 0 }).error).toBe('Battery voltage must be more than 0.');
    expect(run('mAh', 0, { mAh: -5 }).error).toBe('Capacity cannot be negative (−5 mAh).');
    expect(run('mAh', 0, { mAh: 2e20 }).error).toBe('Capacity (2 × 10²⁰ mAh) is more than the largest value this page converts (10²⁰ mAh).');
    expect(run('mAh', 0, { mAh: 1e18, Vbat: 1000 }).error).toBe('The energy of this capacity at 1000 V (3.6e21 J) is more than the largest energy this page converts (1e18 J).');
    // the largest energy still has a capacity inside the row's range at the smallest voltage
    expect(run('J', 1e18, { Vbat: 0.01 }).ok).toBe(true);
    expect(run('Wh', 1, { Vbat: 0 }).errorDetail?.length).toBe(2);
  });

  it('examples are ok and the first equals the defaults', () => {
    const ex = def.examples!;
    expect(ex.length).toBeGreaterThanOrEqual(3);
    expect(ex[0].id).toBe('default');
    expect(ex[0].state).toEqual(def.defaults());
    for (const e of ex) expect(def.compute({ ...def.defaults(), ...e.state } as never).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states over every field range and input row never throw and display cleanly', () => {
    const r = rng(12);
    for (let i = 0; i < 360; i++) {
      const s: any = def.defaults();
      for (const f of numFields) {
        const lo = Number.isFinite(f.min) ? f.min : -1e6;
        const hi = Number.isFinite(f.max) ? f.max : 1e6;
        const u = r();
        s[f.key] = u < 0.05 ? hi * (1 + r()) : u < 0.1 ? lo - 1 : u < 0.5 ? lo + r() * (hi - lo) : Math.max(lo, hi * 10 ** (-12 * r())) * (lo < 0 && r() < 0.3 ? -1 : 1);
      }
      const ks = [...spec.units.map((u) => u.key), 'mAh'];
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
