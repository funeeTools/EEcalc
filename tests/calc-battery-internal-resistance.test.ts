import { describe, expect, it } from 'vitest';
import { CELLS, def, type BirState } from '@/calculators/battery-internal-resistance/def';
import type { CalcReport } from '@/core/calc/types';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Partial<BirState>) => def.compute({ ...def.defaults(), ...p } as BirState);
const ex = (id: string) => ({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state }) as BirState;

describe('battery IR — published worked examples', () => {
  it('Energizer Technical Bulletin “Battery Internal Resistance” (2005): 5 mA → 505 mA, 1.485 → 1.378 V gives 0.214 Ω', () => {
    const r = def.compute(ex('energizer'));
    expect(res(r, 'rCell')).toBeCloseTo(0.214, 12);
  });
  it('same bulletin: 1 A on a 0.1 Ω cell with 1.6 V open-circuit → 1.5 V', () => {
    const r = run({ chem: 'custom', vOc: 1.6, rCell: 0.1, ns: 1, np: 1, rx: 0, iLoad: 1 });
    expect(res(r, 'vLoad')).toBeCloseTo(1.5, 12);
  });
});

describe('battery IR — Python reference (independent)', () => {
  it('defaults (Samsung 25R DC-IR 19.23 mΩ): 13.5308 V, 8.692 W loss, 596.41 W max; e-bike max cell R 70.769 mΩ; Energizer at 1 A: 1.27207 V', () => {
    const r = run({});
    expect(res(r, 'vLoad')).toBeCloseTo(13.530800000000001, 12);
    expect(res(r, 'pLoss')).toBeCloseTo(8.692, 12);
    expect(res(r, 'pMax')).toBeCloseTo(596.4104924068109, 9);
    expect(res(def.compute(ex('ebike')), 'rCell')).toBeCloseTo(0.0707692307692308, 12);
    expect(res(def.compute(ex('energizer')), 'vLoad')).toBeCloseTo(1.2720699999999996, 12);
  });
});

describe('battery IR — examples, round trips, physics', () => {
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  for (const e of def.examples!) it(`example ${e.id} computes`, () => expect(def.compute(ex(e.id)).ok).toBe(true));
  it('V → I → R round trips', () => {
    const v = res(run({}), 'vLoad');
    expect(res(run({ solveFor: 'iLoad', vLoad: v, iLoad: 1 }), 'iLoad')).toBeCloseTo(10, 9);
    expect(res(run({ solveFor: 'rCell', vLoad: v, rCell: 1 }), 'rCell')).toBeCloseTo(0.01923, 12);
  });
  it('max power at I_sc/2 equals V_oc²/4R; series adds R, parallel divides it', () => {
    const r = run({ rx: 0 });
    const d = r.details as any;
    expect(res(run({ rx: 0, iLoad: d.iSc / 2 }), 'pLoad')).toBeCloseTo(d.pMax, 9);
    expect((run({ np: 2, rx: 0 }).details as any).rPack).toBeCloseTo((4 * 0.01923) / 2, 12);
  });
  it('step mode forces analysis when R was the unknown; presets carry their datasheet values', () => {
    const r = run({ rMode: 'step', solveFor: 'rCell' });
    expect(r.ok).toBe(true);
    expect(r.solveFor).toBe('vLoad');
    expect(CELLS.np712.r).toBeCloseTo(0.025 / 6, 12);
  });
  it('warnings: below cut-off, past the maximum-power point', () => {
    expect(run({ iLoad: 60 }).warnings.join()).toMatch(/below its 2.5 V cut-off/);
    expect(run({ iLoad: 100 }).warnings.join()).toMatch(/past the maximum-power point/);
  });
});

describe('battery IR — errors (§5b)', () => {
  const cases: [Partial<BirState>, string][] = [
    [{ rMode: 'step', i1: 1, i2: 1 }, 'The two currents are equal (1 A), so the resistance cannot be measured.'],
    [{ rMode: 'step', v1: 3.5, v2: 3.6 }, 'The voltage did not fall at the higher current (3.5 V at 500 mA, 3.6 V at 2.5 A).'],
    [{ solveFor: 'iLoad', vLoad: 15 }, 'The minimum voltage (15 V) is not below the open-circuit voltage (14.4 V), so no current can be drawn.'],
    [{ solveFor: 'rCell', vLoad: 15 }, 'The voltage under load (15 V) is not below the open-circuit voltage (14.4 V), so no resistance fits.'],
    [{ solveFor: 'rCell', vLoad: 14.3, rx: 0.05 }, 'The interconnect resistance alone (50 mΩ) already drops more than allowed: the cells would need zero or negative resistance.'],
    [{ solveFor: 'rCell', iLoad: 0 }, 'Load current must be more than 0 to solve for the resistance.'],
    [{ iLoad: 200 }, 'The load current (200 A) is more than the pack can drive: even a short circuit gives only 166 A.'],
    [{ ns: 0 }, 'The pack needs at least one cell in series and one in parallel.'],
    [{ rx: -1 }, 'Interconnect resistance cannot be negative.'],
    [{ iLoad: -1 }, 'Load current cannot be negative.'],
    [{ vOc: 0 }, 'Open-circuit voltage must be more than 0.'],
    [{ rCell: 0 }, 'Internal resistance must be more than 0.'],
    [{ vOc: NaN }, 'Open-circuit voltage is not a number.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    });
});

describe('battery IR — regressions', () => {
  it('harness: choosing the AA preset kept the 10 A load of the 18650 pack (now a typical load and the analysis)', () => {
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'chem');
    const st = { ...def.defaults(), solveFor: 'iLoad' } as BirState;
    st.chem = 'e91';
    f.apply('e91', st, st);
    const r = def.compute(st);
    expect(r.ok, r.error).toBe(true);
    expect(st.solveFor).toBe('vLoad');
  });
});

describe('battery IR — regressions 2', () => {
  it('harness: switching to a measured step reused another cell’s readings (now the step starts on the present model)', () => {
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'rMode');
    const st = ex('ups');
    const v0 = res(def.compute(st), 'vLoad');
    st.rMode = 'step';
    f.apply('step', st, st);
    const r = def.compute(st);
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'vLoad')).toBeCloseTo(v0, 4);
  });
});

describe('battery IR — review fixes (2026-11-28)', () => {
  it('cut-off checks agree: at 47 A the pack terminals (9.79 V) are below 4 × 2.5 V but the cells (inside R_x) are not, and the current at cut-off is the cells’ 57.2 A', () => {
    const r = run({ iLoad: 47 });
    expect(r.warnings.join()).not.toMatch(/cut-off/);
    expect(res(r, 'iCut')).toBeCloseTo((3.6 - 2.5) / 0.01923, 9);
    const w = run({ iLoad: 58 });
    expect(w.warnings.join()).toMatch(/below its 2.5 V cut-off/);
    expect(w.results.find((x) => x.key === 'vLoad')!.tone).toBe('fail');
  });
  it('25R preset uses the manufacturer DC-IR (Samsung, Introduction of INR18650-25R, 2013): 19.23 mΩ', () => expect(CELLS.liion25r.r).toBe(0.01923));
  it('UPS example starts from a full 12.8 V block', () => expect((def.compute(ex('ups')).details as any).vocP).toBeCloseTo(12.78, 9));
});

describe('battery IR — fuzz', () => {
  it('300+ random states through runCompute', () => {
    expect(fuzz(def, 330, 17, (st, rnd) => {
      st.vLoad = st.ns * st.vOc * rnd();
      st.v2 = st.v1 * (0.8 + 0.19 * rnd());
      st.i2 = st.i1 * 2 + 1;
    })).toBeGreaterThan(120); // the rest: random kA loads beyond the short-circuit current, targets above V_oc (legitimate errors)
  });
  it('every failure has an explanation', () => {
    let seed = 13;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 300; n++) {
      const r: CalcReport = run({ solveFor: (['vLoad', 'iLoad', 'rCell'] as const)[n % 3], rMode: rnd() < 0.3 ? 'step' : 'value', iLoad: 200 * rnd(), vLoad: 20 * rnd(), rx: 0.1 * rnd(), v2: 3 + rnd() });
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
    }
  });
});
