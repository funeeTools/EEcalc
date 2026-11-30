import { describe, expect, it } from 'vitest';
import { def, spec, U_SIZE, durationText } from '@/calculators/data-rate-units/def';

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

describe('data rate units', () => {
  it('IEC 80000-13 binary prefixes and SI decimal prefixes are distinct; 1 B = 8 bit (NIST SP 811 ref. [5] note: 1 KiB = 1024 B)', () => {
    expect(val(run('KiBps', 1), 'Bps')).toBe(1024);
    expect(val(run('Mibps', 1), 'bps')).toBe(1048576);
    expect(val(run('Gibps', 1), 'bps')).toBe(1073741824);
    expect(val(run('kBps', 1), 'bps')).toBe(8000);
    expect(U_SIZE.TiB).toBe(2 ** 40);
  });

  it('matches the independent Python conversion (reference values)', () => {
    expect(val(run('MiBps', 50), 'Mbps')).toBeCloseTo(419.4304, 11);
    expect(val(run('Mbps', 100), 'MiBps')).toBeCloseTo(11.920928955078125, 13);
    expect(val(run('Mbps', 100, { size: 4.7e9, eff: 100 }), 'tXferS')).toBeCloseTo(376, 10);
    expect(val(run('bps', 115200, { size: 65536, eff: 80 }), 'tXferS')).toBeCloseTo(5.688888888888889, 12);
  });

  it('round trip: every unit fed back in reproduces the value (every ◎ option)', () => {
    const keys = spec.units.map((u) => u.key);
    for (const x of [9.4, 115200, 0.125, 3.3e12]) {
      const base = run('bps', x);
      for (const k of keys) expect(val(run(k, val(base, k)), 'bps') / x, `${x} via ${k}`).toBeCloseTo(1, 12);
    }
  });

  it('transfer time scales with size and efficiency; durations read in s/min/h/days', () => {
    const a = val(run('Mbps', 100, { size: 1e9, eff: 100 }), 'tXferS');
    expect(val(run('Mbps', 100, { size: 2e9, eff: 100 }), 'tXferS') / a).toBeCloseTo(2, 14);
    expect(val(run('Mbps', 100, { size: 1e9, eff: 50 }), 'tXferS') / a).toBeCloseTo(2, 14);
    expect(durationText(30)).toBe('30 s');
    expect(durationText(90)).toBe('1.5 min');
    expect(durationText(7200)).toBe('2 h');
    expect(durationText(86400 * 3)).toBe('3 days');
    const z = run('Mbps', 0);
    expect(z.ok).toBe(true);
    expect(val(z, 'tXfer')).toBeNull();
    expect(z.graphs).toEqual([]);
  });

  it('warns when the transfer takes over a year', () => {
    expect(run('bps', 1, { size: 1e9 }).warnings.join(' ')).toContain('more than a year');
    expect(run('Mbps', 100).warnings).toEqual([]);
  });

  it('errors: out of range, file size, efficiency', () => {
    expect(run('bps', 2e16).error).toBe('Data rate (2 × 10¹⁶ bit/s) is more than the largest value this page converts (10¹⁶ bit/s).');
    expect(run('Mbps', 1, { size: 0 }).error).toBe('File size must be between 1 byte and 10¹⁸ bytes.');
    expect(run('Mbps', 1, { eff: 120 }).error).toBe('Link efficiency (120 %) must be between 1 % and 100 %.');
  });

  it('examples are ok and the first equals the defaults', () => {
    const ex = def.examples!;
    expect(ex.length).toBeGreaterThanOrEqual(3);
    expect(ex[0].id).toBe('default');
    expect(ex[0].state).toEqual(def.defaults());
    for (const e of ex) expect(def.compute({ ...def.defaults(), ...e.state } as never).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states over every field range and input row never throw and display cleanly', () => {
    const r = rng(14);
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
