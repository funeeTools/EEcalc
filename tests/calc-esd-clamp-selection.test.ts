import { describe, expect, it } from 'vitest';
import { def, type ClampState, PARTS, cand } from '@/calculators/esd-clamp-selection/def';
import { cMaxFromLoss, cMaxFromRise, shuntLoss, split } from '@/calculators/esd-clamp-selection/model';
import type { CalcReport } from '@/core/calc/types';
import { fuzz } from './fuzz-gen3';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<ClampState>) => def.compute({ ...def.defaults(), ...p });
const d = def.defaults();

describe('ESD clamp selection — references', () => {
  it('matches the Python re-implementation (KCL by bisection): default R_s 24.574 Ω for 1 A into the IC, line at 29.574 V', () => {
    const r = run({});
    expect(res(r, 'rs')).toBeCloseTo(24.574068103482734, 7);
    expect(res(r, 'vNode')).toBeCloseTo(29.574068103482738, 7);
    expect(res(r, 'cMax')).toBeCloseTo(1.02953029663745e-11, 20);
    // steering array (TPD2E001 fit, contact-test points only) with no series resistor
    const s = run({ solveFor: 'iic', rs: 0, pick: '2' });
    expect(res(s, 'vNode')).toBeCloseTo(25.290844694621548, 8);
    expect(res(s, 'iic')).toBeCloseTo(21.290844694621548, 8);
  });
  it('TPD2E001 datasheet maxima of the contact test only (review fix): V_CC + 0.95 V at turn-on, V_CC + 60 V at 24 A (±8 kV contact)', () => {
    const p = PARTS['Steering · TI TPD2E001 (1.5 pF)']!;
    const at = (i: number) => split(i, { v0: 3.3 + p.vOff, r1: p.r1 }, 1e9, 1e6, 1).v;
    expect(at(24)).toBeCloseTo(63.3, 9);
    expect(at(1e-9)).toBeCloseTo(4.25, 6);
    expect(p.ratingA).toBe(15e3);
  });
  it('JS-001 HBM: 2 kV through 1500 Ω is 1.33 A; capacitance budgets from line theory', () => {
    expect(res(run({}), 'iHbm')).toBeCloseTo(2000 / 1500, 12);
    const c = cMaxFromLoss(0.5, 480e6, 45);
    expect(shuntLoss(c, 45, 240e6)).toBeCloseTo(0.5, 10);
    // 10 % slower than a 500 ps edge: t_add = 500 ps·√0.21 and 2.2·(45/2)·C = t_add
    const cr = cMaxFromRise(500e-12, 0.1, 45);
    expect(2.2 * 22.5 * cr).toBeCloseTo(500e-12 * Math.sqrt(0.21), 20);
  });
});

describe('ESD clamp selection — the split', () => {
  it('current conservation, the IC branch alone below V₀, the clamp alone below V_int, a constant clamp', () => {
    for (const [i, v0, r1, rs] of [[30, 6.5, 0.8, 10], [5, 20, 1, 0], [16, 150, 0, 22], [2, 3, 0.5, 5]] as const) {
      const sp = split(i, { v0, r1 }, rs, 4, 1);
      expect(sp.i1 + sp.i2).toBeCloseTo(i, 10);
      expect(sp.i1).toBeGreaterThanOrEqual(-1e-12);
      expect(sp.i2).toBeGreaterThanOrEqual(-1e-12);
    }
    expect(split(1, { v0: 20, r1: 1 }, 2, 4, 1).i1).toBe(0); // 4 + 3·1 = 7 V < 20 V
    expect(split(1, { v0: 2, r1: 1 }, 2, 4, 1).i2).toBe(0); // 2 + 1 = 3 V < 4 V
    const k = split(30, { v0: 150, r1: 0 }, 9, 4, 1);
    expect(k.v).toBe(150);
    expect(k.i2).toBeCloseTo(14.6, 12);
  });
  it('more series resistance always means less IC current', () => {
    let prev = Infinity;
    for (const rs of [0, 1, 5, 20, 100]) {
      const i2 = split(29.8, { v0: 6.5, r1: 0.8 }, rs, 4, 1).i2;
      expect(i2).toBeLessThan(prev);
      prev = i2;
    }
  });
});

describe('ESD clamp selection — solve round trip', () => {
  it('solved R_s fed back gives the target IC current, for every candidate kind', () => {
    for (const pick of ['1', '2', '3', '4'] as const) {
      const r = run({ pick, iic: 0.8 });
      expect(r.ok, r.error).toBe(true);
      const back = run({ pick, solveFor: 'iic', rs: res(r, 'rs') });
      expect(res(back, 'iic') / 0.8).toBeCloseTo(1, 8);
    }
  });
  it('a clamp that already keeps the IC below the target needs no resistor (R_s = 0, not an error)', () => {
    const r = run({ ...def.examples!.find((e) => e.id === 'can')!.state, solveFor: 'rs' });
    expect(r.ok).toBe(true);
    expect(res(r, 'rs')).toBe(0);
  });
});

describe('ESD clamp selection — checks and warnings', () => {
  it('USB 3 budget rules out the 1.5 pF steering array and the 12 pF TVS; CAN standoff rules out 5.5 V parts', () => {
    const u = run(def.examples!.find((e) => e.id === 'usb3')!.state);
    const t = u.tables[0];
    expect(t.display![1].c).toContain('✗');
    expect(t.display![3].c).toContain('✗');
    expect(t.display![0].c).not.toContain('✗');
    const c = run(def.examples!.find((e) => e.id === 'can')!.state);
    expect(c.tables[0].rowTones).toEqual(['pass', 'warn', 'fail']);
    expect(c.tables[0].display![2].stand).toContain('✗');
  });
  it('warnings: IC over current, capacitance, standoff, rating, leakage, none passes, R_s slows the edge, polymer note', () => {
    const w = (p: Partial<ClampState>) => run({ solveFor: 'iic', ...p }).warnings.join(' ');
    expect(w({ rs: 0 })).toContain('HBM-equivalent');
    expect(w({ rs: 30, pick: '4' })).toContain('above the');
    expect(w({ rs: 30, vWork: 12 })).toContain('would conduct');
    expect(w({ rs: 30, vEsd: 15000, level: 'x' })).toContain('rated for');
    expect(w({ rs: 30, leakMax: 1e-9 })).toContain('leaks');
    expect(w({ rs: 0 })).toContain('No candidate passes');
    expect(w({ rs: 30, iface: 'USB 3.2 Gen 1 (5 Gb/s)', rate: 5e9 })).toContain('slows the edge');
    expect(run({ pick: '3' }).notes.some((n) => n.includes('trigger voltage'))).toBe(true);
  });
});

describe('ESD clamp selection — errors (style guide §5b)', () => {
  const err = (p: Partial<ClampState>) => {
    const r = run(p);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  const c0 = (p: object) => ({ cands: [{ ...d.cands[0], ...p }, ...d.cands.slice(1)] });
  it('every failure path has its short message', () => {
    expect(err({ vEsd: NaN })).toBe('Test voltage is not a number.');
    expect(err({ cands: [] })).toBe('There are no candidates to compare.');
    expect(err({ vEsd: 0 })).toBe('Test voltage must be more than 0.');
    expect(err({ rate: 0 })).toBe('Bit rate must be more than 0.');
    expect(err({ z0: 0 })).toBe('Line impedance must be more than 0.');
    expect(err({ vWork: -1 })).toBe('Working voltage cannot be negative.');
    expect(err({ ilMax: 0 })).toBe('Allowed loss must be more than 0.');
    expect(err({ budget: 'tr', tr: 0 })).toBe('Signal rise time must be more than 0.');
    expect(err({ budget: 'tr', trPct: 0 })).toBe('Allowed rise-time increase must be more than 0.');
    expect(err({ leakMax: -1 })).toBe('Leakage budget cannot be negative.');
    expect(err({ vdd: -1 })).toBe('Rail for steering cannot be negative.');
    expect(err({ solveFor: 'iic', rs: -1 })).toBe('Series resistor cannot be negative.');
    expect(err({ vInt: 0 })).toBe('IC clamp onset must be more than 0.');
    expect(err({ rInt: 0 })).toBe('IC clamp resistance must be more than 0.');
    expect(err({ hbm: 0 })).toBe('IC HBM rating must be more than 0.');
    expect(err({ iic: -1 })).toBe('Current into the IC cannot be negative.');
    expect(err(c0({ v0: 0 }))).toBe('Candidate 1: clamp onset must be more than 0.');
    expect(err(c0({ vmax: 0 }))).toBe('Candidate 1: standoff voltage must be more than 0.');
    expect(err(c0({ r1: -1 }))).toBe('Candidate 1: dynamic resistance cannot be negative.');
    expect(err(c0({ c: -1 }))).toBe('Candidate 1: capacitance cannot be negative.');
    expect(err(c0({ leak: -1 }))).toBe('Candidate 1: leakage cannot be negative.');
    expect(err(c0({ rating: -1 }))).toBe('Candidate 1: IEC rating cannot be negative.');
    expect(err({ cands: [{ ...d.cands[1], vOff: -1 }], pick: '1' })).toBe('Candidate 1: onset above the rail cannot be negative.');
    expect(err({ cands: [{ ...d.cands[2], v0: 2000 }], pick: '1', iic: 0.01 })).toBe('Even 100 kΩ in series lets more than the target current (10 mA) into the IC with candidate 1.');
  });
});

describe('ESD clamp selection — examples, presets and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('editing a preset part turns it into the custom part of the same kind', () => {
    const st = { ...def.defaults(), cands: [{ ...cand('Steering · TI TPD2E001 (1.5 pF)'), r1: 3 }] };
    def.sync!(st);
    expect(st.cands[0].part).toBe('Custom steering array');
    const ok = { ...def.defaults() };
    def.sync!(ok);
    expect(ok.cands.map((c) => c.part)).toEqual(def.defaults().cands.map((c) => c.part));
  });
  it('320 random states through runCompute', () => {
    const parts = Object.keys(PARTS).filter((p) => PARTS[p]);
    const ok = fuzz(def, 320, 2024, (st, rnd) => {
      const n = 1 + Math.floor(rnd() * 4);
      st.cands = Array.from({ length: n }, () => cand(parts[Math.floor(rnd() * parts.length)]));
      st.pick = String(1 + Math.floor(rnd() * 4));
    });
    expect(ok).toBeGreaterThan(150);
  });
});

describe('ESD clamp selection — mode-switch review (regressions)', () => {
  it('switching a steering part to a custom TVS keeps a usable clamp onset (was “clamp onset must be more than 0”)', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [x])).find((x) => x.kind === 'list');
    const pf = f && f.kind === 'list' ? (f.fields[0] as { fields: { key: string; apply?: (v: unknown, it: object, root: object) => void }[] }).fields.find((x) => x.key === 'part') : undefined;
    const st = def.defaults();
    const it = st.cands[1];
    pf!.apply!('Custom TVS', it, st);
    it.part = 'Custom TVS';
    expect(it.kind).toBe('tvs');
    expect(it.v0).toBeCloseTo(3.3 + 0.95, 9);
    expect(def.compute(st).ok).toBe(true);
  });
  it('a zero IC-current target is fine when the clamp already takes everything (CAN example → solve R_s)', () => {
    const r = run({ ...def.examples!.find((e) => e.id === 'can')!.state, solveFor: 'rs', iic: 0 });
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'rs')).toBe(0);
  });
});

describe('ESD clamp selection — review fixes (2026-11-28)', () => {
  it('air test checks the air rating (was: contact rating against 15 kV air → ✗ on parts rated 15 kV air)', () => {
    const r = run({ mode: 'air', level: '4', vEsd: 15000, solveFor: 'iic', rs: 30 });
    const d = r.tables[0].display!;
    expect(d[0].rating).toBe('15 kV');
    expect(d[0].rating).not.toContain('✗');
    expect(d[1].rating).not.toContain('✗');
    expect(d[2].rating).not.toContain('✗');
  });
  it('the HBM guide is a warning, never a fail; the IC current at 30 ns is checked too', () => {
    const r = run({ solveFor: 'iic', rs: 0 });
    expect(r.tables[0].display![0].iic).toContain('!');
    expect(r.tables[0].display![0].iic).not.toContain('✗');
    expect(r.warnings.some((w) => w.includes('indicative guide'))).toBe(true);
    expect(res(r, 'iic30')).toBeGreaterThan(0);
  });
  it('a polymer is flagged for its unmodelled trigger peak', () => {
    const r = run({ pick: '3' });
    expect(r.warnings.some((w) => w.includes('trigger voltage'))).toBe(true);
    expect(r.tables[0].rowTones![2]).not.toBe('pass');
  });
  it('the analysed candidate follows the list when candidates are removed', () => {
    const st = { ...def.defaults(), cands: def.defaults().cands.slice(0, 2), pick: '4' as const };
    def.sync!(st);
    expect(st.pick).toBe('2');
  });
});
