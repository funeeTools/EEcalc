import { describe, expect, it } from 'vitest';
import { def, type StrainState } from '@/calculators/strain-gauge-bridge/def';
import { CONFIGS, type Config, deltaOut, linearOut, tn507 } from '@/calculators/strain-gauge-bridge/model';
import { runCompute } from '@/core/calc/page';
import { BAD, fuzz, rel, res } from './r4-helpers';

const run = (p: Partial<StrainState>) => def.compute({ ...def.defaults(), ...p });
const ALL = Object.keys(CONFIGS) as Config[];

describe('strain-gauge-bridge: Vishay TN-507-1', () => {
  it('Table 1: the exact bridge equals every closed form (no leads), both signs, GF 2 and 120', () => {
    for (const c of ALL)
      for (const gf of [2, 120])
        for (const eps of [-3000e-6, 150e-6, 2500e-6]) {
          const p = { config: c, rg: 350, gf, nu: 0.3, vex: 1, rLead: 0, threeWire: true, sense: true };
          expect(Math.abs(deltaOut(p, eps) - tn507(c, gf, 0.3, eps)), `${c} ${gf} ${eps}`).toBeLessThan(1e-13);
        }
  });
  it('numerical example 1: indicator reads 15 000 µε (GF 2, quarter) → actual 15 228 µε; −15 000 → −14 778', () => {
    const r = run({ solveFor: 'strain', config: 'q', gf: 2, vex: 5, rLead: 0, vout: (5 * 2 * 0.015) / 4 });
    expect(res(r, 'strain') * 1e6).toBeCloseTo(15228.4, 1);
    const c = run({ solveFor: 'strain', config: 'q', gf: 2, vex: 5, rLead: 0, vout: -(5 * 2 * 0.015) / 4 });
    expect(Math.round(res(c, 'strain') * 1e6)).toBe(-14778);
  });
  it('numerical example 2: indicated −4500 µε → actual −4480 µε', () => {
    const r = run({ solveFor: 'strain', config: 'q', gf: 2, vex: 1, rLead: 0, vout: (-4500e-6 * 2) / 4 });
    expect(Math.round(res(r, 'strain') * 1e6)).toBe(-4480);
  });
  it('Figure 2: about 0.1 % nonlinearity at 1000 µε and 1 % at 10 000 µε (case 1, GF 2)', () => {
    expect(res(run({ rLead: 0, gf: 2, strain: 1000e-6 }), 'eta')).toBeCloseTo(0.002 / 2.002, 10);
    expect(res(run({ rLead: 0, gf: 2, strain: 10000e-6 }), 'eta')).toBeCloseTo(0.02 / 2.02, 10);
  });
  it('cases 3, 6 and 7 are linear', () => {
    for (const config of ['hBend', 'fBeam', 'fBend'] as Config[]) expect(Math.abs(res(run({ config, rLead: 0, strain: 0.01 }), 'eta'))).toBeLessThan(1e-12);
  });
});

describe('strain-gauge-bridge: Python reference (nodal analysis with leads)', () => {
  it('350 Ω quarter, 3-wire 0.5 Ω, 1000 µε, 5 V: 2.4939432806 mV', () => {
    expect(rel(res(run({}), 'vout'), 0.0024939432806045936)).toBeLessThan(1e-9);
  });
  it('full Poisson column, 4-wire 2 Ω, 1500 µε, 10 V: 19.259666871 mV', () => {
    expect(rel(res(run({ config: 'fColumn', strain: 1500e-6, vex: 10, rLead: 2, sense: false }), 'vout'), 0.01925966687125591)).toBeLessThan(1e-9);
  });
  it('120 Ω quarter, 2-wire 2.7 Ω, 1000 µε, 5 V: 2.3888498047 mV', () => {
    expect(rel(res(run({ rg: 120, threeWire: false, rLead: 2.7 }), 'vout'), 0.0023888498046513718)).toBeLessThan(1e-9);
  });
  it('3-wire beats 2-wire; 6-wire removes the excitation-lead loss', () => {
    expect(res(run({ threeWire: true, rLead: 2 }), 'desens')).toBeGreaterThan(res(run({ threeWire: false, rLead: 2 }), 'desens'));
    expect(res(run({ config: 'fBend', sense: true, rLead: 2 }), 'desens')).toBeCloseTo(0, 12);
    expect(res(run({ config: 'fBend', sense: false, rLead: 2 }), 'desens')).toBeLessThan(0);
  });
});

describe('strain-gauge-bridge: solve round trips', () => {
  for (const config of ALL)
    it(`${config}: strain → output → strain, and gauge factor`, () => {
      const base: Partial<StrainState> = { config, strain: -1730e-6, gf: 2.13, rLead: 1.3, threeWire: config === 'q', sense: false };
      const v = res(run(base), 'vout');
      expect(rel(res(run({ ...base, solveFor: 'strain', vout: v, strain: 0 }), 'strain'), -1730e-6)).toBeLessThan(1e-9);
      expect(rel(res(run({ ...base, solveFor: 'gf', vout: v, gf: 1 }), 'gf'), 2.13)).toBeLessThan(1e-9);
    });
});

describe('strain-gauge-bridge: errors and warnings', () => {
  it('each error message', () => {
    expect(run({ solveFor: 'strain', vout: 3 }).error).toBe('An output change of 3 V is outside what this bridge can give (−624 mV to 416 mV for strains from −20 % to 20 %).');
    expect(run({ solveFor: 'gf', strain: 0 }).error).toBe('Strain cannot be zero when solving for the gauge factor.');
    expect(run({ solveFor: 'gf', vout: -1e-3 }).error).toBe('The output change (−1 mV) has the wrong sign for a strain of 1000 µε.');
    expect(run({ solveFor: 'gf', vout: 1 }).error).toBe('The gauge factor would have to be about 800, outside 0.1 to 300.');
    expect(run({ gf: 100, strain: -0.011 }).error).toBe('A strain of −11000 µε would take a gauge to zero resistance or below with a gauge factor of 100.');
    expect(run({ rg: 0 }).error).toBe('Gauge resistance must be more than 0.');
    expect(run({ vex: 0 }).error).toBe('Excitation voltage must be more than 0.');
    expect(run({ rLead: -1 }).error).toBe('Lead resistance cannot be negative.');
    expect(run({ config: 'zz' as Config }).error).toBe('Unknown arrangement "zz".');
    expect(run({ solveFor: 'zz' as never }).error).toBe('Unknown solve-for choice "zz".');
  });
  it('warnings: nonlinearity, large strain, lead loss and lead tempco, gauge power, clipping', () => {
    const big = run({ strain: 0.05 }).warnings.join(' ');
    expect(big).toMatch(/Bridge nonlinearity is \+4\.76 %/);
    expect(big).toMatch(/beyond the strain limit/);
    expect(big).toMatch(/clipped/);
    const tw = run({ threeWire: false, rLead: 3 }).warnings.join(' ');
    expect(tw).toMatch(/lead wires cost 1\.7 %/);
    expect(tw).toMatch(/false strain per °C/);
    expect(run({ vex: 30, readout: false }).warnings.join(' ')).toMatch(/Each gauge dissipates 643 mW/);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('strain-gauge-bridge: examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(e.state) });
      expect(r.ok, e.id).toBe(true);
      expect(JSON.stringify(r.results)).not.toMatch(BAD);
    }
  });
  it('360 random states through runCompute', () => {
    const ok = fuzz(def, 360, 11, (s, rnd) => {
      s.threeWire = rnd() < 0.5;
      s.sense = rnd() < 0.5;
      s.readout = rnd() < 0.5;
      // realistic strain/output/GF half of the time (the full ranges mostly break the gauges)
      if (rnd() < 0.5) Object.assign(s, { strain: (rnd() - 0.5) * 0.01, gf: 1.8 + rnd(), vout: (rnd() - 0.5) * 0.01 * s.vex });
    });
    expect(ok).toBeGreaterThan(150);
  });
  it('computes well under 50 ms', () => {
    const t = performance.now();
    for (let i = 0; i < 10; i++) run({ solveFor: 'strain', vout: 1e-3 });
    expect((performance.now() - t) / 10).toBeLessThan(50);
  });
});

it('linear output is E·N·GF·ε/4', () => {
  expect(linearOut({ config: 'fColumn', rg: 350, gf: 2, nu: 0.3, vex: 10, rLead: 0, threeWire: true, sense: true }, 1e-3)).toBeCloseTo((10 * 2.6 * 2 * 1e-3) / 4, 14);
});

describe('strain-gauge-bridge: review 1 regressions (0.1.1)', () => {
  it('the unstrained offset is converted to strain with the arrangement’s bridge factor (opposite-arm half, 0.5 Ω leads: ≈1427 µε, not 2853)', () => {
    const r = run({ config: 'hOpp', rLead: 0.5 });
    const note = r.results.find((x) => x.key === 'offset')!.note!;
    const ue = Number(note.match(/([\d.]+) µε/)![1]);
    expect(Math.abs(ue - 1427)).toBeLessThan(1);
  });
  it('the strain-solve failure states the real bracket (GF 150 quarter bridge: −0.6667 % to 20 %)', () => {
    expect(run({ solveFor: 'strain', gf: 150, vout: 3 }).error).toMatch(/for strains from −0\.6667 % to 20 %\)\.$/);
  });
});
