import { describe, expect, it } from 'vitest';
import { type FzState, def } from '@/calculators/fresnel-zone/def';
import { fresnelCS, fresnelRadius, knifeEdgeLoss, knifeEdgeLossApprox, nuOf } from '@/calculators/fresnel-zone/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<FzState>) => def.compute({ ...def.defaults(), ...p } as FzState);
const C = 299792458;

describe('Fresnel zone — ITU-R P.526-16', () => {
  it('eq. (3) practical units R₁ = 550 √(d₁d₂/((d₁+d₂) f)) agrees with eq. (2) to its rounding (0.45 %)', () => {
    for (const [fMHz, d1, d2] of [[5800, 4, 6], [900, 1, 1], [18000, 7.5, 7.5], [100, 20, 5]]) {
      const exact = fresnelRadius(1, C / (fMHz * 1e6), d1 * 1e3, d2 * 1e3);
      const eq3 = 550 * Math.sqrt((d1 * d2) / ((d1 + d2) * fMHz));
      expect(eq3 / exact).toBeCloseTo(550 / Math.sqrt(C / 1e3), 9); // the 550 is √(c / 10³) = 547.5 rounded
      expect(Math.abs(eq3 / exact - 1)).toBeLessThan(0.0046);
    }
  });

  it('eq. (30): J(0) = 6.02 dB (grazing edge, C = S = 0); Boersma C, S against tabulated values', () => {
    expect(knifeEdgeLoss(0)).toBeCloseTo(20 * Math.log10(2), 9);
    // Abramowitz & Stegun Table 7.7: C(1) = 0.77989 34, S(1) = 0.43825 91; C(2) = 0.48825 34, S(2) = 0.34341 57
    const [c1, s1] = fresnelCS(1);
    expect(c1).toBeCloseTo(0.7798934, 6);
    expect(s1).toBeCloseTo(0.4382591, 6);
    const [c2, s2] = fresnelCS(-2);
    expect(c2).toBeCloseTo(-0.4882534, 6);
    expect(s2).toBeCloseTo(-0.3434157, 6);
  });

  it('eq. (31) is within 0.5 dB of eq. (30) for ν > −0.7, and 0 dB at ν ≤ −0.78', () => {
    for (let nu = -0.7; nu <= 5; nu += 0.1) expect(Math.abs(knifeEdgeLossApprox(nu) - knifeEdgeLoss(nu))).toBeLessThan(0.5);
    expect(knifeEdgeLossApprox(-0.8)).toBe(0);
    // ν = −√2 · c / r₁: the 60 % rule is ν = −0.85
    expect(nuOf(-0.6 * 10, 0.05, 1e3, 1e3) / (-0.6 * Math.SQRT2 * 10 / fresnelRadius(1, 0.05, 1e3, 1e3))).toBeCloseTo(1, 12);
  });

  it('Rappaport (Wireless Communications, ex. 4.8): λ = 1/3 m, 1 km + 1 km, edge 25 m above the ray → ν = 2.74, ≈ 22 dB', () => {
    const r = run(def.examples!.find((e) => e.id === 'knife-900')!.state);
    expect(r.results.find((x) => x.key === 'top')!.display).toBe('75 m'); // h_o = 75 m, bulge 0.8 mm at k = 100
    expect(res(r, 'nu')).toBeCloseTo(2.7386, 3);
    expect(res(r, 'j')).toBeCloseTo(21.74, 1);
    expect(res(r, 'jApprox')).toBeCloseTo(21.64, 1);
  });

  it('matches the independent Python calculation (Simpson-integrated Fresnel integrals)', () => {
    expect(knifeEdgeLoss(2.74)).toBeCloseTo(21.745219143881492, 3);
    expect(knifeEdgeLoss(-1)).toBeCloseTo(-1.0010460379152186, 3);
    expect(knifeEdgeLossApprox(2.74)).toBeCloseTo(21.648700324591413, 9);
    const r = run({});
    expect(res(r, 'clr')).toBeCloseTo(77.10048929118153, 7);
    expect(res(r, 'j')).toBeCloseTo(-1.238733599737175, 3);
    expect(res(r, 'nu')).toBeCloseTo(-1.090365576211905, 9);
  });
});

describe('Fresnel zone — solving', () => {
  it('h_t, h_r and h_o round trips recover the clearance target to 1e-6', () => {
    const r = rng(5);
    for (let i = 0; i < 40; i++) {
      const base: Partial<FzState> = { f: 1e9 + 2e10 * r(), d: 2e3 + 4e4 * r(), ht: 50 + 200 * r(), hr: 50 + 200 * r(), ho: 20 * r(), k: 4 / 3, kPreset: 'std', clr: 40 + 80 * r() };
      base.d1 = base.d! * (0.1 + 0.8 * r());
      for (const sv of ['ht', 'hr', 'ho'] as const) {
        const s = run({ ...base, solveFor: sv });
        if (!s.ok) continue;
        const back = run({ ...base, solveFor: 'clr', [sv]: res(s, sv) });
        expect(Math.abs(res(back, 'clr') - base.clr!)).toBeLessThan(1e-6);
      }
    }
  });

  it('physics: clearance grows with frequency, zone n scales as √n, bulge lowers the clearance at low k', () => {
    expect(res(run({ f: 10e9 }), 'clr')).toBeGreaterThan(res(run({ f: 2e9 }), 'clr'));
    expect(res(run({ n: 4 }), 'rn') / res(run({ n: 1 }), 'rn')).toBeCloseTo(2, 12);
    expect(res(run({ k: 2 / 3, kPreset: 'sub' }), 'clr')).toBeLessThan(res(run({}), 'clr'));
    expect(res(run({ d1: 5e3 }), 'rnMid')).toBeCloseTo(res(run({ d1: 5e3 }), 'rn'), 12);
  });
});

describe('Fresnel zone — warnings and errors (§5b)', () => {
  it('obstructed, partial, steep-angle, near-antenna and low-frequency warnings', () => {
    expect(run(def.examples!.find((e) => e.id === 'lora-hill')!.state).warnings.some((w) => w.includes('obstructed'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'wifi-roof')!.state).warnings.some((w) => w.includes('of the first Fresnel zone is clear'))).toBe(true);
    expect(run({ d: 1e3, d1: 100, ho: 400 }).warnings.some((w) => w.includes('0.2 rad'))).toBe(true);
    expect(run({ f: 1e6, d: 200, d1: 2 }).warnings.some((w) => w.includes('d₁, d₂ ≫ r'))).toBe(true);
    expect(run({ f: 10e6 }).warnings.some((w) => w.includes('ground-wave'))).toBe(true);
    expect(run({ solveFor: 'ho', clr: 60 }).status?.text).toBe('CLEAR');
  });

  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<FzState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ d1: 12e3 }, 'The obstacle (12 km from the Tx) must lie between the two antennas, which are 10 km apart.');
    err({ solveFor: 'ht', hr: 300, clr: 60 }, 'The Tx antenna height for 60 % clearance would be below the datum (−156.5 m): even at 0 m the ray passes the obstacle higher than that.');
    err({ solveFor: 'ho', ht: 0, hr: 0, clr: 60 }, 'No obstacle height gives 60 % clearance: even flat ground at 4 km leaves less clearance than that.');
    err({ solveFor: 'hr', d1: 1, ho: 1000, clr: 100 }, '100 % clearance would need an antenna height of 9702 km, more than the largest height this calculator accepts (20 km).');
    // a negative target: the message must not claim the ray clears the obstacle (review 2026-11-29)
    expect(run({ solveFor: 'ht', hr: 300, clr: -60 }).error).toMatch(/below the datum \(.*\): even at 0 m the ray passes the obstacle higher than that\.$/);
    err({ f: 0 }, 'Frequency must be more than 0.');
    err({ d: 0 }, 'Path length must be more than 0.');
    err({ n: 1.5 }, 'Fresnel zone number must be a whole number of at least 1.');
    err({ k: 0 }, 'Earth-radius factor must be more than 0.');
    err({ ho: -1 }, 'Obstacle height cannot be negative.');
    err({ ht: Number.NaN }, 'Tx antenna height is not a number.');
    err({ solveFor: 'q' as never }, 'Unknown solve-for choice "q".');
  });
});

describe('Fresnel zone — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });

  it('fuzz: 360 random states through runCompute never throw and stay finite and in range', () => {
    const ok = fuzz(def, 360, 777, (st, rnd) => {
      st.d = 10 ** (2 + 4 * rnd());
      st.d1 = st.d * (0.02 + 0.96 * rnd());
      for (const k of ['ht', 'hr', 'ho'] as const) if (rnd() < 0.8) st[k] = 500 * rnd();
      st.clr = -100 + 300 * rnd();
    });
    expect(ok).toBeGreaterThan(200);
    const r = rng(3);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
});
