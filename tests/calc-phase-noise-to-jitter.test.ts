import { describe, expect, it } from 'vitest';
import { type PnState, def } from '@/calculators/phase-noise-to-jitter/def';
import { integrate, levelAt, powerLawIntegral, snrFromJitter } from '@/calculators/phase-noise-to-jitter/model';
import { runCompute } from '@/core/calc/page';

type Rep = ReturnType<typeof def.compute>;
const res = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<PnState>) => def.compute({ ...def.defaults(), ...p } as PnState);
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('phase noise to jitter', () => {
  it('TI SNAA334 example 1: 86 fs clock jitter at 5 GHz is −51 dBc integrated (both sidebands); with 50 fs aperture ≈ 100 fs', () => {
    const r = run(def.examples!.find((e) => e.id === 'ti-snaa334')!.state);
    expect(r.ok).toBe(true);
    expect(Math.round(res(r, 'aDsb'))).toBe(-51);
    expect(res(r, 'totalJ') * 1e15).toBeCloseTo(99.48, 1);
  });

  it('ADI MT-008: 1 ps rms at 100 MHz limits the SNR to 64.04 dB', () => {
    expect(snrFromJitter(100e6, 1e-12)).toBeCloseTo(64.04, 2);
  });

  it('flat level: analytic σ_φ² = 2·L·(f_b − f_a)', () => {
    const r = run({ profile: 'flat', flat: -150, f0: 156.25e6, fa: 12e3, fb: 20e6 });
    const phi = Math.sqrt(2 * 1e-15 * (20e6 - 12e3));
    expect(res(r, 'jitter')).toBeCloseTo(phi / (2 * Math.PI * 156.25e6), 25);
  });

  it('matches the independent Python numerical integration', () => {
    expect(res(run({}), 'jitter') / 4.04759003463409e-14).toBeCloseTo(1, 11);
    expect(res(run({}), 'aDb')).toBeCloseTo(-94.90277222980252, 9);
    expect(res(run({ fa: 10 }), 'jitter') / 9.849456449805646e-14).toBeCloseTo(1, 11);
    const pll = run(def.examples!.find((e) => e.id === 'pll-adc')!.state);
    expect(res(pll, 'jitter') / 1.238229595997542e-13).toBeCloseTo(1, 11);
    expect(res(pll, 'snr')).toBeCloseTo(58.00254637471156, 9);
  });

  it('power-law integral: exact at the −10 dB/decade slope and continuous around it', () => {
    expect(powerLawIntegral(1, 10, 1000, -1)).toBeCloseTo(10 * Math.log(100), 12);
    const a = powerLawIntegral(1, 10, 1000, -1 + 1e-9);
    expect(a / (10 * Math.log(100))).toBeCloseTo(1, 7);
    expect(powerLawIntegral(1, 1, 2, 0)).toBeCloseTo(1, 14);
    expect(powerLawIntegral(1, 1, 2, 1)).toBeCloseTo(1.5, 14);
    // splitting the band anywhere gives the same total
    const pts = def.defaults().points;
    const whole = integrate(pts, 30, 3e6).area;
    expect((integrate(pts, 30, 777).area + integrate(pts, 777, 3e6).area) / whole).toBeCloseTo(1, 12);
    expect(levelAt(pts, 31.6227766)).toBeCloseTo(-110, 6);
  });

  it('solve round trip: flat level ↔ jitter', () => {
    for (const flat of [-170, -140, -110]) {
      const st = { ...def.defaults(), profile: 'flat' as const, flat };
      const jitter = res(run({ ...st, solveFor: 'jitter' }), 'jitter');
      expect(res(run({ ...st, solveFor: 'flat', jitter, flat: -100 }), 'flat')).toBeCloseTo(flat, 9);
    }
  });

  it('every error path reports its message', () => {
    const cases: [Partial<PnState>, string][] = [
      [{ f0: 0 }, 'Carrier frequency must be more than 0.'],
      [{ fin: 0 }, 'Input frequency must be more than 0.'],
      [{ tap: -1 }, 'Aperture jitter cannot be negative.'],
      [{ fa: 0 }, 'The lower integration offset must be more than 0.'],
      [{ fa: 1e6, fb: 1e5 }, 'The upper integration offset (100 kHz) must be above the lower one (1 MHz).'],
      [{ points: [] }, 'The phase-noise profile has no points.'],
      [{ points: [{ f: 1e3, l: -100 }, { f: 1e3, l: -120 }] }, 'Two points have the same offset (1 kHz).'],
      [{ points: [{ f: -1, l: -100 }] }, 'Point 1 offset must be more than 0.'],
      [{ profile: 'flat', solveFor: 'flat', jitter: 0 }, 'The target rms jitter must be more than 0.'],
      [{ profile: 'flat', solveFor: 'flat', jitter: 1, f0: 1e9 }, 'The jitter target (1 s) is so large that the flat phase noise would be above 0 dBc/Hz (119.9 dBc/Hz).'],
      [{ profile: 'flat', solveFor: 'flat', jitter: 1e-18, fa: 1, fb: 1e12, f0: 1 }, 'The flat phase noise would be -467.0 dBc/Hz, below the lowest level this calculator accepts (−250 dBc/Hz).'],
      [{ solveFor: 'flat' }, 'Only a single flat phase-noise level can be solved for.'],
      [{ profile: 'flat', flat: -250, f0: 1e12, fa: 1, fb: 2 }, 'The rms jitter would be 7.12e-26 s, outside the range this calculator accepts (1 as to 1 s).'],
      [{ solveFor: 'x' as any }, 'Unknown solve-for choice "x".'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('warnings: band beyond the points, large phase, upper limit above f₀/2', () => {
    expect(run({ fa: 1 }).warnings.join(' ')).toMatch(/below the first point/);
    expect(run({ fb: 1e9, f0: 10e9 }).warnings.join(' ')).toMatch(/above the last point/);
    expect(run({ profile: 'flat', flat: -40 }).warnings.join(' ')).toMatch(/not small/);
    expect(run({ fb: 60e6 }).warnings.join(' ')).toMatch(/above half the carrier/);
    expect(run({}).warnings).toEqual([]);
  });

  it('physics: wider band → more jitter; −20 log N rule for a divided clock', () => {
    expect(res(run({ fb: 50e6, f0: 1e9 }), 'jitter')).toBeGreaterThan(res(run({ fb: 20e6, f0: 1e9 }), 'jitter'));
    const hi = run({ profile: 'flat', flat: -140, f0: 1e9 });
    const lo = run({ profile: 'flat', flat: -140 - 20 * Math.log10(10), f0: 1e8 });
    expect(res(lo, 'jitter') / res(hi, 'jitter')).toBeCloseTo(1, 12);
  });

  it('examples compute, the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    // every example is a full state (review 2026-11-29): compute it without merging defaults
    for (const ex of def.examples!) expect(def.compute(ex.state as PnState).ok, ex.id).toBe(true);
  });

  it('fuzz: 320 random states through runCompute stay finite and recompute stably', () => {
    const r = rng(23);
    const U = (a: number, b: number) => a + (b - a) * r();
    const L = (a: number, b: number) => a * (b / a) ** r();
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const profile = r() < 0.5 ? 'flat' : 'points';
      const n = 1 + Math.floor(r() * 8);
      const st: PnState = {
        ...def.defaults(),
        solveFor: profile === 'flat' && i % 2 ? 'flat' : 'jitter',
        profile,
        f0: L(1, 1e12),
        points: Array.from({ length: n }, () => ({ f: L(1e-3, 1e11), l: U(-250, 0) })),
        flat: U(-250, 0),
        fa: L(1e-3, 1e12),
        fb: L(1e-3, 1e12),
        jitter: L(1e-18, 1),
        fin: L(1, 1e12),
        tap: r() < 0.5 ? 0 : L(1e-16, 1e-6),
      };
      const rep = runCompute(def as any, st);
      if (!rep.ok) {
        expect(rep.error).toBeTruthy();
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const t of rep.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(v).not.toMatch(/NaN|undefined|Infinity/);
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite) && s.x.every(Number.isFinite), g.id).toBe(true);
      const rep2 = def.compute({ ...st, points: st.points.map((p) => ({ ...p })) });
      expect(rep2.ok).toBe(true);
      expect(res(rep2, 'aDb') - res(rep, 'aDb')).toBeCloseTo(0, 8);
    }
    expect(ok).toBeGreaterThan(80);
  });
});
