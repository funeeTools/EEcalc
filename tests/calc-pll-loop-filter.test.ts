import { describe, expect, it } from 'vitest';
import { type PllState, def } from '@/calculators/pll-loop-filter/def';
import { coeffs, crossover, design, phaseMargin } from '@/calculators/pll-loop-filter/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<PllState>) => def.compute({ ...def.defaults(), ...p } as PllState);
const det = (r: { details?: Record<string, unknown> }) => r.details as any;

describe('PLL — published method and independent checks', () => {
  // No worked example with all numbers could be checked against the book or the app note here, so the checks
  // are the defining properties of the method plus an independent circuit-level Python model.
  it('Keese AN-1001 2nd-order design: T1 = (sec φ − tan φ)/ω_c, T2 = 1/(ω_c² T1), |G(jω_c)| = 1, phase margin φ', () => {
    const K = (2.5e-3 * 40e6) / 240;
    const wc = 2 * Math.PI * 100e3;
    const phi = (50 * Math.PI) / 180;
    const d = design(K, wc, phi, false, 0);
    expect(d.t1 * wc).toBeCloseTo(1 / Math.cos(phi) - Math.tan(phi), 12);
    expect(d.t2 * wc * wc * d.t1).toBeCloseTo(1, 12);
    const c = coeffs(d.parts!);
    expect(crossover(K, c)! / wc).toBeCloseTo(1, 10);
    expect(phaseMargin(K, c, wc)).toBeCloseTo(50, 9);
  });
  it('Banerjee 3rd-order parts reproduce A0, A1, A2 and T2 and hit f_c and φ exactly', () => {
    const K = (5e-3 * 50e6) / 2400;
    const wc = 2 * Math.PI * 20e3;
    const d = design(K, wc, (55 * Math.PI) / 180, true, 0.5);
    const c = coeffs(d.parts!);
    expect(c.a0 / d.a0).toBeCloseTo(1, 12);
    expect(c.a1 / d.a1).toBeCloseTo(1, 12);
    expect(c.a2 / d.a2).toBeCloseTo(1, 12);
    expect(c.t2 / d.t2).toBeCloseTo(1, 12);
    expect(crossover(K, c)! / wc).toBeCloseTo(1, 10);
    expect(phaseMargin(K, c, wc)).toBeCloseTo(55, 9);
  });
  it('matches the independent Python circuit model (crossover, phase margin, simulated lock time)', () => {
    const r = run({});
    // Python: complex nodal impedance of the E24 filter, bisection on |G| = 1
    expect(det(r).fc).toBeCloseTo(101850.88508750971, 4);
    expect(det(r).pm).toBeCloseTo(48.9851436092016, 9);
    // Python: RK4 on the capacitor voltages and VCO of the linear loop, 10 MHz step to 1 kHz
    expect(det(r).lock / 2.0258e-5).toBeCloseTo(1, 2);
    const r3 = run(def.examples!.find((x) => x.id === 'design-3')!.state);
    expect(det(r3).lock / 1.3159e-4).toBeCloseTo(1, 2);
  });
});

describe('PLL — solving', () => {
  it('design → analysis round trip recovers f_c and φ to 1e-6 (ideal parts, both orders)', () => {
    const r = rng(21);
    for (let i = 0; i < 40; i++) {
      const st: Partial<PllState> = { order: r() < 0.5 ? '2' : '3', series: 'ideal', fpd: 1e6 * (1 + 50 * r()), n: 10 + 3000 * r(), icp: 1e-4 + 5e-3 * r(), kvco: 5e6 + 1e8 * r(), pm: 35 + 30 * r(), t31: 0.1 + 0.5 * r() };
      st.fc = st.fpd! / (15 + 100 * r());
      const d = run({ ...st, solveFor: 'c1' });
      expect(d.ok, JSON.stringify(st)).toBe(true);
      const parts = det(d).parts;
      const a = run({ ...st, ...parts, solveFor: 'fc' });
      expect(res(a, 'fc') / st.fc!).toBeCloseTo(1, 6);
      expect(res(a, 'pm')).toBeCloseTo(st.pm!, 6);
    }
  });
  it('E-series rounding moves the as-built loop by a little; the table shows each part’s error', () => {
    const r = run({});
    expect(Math.abs(res(r, 'fcBuilt') / 100e3 - 1)).toBeLessThan(0.05);
    expect(Math.abs(res(r, 'pmBuilt') - 50)).toBeLessThan(3);
    expect(r.tables[0].rows.length).toBe(3);
  });
  it('physics: more charge-pump current widens the loop; the extra pole attenuates spurs', () => {
    const a = run({ solveFor: 'fc' });
    const b = run({ solveFor: 'fc', icp: 5e-3 });
    expect(res(b, 'fc')).toBeGreaterThan(res(a, 'fc'));
    const t = run({ order: '3', solveFor: 'c1' });
    expect(res(t, 'spurPole')).toBeGreaterThan(10);
    expect(res(t, 'gRef')).toBeLessThan(res(run({ solveFor: 'c1' }), 'gRef'));
  });
});

describe('PLL — warnings and errors (§5b)', () => {
  it('low phase margin, wide loop and unstable loop messages', () => {
    expect(run(def.examples!.find((x) => x.id === 'low-pm')!.state).warnings[0]).toContain('strong ringing');
    expect(run(def.examples!.find((x) => x.id === 'wide')!.state).warnings[0]).toContain('above f_PD/10');
    const u = run({ order: '3', solveFor: 'fc', r3: 1e5, c3: 1e-8 });
    expect(u.status?.text).toBe('UNSTABLE');
    expect(u.warnings[0]).toContain('unstable');
  });
  it('switching the filter order goes back to design', () => {
    const s: any = { ...def.defaults(), solveFor: 'fc' };
    (def.fields[1] as any).fields[0].apply('3', s, s);
    expect(s.solveFor).toBe('c1');
  });
  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<PllState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ order: '3', pm: 45, t31: 1 }, 'Pole ratio must be more than 0 and at most 0.95.');
    err({ fc: 6e6 }, 'The loop bandwidth (6 MHz) is not below the phase-detector frequency divided by π (3.183 MHz).');
    err({ fc: 1e-2, series: 'ideal' }, 'R1 would be 173.8 µΩ, less than a buildable part (10 mΩ).');
    err({ solveFor: 'fc', c1: 1, c2: 1, icp: 1e-9, kvco: 1, n: 1e7 }, 'The loop gain never crosses 0 dB between 1 mHz and 10 THz with these parts.');
    err({ pm: 95 }, 'Phase margin must be between 0° and 90°.');
    err({ fc: 0 }, 'Loop bandwidth must be more than 0.');
    err({ order: '3', t31: 0 }, 'Pole ratio must be more than 0 and at most 0.95.');
    err({ solveFor: 'fc', c1: 0 }, 'C1 must be more than 0.');
    err({ icp: 0 }, 'Charge-pump current must be more than 0.');
    err({ n: 0.5 }, 'Feedback divider must be 1 or more.');
    err({ order: '4' as never }, 'Unknown filter order "4".');
    err({ solveFor: 'x' as never }, 'Unknown solve-for choice "x".');
  });
});

describe('PLL — review regressions', () => {
  it('a fast R3–C3 pole does not destabilise the lock-time simulation (R3 = 100 Ω, C3 = 10 pF → ≈ 21 µs)', () => {
    const r = run({ solveFor: 'fc', order: '3', r3: 100, c3: 10e-12 });
    expect(det(r).lock * 1e6).toBeCloseTo(21.0, 1);
    expect(r.warnings.some((w) => w.includes('has not settled'))).toBe(false);
    expect(det(run({ solveFor: 'fc', order: '3', r3: 300, c3: 10e-12 })).lock * 1e6).toBeCloseTo(21.1, 1);
  });
  it('pole ratios near 1 are refused or warned about, never "designed" into absurd parts', () => {
    const r = run({ order: '3', t31: 0.95, pm: 55 });
    expect(r.warnings.some((w) => w.startsWith('C3 ('))).toBe(true);
    expect(r.warnings.some((w) => w.startsWith('R3 ('))).toBe(true);
    expect(run({ order: '3', t31: 1, pm: 55 }).error).toBe('Pole ratio must be more than 0 and at most 0.95.');
  });
  it('bandwidths from f_PD/π up are refused (text and check agree); f_PD/3.5 only warns', () => {
    expect(run({ fc: 10e6 / 2.1 }).ok).toBe(false);
    const w = run({ fc: 10e6 / 3.5 });
    expect(w.ok).toBe(true);
    expect(w.warnings.some((x) => x.includes('above f_PD/10'))).toBe(true);
  });
});

describe('PLL — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 320 random states through runCompute', () => {
    const ok = fuzz(def, 320, 41, (st, rnd) => {
      st.fc = st.fpd / 10 ** (1 + 2 * rnd());
      st.pm = 20 + 65 * rnd();
      st.n = 10 ** (4 * rnd());
    });
    expect(ok).toBeGreaterThan(200);
    const r = rng(6);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  }, 60000);
});
