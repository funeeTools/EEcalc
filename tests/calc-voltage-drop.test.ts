import { describe, expect, it } from 'vitest';
import { def, type VdState } from '@/calculators/voltage-drop/def';
import { conductor, dropApprox, receivingExact, skinYs, sizesOf } from '@/calculators/voltage-drop/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<VdState>) => def.compute({ ...def.defaults(), ...p });
const awg = (n: string) => sizesOf('awg').find((z) => z.name === n)!.area;

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
  for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
}

describe('voltage drop — equations', () => {
  it('Schneider Electric Electrical Installation Guide, voltage-drop example: 35 mm² Cu, 50 m, 100 A at cos φ 0.8, 400 V three-phase → ≈ 1 V/A/km, ≈ 5 V', () => {
    const r = run(def.examples!.find((e) => e.id === 'schneider-g')!.state);
    // Annex G: √3·(ρ₁/S·cos φ + λ·sin φ) = √3·(0.0225/35·0.8 + 0.08e-3·0.6) per metre
    const vPerAkm = Math.sqrt(3) * ((0.0225 / 35) * 0.8 + 0.08e-3 * 0.6) * 1e3;
    expect(vPerAkm).toBeCloseTo(0.974, 3); // the guide's table rounds to 1 V/A/km
    expect(res(r, 'drop')).toBeCloseTo(vPerAkm * 100 * 0.05, 10);
    expect(Math.abs(res(r, 'drop') - 5) / 5).toBeLessThan(0.03);
  });
  it('NEC Chapter 9 Table 8: 12 AWG solid copper 1.93 Ω/kft at 75 °C (ρ/A basis)', () => {
    const k = conductor('cu', awg('12 AWG'), 75, 0, 'rho');
    expect(k.rdc * 304.8).toBeCloseTo(1.93, 2);
  });
  it('IEC 60287-1-1 skin effect: y_s = x_s⁴/(192 + 0.8 x_s⁴) with x_s² = 8πf·10⁻⁷/R′', () => {
    const r = 0.0754e-3 * (1 + 0.00393 * 70); // 240 mm² at 90 °C
    const xs2 = (8 * Math.PI * 50 * 1e-7) / r;
    expect(skinYs(r, 50)).toBeCloseTo((xs2 * xs2) / (192 + 0.8 * xs2 * xs2), 15);
    expect(skinYs(12.1e-3, 50)).toBeLessThan(1e-5); // 1.5 mm²: negligible
  });
  it('Python reference values (independent re-implementation)', () => {
    expect(res(run({}), 'dropPct')).toBeCloseTo(4.181393760238674, 10);
    expect(res(run(def.examples!.find((e) => e.id === 'us-branch')!.state), 'dropPct')).toBeCloseTo(4.828902601148929, 10);
    const al = run({ system: 'ac3', v: 400, loadBy: 'p', p: 160e3, pf: 0.9, len: 120, material: 'al', area: 240e-6, parallel: 2, temp: 90, rBasis: 'rho', x: 0.08e-3 });
    expect(res(al, 'dropPct')).toBeCloseTo(1.1416653913026789, 10);
  });
  it('exact phasor drop is close to the code formula for a few-% drop and equal for DC', () => {
    const u = dropApprox('ac3', 100, 50, 0.6e-3, 0.08e-3, 0.8);
    const exact = 400 - receivingExact('ac3', 400, 100, 50, 0.6e-3, 0.08e-3, 0.8);
    expect(Math.abs(exact - u) / 400).toBeLessThan(1e-4);
    expect(12 - receivingExact('dc', 12, 10, 5, 3e-3, 0, 1)).toBeCloseTo(dropApprox('dc', 10, 5, 3e-3, 0, 1), 12);
  });
  it('drop scales linearly with length and current, inversely with parallel conductors', () => {
    const a = res(run({}), 'dropPct');
    expect(res(run({ len: 60 }), 'dropPct') / a).toBeCloseTo(2, 10);
    expect(res(run({ i: 40 }), 'dropPct') / a).toBeCloseTo(2, 10);
    expect(res(run({ parallel: 2 }), 'dropPct') / a).toBeCloseTo(0.5, 10);
  });
});

describe('voltage drop — solve round trips', () => {
  const base: Partial<VdState> = { system: 'ac3', v: 400, loadBy: 'i', i: 63, pf: 0.85, len: 80, area: 16e-6, limit: 3, limitStd: 'custom' };
  it('length for the limit → forward gives the limit', () => {
    const r = run({ ...base, solveFor: 'len' });
    expect(res(run({ ...base, len: res(r, 'len') }), 'dropPct')).toBeCloseTo(3, 10);
  });
  it('current (and power) for the limit → forward gives the limit', () => {
    const r = run({ ...base, solveFor: 'current' });
    expect(res(run({ ...base, i: res(r, 'i') }), 'dropPct')).toBeCloseTo(3, 10);
    const rp = run({ ...base, loadBy: 'p', solveFor: 'current' });
    expect(res(run({ ...base, loadBy: 'p', p: res(rp, 'p') }), 'dropPct')).toBeCloseTo(3, 10);
  });
  it('size: the smallest standard size meets the limit and the one below does not', () => {
    const r = run({ ...base, solveFor: 'size' });
    const a = res(r, 'area');
    expect(a).toBeCloseTo(16e-6, 12);
    expect(res(run({ ...base, area: a }), 'dropPct')).toBeLessThanOrEqual(3);
    expect(res(run({ ...base, area: 10e-6 }), 'dropPct')).toBeGreaterThan(3);
  });
});

describe('voltage drop — errors (exact messages)', () => {
  const cases: [Partial<VdState>, string][] = [
    [{ v: 0 }, 'Supply voltage must be more than 0.'],
    [{ loadBy: 'p', pf: 0 }, 'A load given by its power needs a power factor above 0.'],
    [{ limit: 0 }, 'Drop limit must be more than 0.'],
    [{ i: 0 }, 'The load must draw some current.'],
    [{ solveFor: 'size', i: 5000 }, 'Even the largest IEC 60228 size here (300 mm²) drops 13.12 %, more than the 5.0 % limit.'],
    [{ solveFor: 'len', i: 1e-6, area: 300e-6 }, 'At this current the cable could be longer than 1000 km before the drop reaches 5.0 %.'],
    [{ parallel: 1.5 }, 'Conductors in parallel must be a whole number of at least 1.'],
  ];
  for (const [st, msg] of cases)
    it(msg, () => {
      const r = run(st);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
});

describe('voltage drop — warnings and status', () => {
  it('over the limit, very large drop, skin-fit range, reactance note', () => {
    const us = run(def.examples!.find((e) => e.id === 'us-branch')!.state);
    expect(us.status?.text).toBe('OVER LIMIT');
    expect(us.warnings[0]).toMatch(/^The drop \(4.83 %\) is over the 3.0 % limit/);
    expect(run({ len: 100 }).warnings[0]).toMatch(/^A 13.9 % drop is far outside normal practice/);
    expect(run({ area: 0.01, f: 1000 }).notes.some((w) => w.startsWith('x_s = '))).toBe(true);
    expect(run({ system: 'ac3', area: 300e-6, pf: 0.5, x: 0.15e-3 }).notes.some((n) => n.startsWith('The reactance contributes more'))).toBe(true);
    expect(run({}).status?.text).toBe('NEAR LIMIT');
    expect(run({ len: 10 }).status?.text).toBe('OK');
  });
  it('the size table tones rows against the limit', () => {
    const t = run({}).tables[0];
    t.rows.forEach((row, k) => expect(t.rowTones![k]).toBe((row.pct as number) > 5 ? 'fail' : (row.pct as number) > 4 ? 'warn' : 'pass'));
  });
});

describe('voltage drop — examples and fuzz', () => {
  it('every example computes cleanly; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...e.state });
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      clean(r);
    }
  });
  it('400 random states through runCompute: no throw, finite, failures explained, recompute stable', () => {
    let seed = 1234;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * rnd());
    const solves = ['dropPct', 'len', 'size', 'current'] as const;
    const systems = ['dc', 'ac1', 'ac3'] as const;
    let ok = 0;
    for (let n = 0; n < 400; n++) {
      const st: VdState = {
        ...def.defaults(),
        solveFor: solves[n % 4], system: systems[Math.floor(n / 4) % 3], v: lg(-3, 6), loadBy: rnd() < 0.5 ? 'i' : 'p', i: lg(-6, 6), p: lg(-6, 10), pf: rnd(),
        f: 1e4 * rnd(), len: lg(-3, 6), material: rnd() < 0.5 ? 'cu' : 'al', sizeStd: rnd() < 0.5 ? 'iec' : 'awg', area: rnd() < 0.5 ? sizesOf('iec')[Math.floor(rnd() * 19)].area : lg(-9, -2),
        parallel: 1 + Math.floor(rnd() * 50), temp: -60 + 310 * rnd(), rBasis: (['table', 'rho', 'annexg'] as const)[Math.floor(rnd() * 3)], x: rnd() < 0.2 ? 0 : lg(-6, 0), skin: rnd() < 0.5,
        limitStd: 'custom', limit: lg(-2, 1.7),
      };
      const r = runCompute(def, st);
      if (!r.ok) {
        expect(r.error, JSON.stringify(st)).toBeTruthy();
        expect(r.errorDetail?.length ?? 0).toBeGreaterThan(0);
        continue;
      }
      ok++;
      clean(r);
      const r2 = runCompute(def, { ...st });
      for (const x of r.results) if (typeof x.value === 'number' && x.value !== 0) expect(res(r2, x.key) / x.value, x.key).toBeCloseTo(1, 6);
    }
    expect(ok).toBeGreaterThan(200);
  });
});

describe('voltage drop — review regressions', () => {
  it('IEC 60287-1-1 large-conductor skin formulas above x_s = 2.8 (300 mm² Cu at 70 °C, IEC 60228 basis)', () => {
    const at = (f: number) => conductor('cu', 300e-6, 70, f, 'table').r * 1e3;
    expect(at(1e3)).toBeCloseTo(0.170, 3); // was 0.147 with the x_s ≤ 2.8 fit
    expect(at(1e4)).toBeCloseTo(0.495, 3); // was 0.162
    const xs = 3.3; // middle range, continuity at 2.8 and 3.8 within the standard's fit accuracy
    const r = (8 * Math.PI * 50 * 1e-7) / (xs * xs);
    expect(skinYs(r, 50)).toBeCloseTo(-0.136 - 0.0177 * xs + 0.0563 * xs * xs, 12);
  });
  it('switching Load given as keeps the operating point (lighting example: 5.96 A, not the stale 20 A)', () => {
    const st = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'lighting-pmax')!.state } as VdState;
    runCompute(def, st);
    const sel = def.fields.flatMap((f) => (f.kind === 'section' ? f.fields : [f])).find((f) => f.kind === 'select' && f.key === 'loadBy') as { apply: (v: string, s: unknown, r: unknown) => void };
    st.loadBy = 'i';
    sel.apply('i', st, st);
    const r = runCompute(def, st);
    expect(st.i).toBeCloseTo(5.957, 3);
    expect(res(r, 'dropPct')).toBeCloseTo(3, 9);
  });
});
