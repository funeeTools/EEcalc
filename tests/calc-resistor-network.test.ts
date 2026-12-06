import { describe, expect, it } from 'vitest';
import { def, type Part, type RnState } from '@/calculators/resistor-network/def';
import { normalizeState, runCompute } from '@/core/calc/page';
import { findField } from '@/core/calc/fields';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<RnState>) => def.compute({ ...def.defaults(), ...p } as RnState);
const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const parts = (...rs: number[]): Part[] => rs.map((r, i) => ({ id: i + 1, r, rUnit: 'kΩ', tol: 1 }));
const table = (r: CalcReport) => r.tables.find((t) => t.id === 'parts')!;

describe('Resistor network — published worked examples', () => {
  it('Lessons in Electric Circuits vol. 1 ch. 5 (series): 9 V across 3 k + 10 k + 5 k → 18 kΩ, 500 µA, 1.5 / 5 / 2.5 V', () => {
    const r = run({ conn: 'series', drive: 'v', v: 9, parts: parts(3e3, 10e3, 5e3) });
    expect(val(r, 'req')).toBeCloseTo(18e3, 9);
    expect(val(r, 'iTot')).toBeCloseTo(500e-6, 15);
    expect(table(r).rows.map((x) => x.v as number)).toEqual([1.5, 5, 2.5].map((v) => expect.closeTo(v, 12)));
  });
  it('Lessons in Electric Circuits vol. 1 ch. 5 (parallel): 9 V across 10 k ∥ 2 k ∥ 1 k → 625 Ω, 14.4 mA; 0.9 / 4.5 / 9 mA', () => {
    const r = run({ conn: 'parallel', drive: 'v', v: 9, parts: parts(10e3, 2e3, 1e3) });
    expect(val(r, 'req')).toBeCloseTo(625, 9);
    expect(val(r, 'iTot')).toBeCloseTo(14.4e-3, 12);
    expect(table(r).rows.map((x) => x.i as number)).toEqual([0.9e-3, 4.5e-3, 9e-3].map((v) => expect.closeTo(v, 12)));
  });
  it('Lessons in Electric Circuits vol. 1 ch. 6 (current divider): 11 mA into 1 k ∥ 3 k ∥ 2 k splits 6 / 2 / 3 mA (the 6 V example)', () => {
    const r = run({ conn: 'parallel', drive: 'i', i: 11e-3, parts: parts(1e3, 3e3, 2e3) });
    expect(val(r, 'vNet')).toBeCloseTo(6, 12);
    expect(table(r).rows.map((x) => x.i as number)).toEqual([6e-3, 2e-3, 3e-3].map((v) => expect.closeTo(v, 12)));
  });
  it('ammeter shunt R_sh = R_m·I_m/(I − I_m): 1 mA, 1 kΩ movement on a 1 A range → 1.001 Ω', () => {
    const r = run(def.examples!.find((e) => e.id === 'shunt')!.state);
    expect(val(r, 'parts.1.r')).toBeCloseTo((1000 * 1e-3) / (1 - 1e-3), 12);
  });
});

describe('Resistor network — independent Python re-implementation (nodal solve)', () => {
  it('default: 10 k ∥ 4.7 k at 5 V', () => {
    const r = run({});
    expect(val(r, 'req')).toBeCloseTo(3197.278911564626, 9);
    expect(val(r, 'share')).toBeCloseTo(31.97278911564626, 10);
    expect(val(r, 'iTot')).toBeCloseTo(1.5638297872340426e-3, 15);
  });
  it('5 V source with 10 Ω: R₁ for 20 mA beside 470 Ω → 235 Ω; R_eq 156.667 Ω', () => {
    const r = run(def.examples!.find((e) => e.id === 'source-loading')!.state);
    expect(val(r, 'parts.0.r')).toBeCloseTo(235, 9);
    expect(val(r, 'req')).toBeCloseTo(156.66666666666666, 9);
  });
  it('series with R_s: 24 V, 50 Ω into 1 k + 2 k → 7.8049 mA', () => {
    const r = run({ conn: 'series', drive: 'vs', v: 24, rs: 50, parts: parts(1e3, 2e3) });
    expect(val(r, 'iTot')).toBeCloseTo(24 / 3050, 15);
    expect(val(r, 'vRs')).toBeCloseTo((24 * 50) / 3050, 12);
  });
  it('tolerance: four equal 1 % parts give ±0.5 % RSS and exactly ±1 % worst case', () => {
    const p = [1, 2, 3, 4].map((id) => ({ id, r: 1e6, tol: 1 }));
    for (const conn of ['series', 'parallel'] as const) {
      const r = run({ conn, parts: p });
      expect(val(r, 'rss')).toBeCloseTo(0.005, 12);
      expect(val(r, 'reqMin') / val(r, 'req')).toBeCloseTo(0.99, 12);
      expect(val(r, 'reqMax') / val(r, 'req')).toBeCloseTo(1.01, 12);
    }
  });
});

describe('Resistor network — solve round trips', () => {
  const cases: [string, Partial<RnState>][] = [
    ['series rReq', { conn: 'series', drive: 'v', parts: parts(1e3, 2e3, 3e3), solveFor: 'rReq', k: 2, req: 10e3 }],
    ['parallel rReq', { conn: 'parallel', drive: 'none', parts: parts(1e3, 2e3, 3e3), solveFor: 'rReq', k: 3, req: 500 }],
    ['parallel rShare', { conn: 'parallel', drive: 'v', parts: parts(1e3, 2e3), solveFor: 'rShare', k: 1, share: 25 }],
    ['parallel rI, current source', { conn: 'parallel', drive: 'i', i: 0.02, parts: parts(1e3, 3e3, 3.3e3), solveFor: 'rI', k: 2, ik: 5e-3 }],
    ['parallel rI, voltage source + R_s', { conn: 'parallel', drive: 'vs', v: 5, rs: 10, parts: parts(220, 470), solveFor: 'rI', k: 1, ik: 0.02 }],
    ['parallel rI, ideal voltage', { conn: 'parallel', drive: 'v', v: 3.3, parts: parts(220, 470), solveFor: 'rI', k: 2, ik: 0.01 }],
  ];
  for (const [name, st] of cases) {
    it(name, () => {
      const a = run(st);
      expect(a.ok, a.error).toBe(true);
      const j = st.parts!.findIndex((p) => p.id === st.k);
      const rk = val(a, `parts.${j}.r`);
      const back = run({ ...st, solveFor: 'req', parts: st.parts!.map((p, i) => (i === j ? { ...p, r: rk } : p)) });
      const key = st.solveFor === 'rReq' ? 'req' : st.solveFor === 'rShare' ? 'share' : 'ik';
      const target = (st as any)[key];
      expect(Math.abs(val(back, key) / target - 1)).toBeLessThan(1e-9);
    });
  }
});

describe('Resistor network — error messages', () => {
  const cases: [Partial<RnState>, string][] = [
    [{ conn: 'mixed' as never }, 'Unknown connection “mixed”.'],
    [{ drive: 'x' as never }, 'Unknown drive “x”.'],
    [{ solveFor: 'zz' as never }, 'Unknown solve-for choice “zz”.'],
    [{ eseries: 'E7' }, 'Unknown E-series “E7”.'],
    [{ parts: [] }, 'There are no resistors.'],
    [{ parts: parts(1, 2, 3, 4, 5, 6, 7, 8, 9) }, 'There are more than 8 resistors (9).'],
    [{ v: NaN }, 'Voltage is not a number.'],
    [{ parts: parts(1e3, 0) }, 'R₂ must be more than 0.'],
    [{ parts: [{ id: 1, r: 1e3, tol: 100 }] }, 'The tolerance of R₁ must be from 0 to below 100 %.'],
    [{ drive: 'vs', rs: -1 }, 'Source resistance cannot be negative.'],
    [{ solveFor: 'rReq', req: 0 }, 'The target equivalent resistance must be more than 0.'],
    [{ conn: 'series', solveFor: 'rReq', k: 2, req: 5e3 }, 'The target equivalent resistance (5 kΩ) is not more than the other resistors in series (10 kΩ).'],
    [{ conn: 'parallel', solveFor: 'rReq', k: 2, req: 12e3 }, 'The target equivalent resistance (12 kΩ) is not less than the other resistors in parallel (10 kΩ).'],
    [{ conn: 'parallel', solveFor: 'rReq', k: 2, req: 9999.999999 }, 'R₂ would have to be 100 TΩ, outside the 0.1 mΩ … 10 TΩ this calculator accepts.'],
    [{ solveFor: 'rShare', share: 100 }, 'The target share must be between 0 and 100 %.'],
    [{ drive: 'i', i: 0, solveFor: 'rI', ik: 1e-3 }, 'The source is 0 A, so no branch current can be reached.'],
    [{ solveFor: 'rI', ik: 0 }, 'The target branch current must not be 0.'],
    [{ solveFor: 'rI', ik: -1e-3 }, 'The target branch current (−1 mA) has the opposite sign to the source (5 V).'],
    [{ drive: 'i', i: 0.01, solveFor: 'rI', ik: 0.01 }, 'The target branch current (10 mA) is not less than the source current (10 mA).'],
    [{ drive: 'vs', v: 5, rs: 10, solveFor: 'rI', ik: 0.6 }, 'The target branch current (600 mA) is not less than the most the source can drive through its source resistance (500 mA).'],
  ];
  for (const [p, msg] of cases) {
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
  }
});

describe('Resistor network — warnings, notes and E-series', () => {
  it('E-series pick, tones and the miss warning (limit = max(tolerance, 0.5 %))', () => {
    const r = run({ conn: 'parallel', drive: 'v', parts: parts(10e3, 40e3), solveFor: 'rReq', k: 2, req: 8.6e3, eseries: 'E6' });
    const exact = 1 / (1 / 8.6e3 - 1 / 10e3);
    expect(val(r, 'parts.1.r')).toBeCloseTo(exact, 6); // 61.43 kΩ → E6 bracket 47 k / 68 k
    expect(val(r, 'rE')).toBe(68e3);
    const t = r.tables.find((x) => x.id === 'eseries')!;
    expect(t.rows.map((x) => x.r)).toEqual([47e3, 68e3]);
    expect(t.rowTones).toEqual(['fail', 'fail']);
    expect(r.warnings.some((w) => w.startsWith('The nearest E6 value (68 kΩ) misses the target by'))).toBe(true);
    const fine = run({ conn: 'parallel', drive: 'v', parts: parts(10e3, 40e3), solveFor: 'rReq', k: 2, req: 8e3, eseries: 'E96' });
    expect(val(fine, 'rE')).toBe(40.2e3);
    expect(fine.warnings).toEqual([]);
  });
  it('chip beyond 2512, compliance, R_s loading, trim and low-ohm notes', () => {
    const shunt = run(def.examples!.find((e) => e.id === 'shunt')!.state);
    expect(shunt.warnings.some((w) => w.startsWith('R₂ dissipates 999 mW at 1 V: more than a 2512 chip'))).toBe(true);
    const c = run({ drive: 'i', i: 1, parts: parts(1e3, 2e3) });
    expect(c.warnings.some((w) => w.startsWith('The current source must deliver 666.7 V'))).toBe(true);
    expect(run({ drive: 'vs', v: 5, rs: 10, parts: parts(47, 100) }).notes.some((n) => n.startsWith('The source resistance drops'))).toBe(true);
    expect(run({ parts: parts(100, 20e3) }).notes.some((n) => n.startsWith('R₂ is over 100 × the smallest'))).toBe(true);
    expect(run({ conn: 'series', parts: parts(100, 20e3) }).notes.some((n) => n.startsWith('R₁ is under 1 % of the largest'))).toBe(true);
    expect(run({ parts: parts(0.1, 0.1, 0.1, 0.1) }).notes.some((n) => n.startsWith('R_eq below 0.1 Ω'))).toBe(true);
    const hv = run(def.examples!.find((e) => e.id === 'series-hv')!.state);
    expect(table(hv).rows.map((x) => x.chip)).toEqual(['2010', '2010', '2010', '2010']); // 250 V each: the voltage, not the power, sets the size
  });
  it('a lone branch cannot take a share target: analysis with a note, and sync returns to analysis', () => {
    const st = { ...def.defaults(), parts: parts(1e3), k: 1, solveFor: 'rShare' } as RnState;
    const r = def.compute(st);
    expect(r.ok).toBe(true);
    expect(r.notes[0]).toMatch(/^A single branch carries the whole current/);
    def.sync!(st);
    expect(st.solveFor).toBe('req');
  });
  it('R_s applies in series too: it lowers the current like one more resistor', () => {
    const a = run({ conn: 'series', drive: 'vs', v: 10, rs: 1e3, parts: parts(1e3, 2e3) });
    const b = run({ conn: 'series', drive: 'v', v: 10, parts: parts(1e3, 1e3, 2e3) });
    expect(val(a, 'iTot')).toBeCloseTo(val(b, 'iTot'), 15);
  });
});

describe('Resistor network — physics sanity', () => {
  it('parallel R_eq is below the smallest part, series above the largest; adding a part moves them the right way', () => {
    const p = parts(1e3, 2.2e3, 4.7e3);
    expect(val(run({ conn: 'parallel', parts: p }), 'req')).toBeLessThan(1e3);
    expect(val(run({ conn: 'series', parts: p }), 'req')).toBeGreaterThan(4.7e3);
    expect(val(run({ conn: 'parallel', parts: [...p, { id: 9, r: 1e6, tol: 1 }] }), 'req')).toBeLessThan(val(run({ conn: 'parallel', parts: p }), 'req'));
  });
  it('shares sum to 1; series sensitivities sum to 1', () => {
    const r = run({ drive: 'i', i: 0.01, parts: parts(1e3, 2.2e3, 4.7e3) });
    expect(table(r).rows.reduce((a, x) => a + (x.cur as number), 0)).toBeCloseTo(1, 12);
    expect(table(r).rows.reduce((a, x) => a + (x.i as number), 0)).toBeCloseTo(0.01, 14);
    const s = run({ conn: 'series', parts: parts(1e3, 2.2e3, 4.7e3) });
    expect(table(s).rows.reduce((a, x) => a + (x.sens as number), 0)).toBeCloseTo(1, 12);
  });
  it('the source resistance tends to the ideal sources at its limits', () => {
    const p = parts(220, 470);
    expect(val(run({ drive: 'vs', v: 5, rs: 0, parts: p }), 'ik')).toBeCloseTo(val(run({ drive: 'v', v: 5, parts: p }), 'ik'), 15);
    const big = run({ drive: 'vs', v: 5e6 / 1e3, rs: 1e6, parts: p }); // ≈ 5 mA current source
    expect(val(big, 'ik') / val(run({ drive: 'i', i: 5e-3, parts: p }), 'ik')).toBeCloseTo(1, 3);
  });
});

describe('Resistor network — mode switches', () => {
  const all = (fs: FieldSpec[]): FieldSpec[] => fs.flatMap((f) => (f.kind === 'section' || f.kind === 'group' ? all(f.fields) : f.kind === 'list' ? all(f.fields) : [f]));
  const F = all(def.fields);
  it('switching the connection returns to analysis; switching the drive drops a current target only', () => {
    const conn = F.find((f) => f.kind === 'select' && f.key === 'conn') as any;
    const drive = F.find((f) => f.kind === 'select' && f.key === 'drive') as any;
    const s = { ...def.defaults(), solveFor: 'rReq' } as RnState;
    conn.apply('series', s, s);
    expect(s.solveFor).toBe('req');
    s.solveFor = 'rShare';
    drive.apply('i', s, s);
    expect(s.solveFor).toBe('rShare');
    s.solveFor = 'rI';
    drive.apply('vs', s, s);
    expect(s.solveFor).toBe('req');
  });
  it('◎ on another resistor seeds its own share and current as targets (review: no 501 nΩ answer)', () => {
    const r = F.find((f) => f.kind === 'number' && f.key === 'r') as any;
    const s = { ...def.defaults(), parts: parts(1e3, 2.2e3, 4.7e3), drive: 'i', i: 0.01, solveFor: 'rI', k: 1, ik: 7e-3, share: 70 } as RnState;
    r.onSolve(s.parts[2], s);
    expect(s.k).toBe(3);
    const a = def.compute(s);
    expect(val(a, 'parts.2.r')).toBeCloseTo(4.7e3, 6);
  });
  it('removing the solved resistor returns to analysis; duplicate ids are repaired', () => {
    const s = { ...def.defaults(), parts: parts(1e3, 2e3), solveFor: 'rReq', k: 7 } as RnState;
    def.sync!(s);
    expect(s.solveFor).toBe('req');
    expect(s.k).toBe(1);
    const d = { ...def.defaults(), parts: [{ id: 1, r: 1, tol: 1 }, { id: 1, r: 2, tol: 1 }] } as RnState;
    def.sync!(d);
    expect(new Set(d.parts.map((p) => p.id)).size).toBe(2);
  });
  it('the solved resistor follows its identity when a resistor above it is removed', () => {
    const s = { ...def.defaults(), parts: parts(1e3, 2e3, 3e3), solveFor: 'rReq', k: 3, req: 1e3 } as RnState;
    s.parts.splice(0, 1);
    def.sync!(s);
    expect(s.solveFor).toBe('rReq');
    expect(def.compute(s).results.find((x) => x.solved)!.key).toBe('parts.1.r');
  });
  it('steer 25 % of 20 mA into R₂ beside 1 k and 3.3 k: G₂ = s·G_o/(1 − s)', () => {
    const r = run(def.examples!.find((e) => e.id === 'steer-25')!.state);
    const go = 1 / 1e3 + 1 / 3.3e3;
    expect(val(r, 'parts.1.r')).toBeCloseTo((1 - 0.25) / (0.25 * go), 9);
    expect(val(r, 'ik')).toBeCloseTo(5e-3, 12);
  });
  it('the R_eq of eight 0.1 mΩ in parallel (12.5 µΩ) is not refused by the range guard', () => {
    const st = { ...def.defaults(), parts: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, r: 1e-4, tol: 1 })) } as RnState;
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    expect(st.req).toBeCloseTo(1.25e-5, 18);
  });
});

describe('Resistor network — examples', () => {
  it('first example equals the defaults', () => {
    expect({ ...def.defaults(), ...def.examples![0].state }).toEqual(def.defaults());
  });
  for (const e of def.examples!) {
    it(`example computes: ${e.label}`, () => {
      const r = runCompute(def, normalizeState(def, structuredClone(e.state)));
      expect(r.ok, r.error).toBe(true);
    });
  }
});

// ── fuzz through runCompute
function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}
const lu = (rnd: () => number, a: number, b: number) => a * (b / a) ** rnd();
function randomState(rnd: () => number): RnState {
  const n = 1 + Math.floor(rnd() * 8);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const p = Array.from({ length: n }, (_, i) => ({ id: i + 1, r: rnd() < 0.05 ? pick([1e-4, 1e13]) : lu(rnd, 1e-4, 1e13), rUnit: 'kΩ', tol: 50 * rnd() ** 2 }));
  return {
    ...def.defaults(),
    conn: pick(['series', 'parallel'] as const),
    drive: pick(['none', 'v', 'i', 'vs'] as const),
    v: (rnd() < 0.5 ? -1 : 1) * lu(rnd, 1e-6, 1e6),
    i: (rnd() < 0.5 ? -1 : 1) * lu(rnd, 1e-12, 1e5),
    rs: rnd() < 0.2 ? 0 : lu(rnd, 1e-4, 1e12),
    parts: p,
    k: 1 + Math.floor(rnd() * n),
    solveFor: pick(['req', 'rReq', 'rShare', 'rI'] as const),
    req: lu(rnd, 1e-5, 1e14),
    share: 100 * rnd(),
    ik: (rnd() < 0.5 ? -1 : 1) * lu(rnd, 1e-12, 1e5),
    eseries: pick(['E6', 'E12', 'E24', 'E48', 'E96']),
  };
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('Resistor network — fuzz (runCompute)', () => {
  it('400 random states: no throw, finite values, clean text, errors explained, solved values in range, stable', () => {
    const rnd = rng(3);
    let ok = 0;
    for (let k = 0; k < 400; k++) {
      const st = normalizeState(def, randomState(rnd)) as RnState;
      const snap = JSON.stringify(st);
      const r = runCompute(def, st);
      expect(r.error ?? '', snap).not.toMatch(/is outside the range this input accepts|could not be calculated/);
      if (!r.ok) {
        expect(r.errorDetail?.length, snap).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${x.key} ${snap}`).toBe(true);
        expect(x.display, `${x.key} ${snap}`).not.toMatch(BAD);
        if (x.solved && typeof x.value === 'number') {
          const f = findField(def.fields, x.key)?.field as { min?: number; max?: number } | undefined;
          if (f?.min != null) expect(x.value, `${x.key} ${snap}`).toBeGreaterThanOrEqual(f.min * (1 - 1e-9));
          if (f?.max != null) expect(x.value, `${x.key} ${snap}`).toBeLessThanOrEqual(f.max * (1 + 1e-9));
        }
      }
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(BAD);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const v of [...s.x, ...s.y]) expect(Number.isFinite(v), `${g.id} ${snap}`).toBe(true);
      const again = runCompute(def, st);
      expect(again.results.map((x) => x.display)).toEqual(r.results.map((x) => x.display));
    }
    expect(ok).toBeGreaterThan(200);
  });
  it('valid analysis inputs are never refused', () => {
    const rnd = rng(5);
    for (let k = 0; k < 300; k++) {
      const st = randomState(rnd);
      st.solveFor = 'req';
      const r = runCompute(def, normalizeState(def, st));
      expect(r.ok, `${r.error} ${JSON.stringify(st)}`).toBe(true);
    }
  });
});
