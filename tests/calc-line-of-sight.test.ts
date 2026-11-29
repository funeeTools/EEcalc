import { describe, expect, it } from 'vitest';
import { type LosState, def } from '@/calculators/line-of-sight/def';
import { bulge, fresnelRadius, heightForHorizon, horizon } from '@/calculators/line-of-sight/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<LosState>) => def.compute({ ...def.defaults(), ...p } as LosState);

describe('line of sight — published values', () => {
  it('ITU-R P.526-16 §1: a_e = 8500 km basis; the 4.12 √h (k = 4/3) and 3.57 √h (k = 1) km rules', () => {
    for (const h of [1, 10, 100, 1000]) {
      expect(horizon(h, 4 / 3) / 1e3 / Math.sqrt(h)).toBeCloseTo(4.12, 2);
      expect(horizon(h, 1) / 1e3 / Math.sqrt(h)).toBeCloseTo(3.57, 2);
    }
    // P.526 §1: "an equivalent Earth radius of 8 500 km may be taken as a basis" ≈ k = 4/3 × 6371 km
    expect(res(run({}), 'ae') / 1e3).toBeCloseTo(8494.67, 1);
    // P.530 / P.452 practical bulge b[m] = d1 d2 / (12.74 k), d in km
    expect(bulge(10e3, 25e3, 4 / 3)).toBeCloseTo((10 * 15) / (12.742 * (4 / 3)), 3);
  });

  it('matches the independent Python calculation (60-digit tangent lengths)', () => {
    expect(horizon(100, 4 / 3)).toBeCloseTo(41218.240298781864, 6);
    const r = run({});
    expect(res(r, 'dLos')).toBeCloseTo(42032.37395492852, 5);
    expect(res(r, 'b')).toBeCloseTo(8.829069219902685, 9);
    expect(res(r, 'hObs')).toBeCloseTo(10.604623647158855, 8);
    expect(res(r, 'r1')).toBeCloseTo(17.610511888230768, 9);
  });

  it('horizons are slant tangent lengths; the ground arc a_e·acos(a_e/(a_e+h)) is given too (0.78 % shorter at 100 km)', () => {
    const r = run({ h1: 100e3, h2: 0, d: 1e6, x: 5e5, kPreset: 'std', k: 4 / 3 });
    const ae = (4 / 3) * 6371e3;
    expect(res(r, 'dLosArc')).toBeCloseTo(ae * Math.acos(ae / (ae + 100e3)), 3);
    expect(1 - res(r, 'dLosArc') / res(r, 'dLos')).toBeCloseTo(0.0078, 4);
  });
});

describe('line of sight — solving', () => {
  it('h₁ and h₂ round trips recover the target distance to 1e-6', () => {
    const r = rng(11);
    for (let i = 0; i < 40; i++) {
      const k = 0.5 + 2 * r();
      const h2 = 1 + 500 * r();
      const target = horizon(h2, k) + 1e3 + 1e5 * r();
      for (const sv of ['h1', 'h2'] as const) {
        const st = sv === 'h1' ? { solveFor: sv, h2, k, kPreset: 'custom', dLos: target } : { solveFor: sv, h1: h2, k, kPreset: 'custom', dLos: target };
        const s = run(st as Partial<LosState>);
        expect(s.ok).toBe(true);
        const back = run({ ...st, solveFor: 'dLos', [sv]: res(s, sv) } as Partial<LosState>);
        expect(res(back, 'dLos') / target).toBeCloseTo(1, 9);
      }
    }
    expect(heightForHorizon(horizon(37.5, 4 / 3), 4 / 3)).toBeCloseTo(37.5, 9);
  });

  it('physics: horizon grows as √h, falls with smaller k; bulge largest at mid-path', () => {
    expect(horizon(400, 4 / 3) / horizon(100, 4 / 3)).toBeCloseTo(2, 3);
    expect(horizon(50, 2 / 3)).toBeLessThan(horizon(50, 1));
    expect(bulge(12.5e3, 25e3, 4 / 3)).toBeGreaterThan(bulge(10e3, 25e3, 4 / 3));
    expect(fresnelRadius(1, 0.05, 0, 1e3)).toBe(0);
    expect(res(run({ h1: 0, h2: 0 }), 'dLos')).toBe(0);
  });
});

describe('line of sight — warnings, errors (§5b)', () => {
  it('beyond the horizon, low clearance, steep path, high antenna and low frequency are warned', () => {
    const far = run({ d: 60e3, x: 30e3 });
    expect(far.status?.text).toBe('BEYOND HORIZON');
    expect(far.warnings.some((w) => w.includes('beyond the line-of-sight distance'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'marine-vhf')!.state).warnings.some((w) => w.includes('Fresnel clearance is not met'))).toBe(true);
    expect(run({ h2: 5e3, d: 20e3 }).warnings.some((w) => w.includes('nearly horizontal path'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'adsb')!.state).warnings.some((w) => w.includes('constant k'))).toBe(true);
    expect(run({ f: 14e6 }).warnings.some((w) => w.includes('ground-wave'))).toBe(true);
  });

  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<LosState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'h2', h1: 100, dLos: 30e3 }, 'Antenna 1 alone already sees 41.22 km to its horizon, more than the line-of-sight distance (30 km), so no antenna 2 height gives exactly that distance.');
    err({ solveFor: 'h1', h2: 10, dLos: 3e6 }, 'A line-of-sight distance of 3000 km would need antenna 1 at 509.9 km, more than the largest height this calculator accepts (100 km).');
    err({ x: 30e3 }, 'The point from antenna 1 (30 km) must lie on the path, between 0 and the path length (25 km).');
    err({ k: 0 }, 'Earth-radius factor must be more than 0.');
    err({ h1: -1 }, 'Antenna 1 height cannot be negative.');
    err({ d: 0 }, 'Path length must be more than 0.');
    err({ f: 0 }, 'Frequency must be more than 0.');
    err({ p: -5 }, 'Required clearance cannot be negative.');
    err({ solveFor: 'h1', dLos: -1 }, 'Line-of-sight distance cannot be negative.');
    err({ h2: Number.NaN }, 'Antenna 2 height is not a number.');
    err({ solveFor: 'x' as never }, 'Unknown solve-for choice "x".');
  });
});

describe('line of sight — examples and fuzz', () => {
  it('every example computes; the first equals the defaults; presets follow k', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
    const s = { ...def.defaults(), k: 1.5 };
    def.sync!(s);
    expect(s.kPreset).toBe('custom');
  });

  it('fuzz: 360 random states through runCompute never throw and stay finite and in range', () => {
    const ok = fuzz(def, 360, 4242, (st, rnd) => {
      st.d = 10 ** (2 + 4 * rnd());
      st.x = st.d * rnd();
      if (rnd() < 0.7) st.h1 = 300 * rnd();
      if (rnd() < 0.7) st.h2 = 300 * rnd();
      if (st.solveFor !== 'dLos') st.dLos = horizon(st.solveFor === 'h1' ? st.h2 : st.h1, st.k) + 1e5 * rnd();
    });
    expect(ok).toBeGreaterThan(300);
    const r = rng(9);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
});
