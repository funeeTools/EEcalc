import { describe, expect, it } from 'vitest';
import { def, spec, LBF } from '@/calculators/torque-units/def';

type Rep = ReturnType<typeof def.compute>;
const val = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (given: string, value: number) => def.compute({ ...def.defaults(), given, [given]: value });
const KEYS = spec.units.map((u) => u.key);

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('torque units', () => {
  it('NIST SP 811 (2008) Appendix B.9 table: ozf·in, lbf·in, lbf·ft, kgf·m, dyn·cm to N·m', () => {
    const r = run('Nm', 1);
    expect(1 / val(r, 'ozin')).toBeCloseTo(7.061552e-3, 9);
    expect(1 / val(r, 'lbin')).toBeCloseTo(1.129848e-1, 7);
    expect(1 / val(r, 'lbft')).toBeCloseTo(1.355818, 6);
    expect(1 / val(r, 'kgfm')).toBe(9.80665);
    expect(val(r, 'dyncm')).toBe(1e7);
    expect(LBF).toBeCloseTo(4.4482216152605, 13); // SP 811 footnote 23, exact
  });

  it('matches the independent Python conversion (reference values)', () => {
    expect(val(run('kgfcm', 9.4), 'ozin')).toBeCloseTo(130.54143398663618, 9);
    expect(val(run('ozin', 125), 'Ncm')).toBeCloseTo(88.26939767782555, 9);
    expect(val(run('lbft', 100), 'Nm')).toBeCloseTo(135.58179483314004, 9);
    expect(val(run('mNm', 2.5), 'gfcm')).toBeCloseTo(25.492905324448206, 9);
  });

  it('round trip: every unit fed back in reproduces the torque (every ◎ option)', () => {
    for (const x of [9.4, 1e-5, 0.125, 3.3e4]) {
      const base = run('Nm', x);
      for (const k of KEYS) expect(val(run(k, val(base, k)), 'Nm') / x, `${x} via ${k}`).toBeCloseTo(1, 12);
    }
  });

  it('extras: P = T·ω at 1000 rpm and F = T/r at 1 cm; no graphs at T = 0', () => {
    const r = run('Nm', 1);
    expect(val(r, 'power1000')).toBeCloseTo((2 * Math.PI * 1000) / 60, 10);
    expect(val(r, 'force1cm')).toBeCloseTo(100, 12);
    expect(r.graphs.map((g) => g.id)).toEqual(['power', 'force']);
    const z = run('Nm', 0);
    expect(z.ok).toBe(true);
    expect(z.graphs).toEqual([]);
    expect(z.notes.join(' ')).toContain('graphs return');
  });

  it('errors: out of range, negative, not a number, unknown unit', () => {
    expect(run('Nm', 2e9).error).toBe('Torque (2 × 10⁹ N·m) is more than the largest value this page converts (10⁹ N·m).');
    expect(run('lbft', -5).error).toBe('Torque cannot be negative (−5 lbf·ft).');
    expect(run('Nm', Number.NaN).error).toBe('Newton metres is not a number.');
    expect(def.compute({ ...def.defaults(), given: 'furlong' }).error).toBe('Unknown input unit "furlong".');
    for (const r of [run('Nm', 2e9), run('Nm', Number.NaN)]) expect(r.errorDetail?.length).toBeGreaterThanOrEqual(1);
  });

  it('examples are ok and the first equals the defaults', () => {
    const ex = def.examples!;
    expect(ex.length).toBeGreaterThanOrEqual(3);
    expect(ex[0].id).toBe('default');
    expect(ex[0].state).toEqual(def.defaults());
    for (const e of ex) expect(def.compute({ ...def.defaults(), ...e.state } as never).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states over every row and range never throw and display cleanly', () => {
    const r = rng(7);
    for (let i = 0; i < 360; i++) {
      const k = KEYS[i % KEYS.length];
      const f = (def.fields as any[]).flatMap((s) => s.fields ?? []).find((x: any) => x.key === k);
      const x = r() < 0.1 ? f.max * (1 + r()) : r() < 0.5 ? r() * f.max : f.max * 10 ** (-12 * r());
      const rep = run(k, x);
      if (!rep.ok) {
        expect(rep.errorDetail?.length, `${k}=${x}`).toBeGreaterThan(0);
        continue;
      }
      for (const it of rep.results) {
        expect(it.value === null || Number.isFinite(it.value as number), `${k}=${x} ${it.key}`).toBe(true);
        expect(String(it.display)).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  });
});
