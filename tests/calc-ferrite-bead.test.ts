import { describe, expect, it } from 'vitest';
import { def, type BeadState } from '@/calculators/ferrite-bead/def';
import { fitDatasheet, optimumDamping, selfResonance, zBead } from '@/calculators/ferrite-bead/model';
import type { CalcReport } from '@/core/calc/types';
import { abs } from '@/core/math/complex';
import { fuzz } from './fuzz-gen3';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<BeadState>) => def.compute({ ...def.defaults(), ...p });

describe('ferrite bead — references', () => {
  it('AN-1368 worked example (BMB2A1000LN2): L from X_L 233 Ω at 30.7 MHz, C_p from |X_C| 118.1 Ω at 803 MHz, peak = R_dc + R_ac', () => {
    expect(233 / (2 * Math.PI * 30.7e6)).toBeCloseTo(1.208e-6, 9);
    expect(1 / (2 * Math.PI * 803e6 * 118.1)).toBeCloseTo(1.678e-12, 14);
    const p = { l: 1.208e-6, cp: 1.678e-12, rac: 1082, rdc: 0.3 };
    const f0 = selfResonance(p.l, p.cp);
    expect(abs(zBead(p, f0))).toBeCloseTo(1082.3, 9);
    // the page's AN-1368 example (50 Ω / 50 Ω, 100 MHz) against the Python re-implementation
    const r = run(def.examples!.find((e) => e.id === 'an1368')!.state);
    expect(res(r, 'zf')).toBeCloseTo(1040.9163856999412, 8);
    expect(res(r, 'ilF')).toBeCloseTo(21.118451430331625, 10);
  });
  it('matches the Python re-implementation (bisection fit, dense-grid peak) for the default Würth 742792040 filter', () => {
    const r = run({});
    expect(res(r, 'l')).toBeCloseTo(1.029750838196588e-6, 17);
    expect(res(r, 'cp')).toBeCloseTo(1.093265368281629e-12, 22);
    expect(res(r, 'gpk')).toBeCloseTo(14.731566580102271, 9);
    expect(res(r, 'ilF')).toBeCloseTo(44.86970963493505, 10);
    expect(res(r, 'zf')).toBeCloseTo(12.943961332972393, 10);
    // bias point of the 742792510 (|Z(100 MHz)| 70 → 15 Ω, AN-1368)
    const b = run(def.examples!.find((e) => e.id === 'bias')!.state);
    expect(res(b, 'l')).toBeCloseTo(1.3575760966083322e-7, 18);
    expect(res(b, 'lEff')).toBeCloseTo(2.4013351028279238e-8, 18);
  });
  it('the datasheet fit reproduces |Z| at 100 MHz and the peak exactly', () => {
    const f = fitDatasheet(300, 450, 250e6, 0.15);
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(abs(zBead(f.p, 100e6))).toBeCloseTo(300, 9);
    expect(abs(zBead(f.p, 250e6))).toBeCloseTo(450, 9);
    expect(selfResonance(f.p.l, f.p.cp)).toBeCloseTo(250e6, 0);
  });
  it('Erickson & Maksimović optimum R–C_b damping matches a direct minimisation (Python: n = 1 → 1.4463 R₀, peak 2.4495 R₀; n = 4 → 0.6120 R₀, 0.8660 R₀)', () => {
    const a = optimumDamping(1e-6, 1e-6, 1);
    expect(a.rOpt).toBeCloseTo(1.4463, 2);
    expect(a.zPeak).toBeCloseTo(2.4494864635608304, 5);
    const b = optimumDamping(1e-6, 1e-6, 4);
    expect(b.rOpt).toBeCloseTo(0.612, 3);
    expect(b.zPeak).toBeCloseTo(0.8660251792933945, 6);
  });
});

describe('ferrite bead — physics', () => {
  it('bead alone never gains; the LC filter peaks near √(LC); damping lowers the peak', () => {
    const alone = run({ c: 0 });
    expect(res(alone, 'gpk')).toBeLessThanOrEqual(1e-9);
    const r = run({});
    const fpk = res(r, 'fpk');
    expect(fpk / res(r, 'fres')).toBeGreaterThan(0.9);
    expect(fpk / res(r, 'fres')).toBeLessThan(1.1);
    const d = run({ damping: 'rc', rd: res(r, 'rOpt'), cd: 4e-6 });
    expect(res(d, 'gpk')).toBeLessThan(res(r, 'gpk') - 10);
  });
  it('DC bias lowers L and |Z|; a heavy load damps the resonance', () => {
    const a = run({ bias: 'pct', kL: 30 });
    expect(res(a, 'lEff') / res(a, 'l')).toBeCloseTo(0.3, 12);
    expect(res(a, 'zf')).toBeLessThan(res(run({}), 'zf'));
    expect(res(run({ rl: 1 }), 'gpk')).toBeLessThan(res(run({ rl: 1e4 }), 'gpk'));
  });
  it('a lossy capacitor (ESR above √(L/C)) damps the peak by itself', () => {
    const r = run(def.examples!.find((e) => e.id === 'esr')!.state);
    expect(res(r, 'gpk')).toBeLessThan(0.05);
  });
});

describe('ferrite bead — solve for the damping resistor', () => {
  it('round trip for every damping network: solved R_d fed back gives the target peak to 1e-6 dB', () => {
    for (const [damping, gpk] of [['rc', 1], ['rc', 3], ['par', 2], ['esr', 4]] as const) {
      const r = run({ solveFor: 'rd', damping, gpk, cd: 4.7e-6 });
      expect(r.ok, `${damping} ${r.error}`).toBe(true);
      const rd = res(r, 'rd');
      const back = run({ solveFor: 'gpk', damping, rd, cd: 4.7e-6 });
      expect(Math.abs(res(back, 'gpk') - gpk)).toBeLessThan(1e-6);
    }
  });
  it('switching damping to none returns to the analysis', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [x])).find((x) => x.kind === 'select' && x.key === 'damping');
    const st = { ...def.defaults(), solveFor: 'rd' } as BeadState;
    if (f && f.kind === 'select') f.apply!('none', st, st);
    expect(st.solveFor).toBe('gpk');
  });
});

describe('ferrite bead — warnings', () => {
  it('peaking, missing bias derating, over-rated current, small damping C, GHz parasitic note', () => {
    expect(run({}).warnings.some((w) => w.includes('resonate'))).toBe(true);
    expect(run({ idc: 0.6 }).warnings.some((w) => w.includes('no bias derating'))).toBe(true);
    expect(run({ idc: 2 }).warnings.some((w) => w.includes('exceeds the bead’s rated current'))).toBe(true);
    expect(run({ damping: 'rc', rd: 0.6, cd: 1.5e-6 }).warnings.some((w) => w.includes('not much larger'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'esr')!.state).notes.some((n) => n.includes('ESL'))).toBe(true);
    expect(run({ damping: 'rc', rd: 0.62, cd: 4.7e-6 }).warnings).toEqual([]);
  });
});

describe('ferrite bead — errors (style guide §5b)', () => {
  const err = (p: Partial<BeadState>) => {
    const r = run(p);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has its short message', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ rdc: -1 })).toBe('DC resistance cannot be negative.');
    expect(err({ irated: 0 })).toBe('Rated current must be more than 0.');
    expect(err({ z100: 0 })).toBe('Impedance at 100 MHz must be more than 0.');
    expect(err({ zmax: 0 })).toBe('Peak impedance must be more than 0.');
    expect(err({ fmax: 0 })).toBe('Peak frequency must be more than 0.');
    expect(err({ model: 'circuit', l: 0 })).toBe('Inductance must be more than 0.');
    expect(err({ model: 'circuit', cp: 0 })).toBe('Parallel capacitance must be more than 0.');
    expect(err({ model: 'circuit', rac: 0 })).toBe('Loss resistance must be more than 0.');
    expect(err({ idc: -1 })).toBe('DC current cannot be negative.');
    expect(err({ rs: 0 })).toBe('Source resistance must be more than 0.');
    expect(err({ rl: 0 })).toBe('Load resistance must be more than 0.');
    expect(err({ c: -1 })).toBe('Decoupling capacitance cannot be negative.');
    expect(err({ esr: -1 })).toBe('Capacitor ESR cannot be negative.');
    expect(err({ esl: -1 })).toBe('Capacitor ESL cannot be negative.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ damping: 'rc', rd: 0 })).toBe('Damping resistor must be more than 0.');
    expect(err({ damping: 'rc', cd: 0 })).toBe('Damping capacitance must be more than 0.');
    expect(err({ zmax: 0.1 })).toBe('The peak impedance (100 mΩ) must be more than the DC resistance (150 mΩ).');
    expect(err({ fmax: 100.5e6 })).toBe('The peak frequency (100.5 MHz) is too close to 100 MHz to fit the inductance.');
    expect(err({ z100: 800 })).toBe('The impedance at 100 MHz (800 Ω) must lie between the DC resistance (150 mΩ) and the peak impedance (700 Ω).');
    expect(err({ bias: 'pct', kL: 0 })).toBe('Inductance at the DC current must be more than 0.');
    expect(err({ bias: 'pct', kL: 120 })).toBe('The inductance at the DC current (120 %) cannot be more than 100 % of the zero-bias value.');
    expect(err({ bias: 'z100', z100b: 900 })).toBe('The impedance at 100 MHz under bias (900 Ω) must be below the zero-bias value (600 Ω) and above the DC resistance (150 mΩ).');
    expect(err({ bias: 'z100', z100b: 0 })).toBe('Impedance at 100 MHz under bias must be more than 0.');
    expect(err({ solveFor: 'rd', damping: 'rc', cd: 1.2e-6, gpk: 0.1 })).toBe('This damping network cannot hold the peak gain to +0.10 dB: the lowest it reaches is +4.73 dB (with about 1.58 Ω).');
    expect(err({ solveFor: 'rd', damping: 'rc', gpk: 30 })).toBe('Even without damping the peak gain (+14.73 dB) is already below the target (+30.00 dB): no damping resistor is needed.');
    expect(err({ solveFor: 'rd', damping: 'rc', gpk: NaN })).toBe('Peak gain is not a number.');
  });
});

describe('ferrite bead — examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('switching the bead form keeps the same bead (datasheet ⇄ circuit)', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [x])).find((x) => x.kind === 'select' && x.key === 'model');
    const st = def.defaults();
    const a = res(run(st), 'gpk');
    if (f && f.kind === 'select') f.apply!('circuit', st, st);
    st.model = 'circuit';
    expect(res(def.compute(st), 'gpk')).toBeCloseTo(a, 9);
    if (f && f.kind === 'select') f.apply!('datasheet', st, st);
    st.model = 'datasheet';
    expect(res(def.compute(st), 'gpk')).toBeCloseTo(a, 9);
  });
  it('320 random states through runCompute: no throw, clean text, finite graphs, failures explained', () => {
    const ok = fuzz(def, 320, 4242);
    expect(ok).toBeGreaterThan(80);
    for (let i = 0; i < 60; i++) {
      const r = run({ z100: 10 + i * 37, zmax: 5 + i * 41, rdc: (i % 7) * 0.1, solveFor: i % 2 ? 'rd' : 'gpk', damping: (['rc', 'par', 'esr'] as const)[i % 3], gpk: (i % 5) - 1 });
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
    }
  });
});

describe('ferrite bead — mode-switch review (regressions)', () => {
  it('R_d in series with no capacitor does nothing: the R_d solve falls back to the analysis', () => {
    const r = run({ c: 0, damping: 'esr', solveFor: 'rd', gpk: 1 });
    expect(r.ok).toBe(true);
    expect(r.solveFor).toBe('gpk');
  });
});

describe('ferrite bead — review fixes (2026-11-28)', () => {
  it('a negative peak-gain target is out of reach for every network (low-frequency gain ≈ 0 dB), said plainly', () => {
    const r = run({ solveFor: 'rd', damping: 'par', gpk: -3 });
    expect(r.error).toBe('No damping can bring the peak gain below the low-frequency gain (-0.01 dB), so the target (-3.00 dB) is out of reach.');
    expect(r.errorDetail!.join(' ')).not.toContain('below 1 dB');
  });
  it('“without damping” quotes the undamped filter, not R_d across the bead at 1 mΩ (was +0.00 dB)', () => {
    const r = run({ solveFor: 'rd', damping: 'par', gpk: 20 });
    expect(r.error).toBe('Even without damping the peak gain (+14.73 dB) is already below the target (+20.00 dB): no damping resistor is needed.');
  });
});
