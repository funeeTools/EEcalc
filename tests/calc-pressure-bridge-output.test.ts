import { describe, expect, it } from 'vitest';
import { PRESETS, def, type PressureState } from '@/calculators/pressure-bridge-output/def';
import { type PressureSensor, pressureFrom, spanChange, vOut } from '@/calculators/pressure-bridge-output/model';
import { runCompute } from '@/core/calc/page';
import { BAD, fuzz, rel, res } from './r4-helpers';

const run = (p: Partial<PressureState>) => {
  const s = { ...def.defaults(), ...p } as PressureState;
  def.sync!(s);
  return def.compute(s);
};

describe('pressure-bridge-output: data-sheet values (NXP MPX10 Rev. 15, Table 7)', () => {
  it('at 3 V and 25 °C: 3.5 mV/kPa sensitivity, 20 mV offset, 55 mV at 10 kPa', () => {
    const r = run({ p: 10e3 });
    expect(res(r, 'vout')).toBeCloseTo(55e-3, 12);
    expect(res(r, 'sensT')).toBeCloseTo(3.5e-3 / 1e3, 12);
    expect(res(r, 'vOffT')).toBeCloseTo(20e-3, 12);
  });
  it('TCS end-point slope: span at 85 °C = 35 mV × (1 − 0.0019 × 60) = 31.01 mV', () => {
    expect(res(run({ temp: 85 }), 'spanT')).toBeCloseTo(31.01e-3, 12);
  });
  it('ratiometric: span and offset per volt scale with the supply (5 V → 58.33 mV span)', () => {
    expect(res(run({ vex: 5 }), 'spanT')).toBeCloseTo((35e-3 * 5) / 3, 12);
  });
});

describe('pressure-bridge-output: Python reference', () => {
  it('MPX10, 5 kPa, 60 °C, 3 V: 36.86125 mV', () => {
    expect(rel(res(run({ temp: 60 }), 'vout'), 0.03686125)).toBeLessThan(1e-12);
  });
  it('MPX10, 6.316 mA constant current, 60 °C: 39.957595 mV', () => {
    expect(rel(res(run({ temp: 60, excKind: 'i', iex: 3 / 475 }), 'vout'), 0.039957595000000005)).toBeLessThan(1e-12);
  });
  it('SPX50 at 5 V, 41.2 mV at 40 °C → 3.88270 kPa', () => {
    const r = run(def.examples!.find((e) => e.id === 'spx50-read')!.state);
    expect(rel(res(r, 'p'), 3882.6984538308725)).toBeLessThan(1e-12);
  });
  it('constant current: span tempco ≈ TCS + TCR (exactly (1 + TCS·ΔT)(1 + TCR·ΔT) − 1)', () => {
    const s: PressureSensor = { pfs: 1, span: 0.01, off: 0, tco: 0, tcs: -0.0019, tcr: 0.0024, rb: 475, tRef: 25 };
    expect(spanChange(s, { kind: 'i', i: 1e-3 }, 75)).toBeCloseTo((1 - 0.0019 * 50) * (1 + 0.0024 * 50) - 1, 14);
    expect(spanChange(s, { kind: 'v', v: 3 }, 75)).toBeCloseTo(-0.0019 * 50, 14);
  });
});

describe('pressure-bridge-output: solve round trips', () => {
  for (const excKind of ['v', 'i'] as const)
    for (const temp of [-20, 25, 97])
      it(`${excKind} at ${temp} °C: P → V → P`, () => {
        const v = res(run({ excKind, temp, p: 7321 }), 'vout');
        expect(rel(res(run({ excKind, temp, solveFor: 'p', vout: v, p: 0 }), 'p'), 7321)).toBeLessThan(1e-9);
      });
  it('model inverse is exact', () => {
    const s: PressureSensor = { pfs: 1e5, span: 0.02, off: 0.003, tco: 2e-6, tcs: -0.002, tcr: 0.0025, rb: 1000, tRef: 25 };
    expect(pressureFrom(s, { kind: 'i', i: 1e-3 }, vOut(s, { kind: 'i', i: 1e-3 }, 4.2e4, 71), 71)).toBeCloseTo(4.2e4, 7);
  });
});

describe('pressure-bridge-output: presets and mode switches', () => {
  it('a preset fills both forms; switching the value form keeps the sensor', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : []));
    const preset = f.find((x) => x.kind === 'select' && x.key === 'preset') as unknown as { apply: (v: string, s: Record<string, unknown>) => void };
    const form = f.find((x) => x.kind === 'select' && x.key === 'specForm') as unknown as { apply: (v: string, s: Record<string, unknown>) => void };
    const s: Record<string, any> = { ...def.defaults() };
    preset.apply('spx50', s);
    expect(s.span).toBeCloseTo(PRESETS.spx50.spanAt / 3, 15);
    const before = res(def.compute({ ...(s as PressureState), preset: 'spx50' }), 'vout');
    s.specForm = 'mvv';
    form.apply('mvv', s);
    expect(rel(res(def.compute(s as PressureState), 'vout'), before)).toBeLessThan(1e-12);
  });
  it('editing a preset value turns the preset to Custom', () => {
    const s = { ...def.defaults(), tcs: -0.002 };
    def.sync!(s);
    expect(s.preset).toBe('custom');
  });
});

describe('pressure-bridge-output: errors and warnings', () => {
  it('each error message', () => {
    expect(run({ tMin: 50, tMax: 20 }).error).toBe('The highest temperature (20 °C) must be above the lowest (50 °C).');
    expect(run({ temp: 450, tcs: -0.0025 }).error).toBe('At 450 °C the span tempco (−0.25 %/°C) would make the span zero or negative.');
    expect(run({ excKind: 'i', tcr: -0.01, temp: 130, tcs: 0 }).error).toBe('At 130 °C the resistance tempco (−1 %/°C) would make the bridge resistance zero or negative.');
    expect(run({ vds: 0 }).error).toBe('Data-sheet supply must be more than 0.');
    expect(run({ pfs: 0 }).error).toBe('Full-scale pressure, span and bridge resistance must be more than 0.');
    expect(run({ vex: 0 }).error).toBe('Excitation must be more than 0.');
    expect(run({ solveFor: 'zz' as never }).error).toBe('Unknown solve-for choice "zz".');
  });
  it('warnings: uncorrected thermal error, over-range pressure and temperature, supply limit, ADC clipping and negative signal', () => {
    expect(run({ temp: 60 }).warnings.join(' ')).toMatch(/uncorrected reading is off by −1\.83 %FS/);
    expect(run({ p: 20e3 }).warnings.join(' ')).toMatch(/outside the rated range/);
    expect(run({ temp: 100 }).warnings.join(' ')).toMatch(/outside the range of the error band/);
    expect(run({ vex: 8 }).warnings.join(' ')).toMatch(/rated for 6 V/);
    expect(run({ readout: true, offNull: false, gain: 100 }).warnings.join(' ')).toMatch(/keep it below 57\.9/);
    expect(run({ readout: true, offNull: true, gain: 50 }).warnings.join(' ')).toMatch(/below zero/);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('pressure-bridge-output: examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(e.state) });
      expect(r.ok, e.id).toBe(true);
      expect(JSON.stringify(r.results)).not.toMatch(BAD);
    }
  });
  it('360 random states through runCompute', () => {
    const ok = fuzz(def, 360, 3, (s, rnd) => {
      s.readout = rnd() < 0.5;
      s.offNull = rnd() < 0.5;
      // keep the temperatures in a sensor-like range most of the time
      if (rnd() < 0.7) Object.assign(s, { temp: -40 + 165 * rnd(), tRef: 25, tMin: -40 + 60 * rnd(), tMax: 30 + 95 * rnd() });
      if (s.tMin > s.tMax) [s.tMin, s.tMax] = [s.tMax, s.tMin];
      def.sync!(s as PressureState);
    });
    // the rest are legitimate: random pressures far beyond P_FS (outputs beyond ±1 kV, OUT OF RANGE) or tempcos that drive the span negative
    expect(ok).toBeGreaterThan(100);
  });
});

describe('pressure-bridge-output: review 1 regressions (0.1.1)', () => {
  it('thermal-error advice follows the drive: no “use constant current” when already on it and offset drift dominates', () => {
    const cur = run({ temp: 60, excKind: 'i', iex: 3 / 475 }).warnings.join(' ');
    expect(cur).toMatch(/Most of it is offset drift: with constant current/);
    expect(cur).not.toMatch(/constant-current excitation would/);
    expect(run({ temp: 60 }).warnings.join(' ')).toMatch(/span drift: constant-current excitation would cut/);
  });
  it('switching Values given to mV/V and back restores the preset', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [])).find((x) => x.kind === 'select' && x.key === 'specForm') as unknown as { apply: (v: string, s: Record<string, unknown>) => void };
    const s = { ...def.defaults() } as PressureState;
    s.specForm = 'mvv';
    f.apply('mvv', s as unknown as Record<string, unknown>);
    def.sync!(s);
    expect(s.preset).toBe('mpx10');
    s.specForm = 'mv';
    f.apply('mv', s as unknown as Record<string, unknown>);
    def.sync!(s);
    expect(s.preset).toBe('mpx10');
    s.tcs = -0.002;
    def.sync!(s);
    expect(s.preset).toBe('custom');
  });
});

it('pressure-bridge-output (0.1.1): a form switch that would put a value out of range keeps the old form (harness high flag)', () => {
  const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [])).find((x) => x.kind === 'select' && x.key === 'specForm') as unknown as { apply: (v: string, s: Record<string, unknown>) => void };
  const s: Record<string, unknown> = { ...def.defaults(), tcoAt: 0.567898, specForm: 'mvv' };
  f.apply('mvv', s);
  expect(s.specForm).toBe('mv');
  expect(s.tco).toBe(def.defaults().tco);
});
