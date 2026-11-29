import { describe, expect, it } from 'vitest';
import { type DopplerState, def } from '@/calculators/doppler-shift/def';
import { R_EARTH, orbitSpeed, passCos, shift, shiftExact, zenithRate } from '@/calculators/doppler-shift/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<DopplerState>) => def.compute({ ...def.defaults(), ...p } as DopplerState);
const C = 299792458;

describe('Doppler — published values', () => {
  it('Skolnik, Introduction to Radar Systems §3.1: f_d [Hz] = 1.03 v_r [kt] / λ [m] for a radar', () => {
    for (const [f, kt] of [[9.4e9, 100], [3e9, 500], [35e9, 20]]) {
      const lambda = C / f;
      expect(shift('radar', f, (kt * 1852) / 3600, 1) / ((1.03 * kt) / lambda)).toBeCloseTo(1, 2);
    }
    // one-way is half the radar shift
    expect(shift('link', 1e9, 30, 0.5) * 2).toBeCloseTo(shift('radar', 1e9, 30, 0.5), 12);
  });

  it('matches the independent Python calculation (60-digit relativistic reference)', () => {
    const r = run({});
    expect(res(r, 'fd')).toBeCloseTo(4402.765685137846, 8);
    const leo = run(def.examples!.find((e) => e.id === 'leo-pass')!.state);
    expect(res(leo, 'fd')).toBeCloseTo(10028.488981704744, 6);
    expect(res(leo, 'fdMax')).toBeCloseTo(10183.194589025974, 6);
    expect(orbitSpeed(550e3)).toBeCloseTo(7588.998, 2);
    // relativistic: two-way exact (1+βc)/(1−βc), second-order term 2β²c² f
    const b = 1e-3;
    expect(shiftExact('radar', 1e9, b * C, 1) - shift('radar', 1e9, b * C, 1)).toBeCloseTo(2 * b * b * 1e9, -1);
    // one-way moving source: f/(γ(1−βcosθ)) − f, transverse (θ = 90°) gives −β²f/2 to second order
    expect(shiftExact('link', 1e9, 1e-3 * C, 0) / (-0.5e-6 * 1e9)).toBeCloseTo(1, 5);
  });

  it('zenith shift rate equals K f/c times the numeric second derivative of the range (review 2026-11-29)', () => {
    for (const h of [550e3, 20200e3]) {
      const v = orbitSpeed(h);
      const rs = R_EARTH + h;
      const w = v / rs;
      // overhead pass: satellite at central angle ωt from the station's zenith
      const rho = (t: number) => Math.hypot(rs * Math.sin(w * t), rs * Math.cos(w * t) - R_EARTH);
      const dt = 0.5;
      const acc = (rho(dt) - 2 * rho(0) + rho(-dt)) / (dt * dt);
      expect(zenithRate('link', 437e6, v, h) / ((437e6 / C) * acc)).toBeCloseTo(1, 4); // central difference, dt = 0.5 s
    }
    const leo = run(def.examples!.find((e) => e.id === 'leo-pass')!.state);
    expect(res(leo, 'rate')).toBeCloseTo(140.5, 1);
  });

  it('exact one-way shift for a moving receiver: γ f (1 + β cos θ) − f', () => {
    const b = 1e-3;
    const g = 1 / Math.sqrt(1 - b * b);
    expect(shiftExact('link', 1e9, b * C, 0.3, 'rx')).toBeCloseTo(1e9 * (g * (1 + 0.3 * b) - 1), 1);
    expect(shiftExact('link', 1e9, b * C, 0, 'rx')).toBeGreaterThan(0); // transverse: receiver time dilation → blue shift
    expect(shiftExact('link', 1e9, b * C, 0, 'tx')).toBeLessThan(0);
  });

  it('satellite pass geometry: cos θ = R cos ε / (R + h); zero shift overhead', () => {
    expect(passCos(550e3, Math.PI / 2)).toBeCloseTo(0, 12);
    expect(passCos(0, 0)).toBeCloseTo(1, 12);
    expect(res(run({ geom: 'pass', elev: 90, mode: 'link', v: 7589 }), 'fd')).toBeCloseTo(0, 6);
  });
});

describe('Doppler — solving', () => {
  it('speed, frequency and angle round trips recover the shift to 1e-6', () => {
    const r = rng(17);
    for (let i = 0; i < 40; i++) {
      const base: Partial<DopplerState> = { mode: r() < 0.5 ? 'radar' : 'link', geom: 'angle', f: 1e8 + 1e11 * r(), v: 1 + 1e3 * r(), theta: 170 * r() };
      if (Math.abs(base.theta! - 90) < 2) continue;
      const fd = res(run({ ...base, solveFor: 'fd' }), 'fd');
      for (const sv of ['v', 'f', 'theta'] as const) {
        const s = run({ ...base, solveFor: sv, fd });
        expect(s.ok, sv).toBe(true);
        expect(Math.abs(res(run({ ...base, solveFor: 'fd', [sv]: res(s, sv) }), 'fd') / fd - 1)).toBeLessThan(1e-9);
      }
    }
  });

  it('physics: shift linear in v and f, odd about 90°, receding is negative', () => {
    expect(res(run({ v: 20 }), 'fd') / res(run({ v: 10 }), 'fd')).toBeCloseTo(2, 12);
    expect(res(run({ theta: 120 }), 'fd')).toBeCloseTo(-res(run({ theta: 60 }), 'fd'), 9);
    expect(res(run({ theta: 90 }), 'fd')).toBeCloseTo(0, 12);
  });
});

describe('Doppler — warnings and errors (§5b)', () => {
  it('near-crossing, relativistic and orbit-speed warnings', () => {
    expect(run({ theta: 88 }).warnings.some((w) => w.includes('almost across the line of sight'))).toBe(true);
    expect(run({ v: 0.05 * C }).warnings.some((w) => w.includes('use the exact (relativistic) shift'))).toBe(true);
    expect(run({ geom: 'pass', v: 3000 }).warnings.some((w) => w.includes('circular-orbit speed'))).toBe(true);
    expect(run({ ...def.examples!.find((e) => e.id === 'leo-pass')!.state, f: 2.2e9 }).notes.some((n) => n.includes('gravitational'))).toBe(true);
    expect(run({}).notes.some((n) => n.includes('negligible'))).toBe(true);
  });

  it('switching to a satellite pass while solving the angle falls back to the shift', () => {
    const s = { ...def.defaults(), solveFor: 'theta' as const };
    (def.fields[1] as any).fields[0].apply('pass', s, s);
    expect(s.solveFor).toBe('fd');
  });

  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<DopplerState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'v', theta: 90, fd: 100 }, 'At an angle of 90° the motion is across the line of sight and causes no shift, so the speed cannot be found from it.');
    err({ solveFor: 'v', theta: 30, fd: -100 }, 'The Doppler shift (−100 Hz) is negative, which means moving away, but the angle (30°) points the motion toward the station.');
    err({ solveFor: 'theta', fd: 1e5 }, 'The Doppler shift (100 kHz) is larger than this speed (27.778 m/s) can cause even head-on (4.4707 kHz).');
    err({ solveFor: 'theta', v: 0 }, 'With a speed of 0 there is no Doppler shift, so the angle cannot be found from it.');
    err({ solveFor: 'f', v: 0 }, 'With a speed of 0 there is no Doppler shift, so the frequency cannot be found from it.');
    err({ solveFor: 'f', fd: 0 }, 'A Doppler shift of 0 with a moving target would need a frequency of 0.');
    err({ solveFor: 'v', fd: 1e12 }, 'A shift of 1 THz would need a speed of 6309200 km/s, more than this calculator accepts (10⁸ m/s).');
    err({ solveFor: 'v', geom: 'pass', elev: 90, fd: 100 }, 'At 90° elevation the satellite is overhead and moving across the line of sight, so its shift is zero and the speed cannot be found from it.');
    err({ f: 0 }, 'Carrier frequency must be more than 0.');
    err({ v: -1 }, 'Speed cannot be negative.');
    err({ v: C }, 'Speed must be less than the speed of light.');
    err({ theta: 200 }, 'Angle to line of sight must be between 0° and 180°.');
    err({ geom: 'pass', alt: 0 }, 'Orbit altitude must be more than 0.');
    err({ geom: 'pass', elev: 95 }, 'Elevation must be between 0° and 90°.');
    err({ mode: 'x' as never }, 'Unknown geometry "x".');
    err({ f: Number.NaN }, 'Carrier frequency is not a number.');
  });
});

describe('Doppler — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });

  it('fuzz: 360 random states through runCompute never throw and stay finite and in range', () => {
    const ok = fuzz(def, 360, 99, (st, rnd) => {
      st.v = 10 ** (-1 + 5 * rnd());
      if (st.solveFor !== 'fd') st.fd = (rnd() < 0.5 ? -1 : 1) * 10 ** (5 * rnd());
    });
    expect(ok).toBeGreaterThan(150);
    const r = rng(1);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  });
});
