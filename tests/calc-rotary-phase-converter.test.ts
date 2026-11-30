import { describe, expect, it } from 'vitest';
import { def, type RpcState } from '@/calculators/rotary-phase-converter/def';
import { HP } from '@/calculators/induction-motor-slip/def';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const ex = (id: string) => ({ ...D(), ...def.examples!.find((e) => e.id === id)!.state }) as RpcState;

describe('RPC: Phase-A-Matic RTN (2021) sizing guideline', () => {
  it('worked example: 10 hp compactor peaking at 40 A → 40 / 2.8 = 14.3 hp developed → converter ≥ 14.3 hp (their R-15)', () => {
    const r = def.compute(ex('pam-compactor'));
    expect(res(r, 'idler') / HP).toBeCloseTo(14.2857, 3);
  });
  it('“a 30 hp converter could run motors totalling up to 90 hp”', () => {
    const r = def.compute({ ...D(), solveFor: 'check', idler: 30 * HP, leg: false });
    expect(res(r, 'maxTotal') / HP).toBeCloseTo(90, 9);
  });
  it('category factors 1, 1.5, 2, 3 for one motor; at least 1.5 with several', () => {
    for (const [cat, k] of [['1', 1], ['2', 1.5], ['3', 2], ['4', 3]] as const) {
      const one = def.compute({ ...D(), cat, largest: 4 * HP, group: 0, total: 0, leg: false });
      expect(res(one, 'idler') / HP).toBeCloseTo(4 * k, 9);
      const many = def.compute({ ...D(), cat, largest: 4 * HP, group: 0, total: 8 * HP, leg: false });
      expect(res(def.compute({ ...D(), cat, largest: 4 * HP, group: 0, total: 0, leg: false }), 'idler') / HP).toBeCloseTo(4 * k, 9);
      expect(res(many, 'idler') / HP).toBeCloseTo(4 * Math.max(k, 1.5), 9);
    }
    // running total over 3 × the starting need sets the size
    expect(res(def.compute({ ...D(), cat: '1', largest: 2 * HP, group: 0, total: 15 * HP, leg: false }), 'idler') / HP).toBeCloseTo(5, 9);
  });
});

describe('RPC: generated leg (Python reference: independent phase-domain nodal solve)', () => {
  it('default 3 hp idler, 40 µF L1–L3 at 220 V 60 Hz', () => {
    const r = def.compute(D());
    expect(res(r, 'v23')).toBeCloseTo(210.48336585042188, 8);
    expect(res(r, 'v31')).toBeCloseTo(222.3987789901098, 8);
    expect(res(r, 'vuf')).toBeCloseTo(0.03322173927022719, 10);
    expect(res(r, 'i3')).toBeCloseTo(3.353694577164806, 8);
    expect(res(r, 'slip0')).toBeCloseTo(0.000126683169505586, 9);
  });
  it('more capacitance raises the generated leg', () => {
    const a = def.compute({ ...D(), solveFor: 'check', c13: 20e-6 });
    const b = def.compute({ ...D(), solveFor: 'check', c13: 60e-6 });
    expect(res(b, 'v23')).toBeGreaterThan(res(a, 'v23'));
  });
});

describe('RPC: round trips', () => {
  it('largest motor ↔ minimum converter, for one and several motors', () => {
    for (const total of [0, 20 * HP]) {
      const a = def.compute({ ...D(), solveFor: 'largest', cat: '3', idler: 10 * HP, group: 0, total, leg: false });
      const b = def.compute({ ...D(), solveFor: 'idler', cat: '3', largest: res(a, 'largest'), group: 0, total, leg: false });
      expect(res(b, 'idler') / HP).toBeCloseTo(10, 6);
    }
  });
  it('balancing capacitor fed back gives the same unbalance and is a minimum', () => {
    const a = def.compute(ex('balance-cap'));
    const c = res(a, 'c13');
    const b = def.compute({ ...ex('balance-cap'), solveFor: 'check', c13: c });
    expect(res(b, 'vuf')).toBeCloseTo(res(a, 'vuf'), 12);
    expect(res(def.compute({ ...ex('balance-cap'), solveFor: 'check', c13: c * 1.05 }), 'vuf')).toBeGreaterThan(res(b, 'vuf'));
    expect(res(def.compute({ ...ex('balance-cap'), solveFor: 'check', c13: c * 0.95 }), 'vuf')).toBeGreaterThan(res(b, 'vuf'));
  });
});

describe('RPC: errors (§5b)', () => {
  const cases: [Partial<RpcState>, string][] = [
    [{ v: NaN }, 'Supply voltage is not a number.'],
    [{ solveFor: 'largest', idler: 0 }, 'Converter rating must be more than 0.'],
    [{ p: 3 }, 'The number of idler poles (3) must be an even number of at least 2.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = def.compute({ ...D(), ...p });
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('RPC: warnings and examples', () => {
  it('undersized, running-total and unbalanced-leg warnings', () => {
    expect(def.compute(ex('undersized')).warnings.some((w) => w.includes('smaller than the 1.5 × rule'))).toBe(true);
    expect(def.compute({ ...D(), solveFor: 'check', total: 20 * HP, leg: false }).warnings.some((w) => w.includes('three times'))).toBe(true);
    expect(def.compute({ ...D(), solveFor: 'check', c13: 10e-6 }).warnings.some((w) => w.includes('generated leg differs'))).toBe(true);
  });
  it('examples compute, first equals defaults; turning the analysis off moves the C₁₃ solve to the check', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const e of def.examples!) expect(def.compute(ex(e.id)).ok, e.id).toBe(true);
    const st: any = { ...ex('balance-cap'), leg: false };
    def.sync!(st);
    expect(st.solveFor).toBe('check');
  });
});

describe('RPC: fuzz through runCompute', () => {
  it('320 random states never throw and never show NaN', () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let i = 0; i < 320; i++) {
      const st: any = { ...D(), solveFor: (['check', 'idler', 'largest', 'c13'] as const)[i % 4], cat: String(1 + Math.floor(rnd() * 4)), largest: lu(1e-3, 1e7), group: rnd() * lu(1, 1e7), total: rnd() * lu(1, 1e7), idler: lu(1e-3, 1e7), leg: rnd() < 0.7, v: lu(1, 1e5), f: lu(1, 1000), p: 2 * Math.ceil(rnd() * 4), r1: rnd() * lu(1e-3, 1e3), x1: rnd() * lu(1e-3, 1e3), r2: lu(1e-3, 1e3), x2: rnd() * lu(1e-3, 1e3), xm: lu(1e-2, 1e4), pRot: rnd() * lu(1, 1e4), c13: rnd() * lu(1e-9, 1), c23: rnd() < 0.5 ? 0 : rnd() * lu(1e-9, 1e-3) };
      const r = runCompute(def as any, st);
      if (!r.ok) expect(r.errorDetail?.length).toBeGreaterThan(0);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(/NaN|undefined|Infinity/.test(x.display + (x.note ?? '')), `${x.key}: ${x.display}`).toBe(false);
      }
      for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});

describe('RPC: review regressions (2026-11-30)', () => {
  it('two motors started together get the 1.5 × rule (cat. 1, 2 hp largest, 4 hp together → 6 hp)', () => {
    expect(res(def.compute({ ...D(), cat: '1', largest: 2 * HP, group: 4 * HP, total: 4 * HP, leg: false }), 'idler') / HP).toBeCloseTo(6, 9);
  });
  it('a generated-leg failure keeps the sizing answer and becomes a warning', () => {
    const r = def.compute({ ...D(), solveFor: 'check', pRot: 5000 });
    expect(r.ok).toBe(true);
    expect(res(r, 'reqStart') / HP).toBeCloseTo(3, 9);
    expect(r.warnings.some((w) => w.startsWith('Generated leg: the idler cannot keep running'))).toBe(true);
  });
  it('largest-motor solve with a started-together group too big for the idler is a clear error, not a contradiction', () => {
    const r = def.compute({ ...D(), solveFor: 'largest', idler: 3 * HP, group: 5 * HP, leg: false });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The motors started together (5.00 hp (3.73 kW)) already need a larger converter than 3.00 hp (2.24 kW).');
  });
  it('category 5 (hydraulic): converter ≥ the hp developed', () => {
    expect(def.compute(ex('pam-compactor')).results.find((x) => x.key === 'factor')!.note).toMatch(/category 5/);
  });
  it('no-load slip: first sign change from s ≈ 0, even if net power dips negative again near s_max (review case 233)', () => {
    const st = { ...D(), solveFor: 'check' as const, cat: '4' as const, largest: 3922.11877800667, group: 5321.633468514352, total: 4323.925429285505, idler: 7261.640733262533, leg: true, v: 220, f: 60, p: 4, pRot: 0, c13: 2.7866522357055512e-5, c23: 3.302683125936819e-5, r1: 0.9178432974748011, x1: 0.9938003204121123, r2: 2.13920817576128, x2: 1.0928222922991153, xm: 65.51338197481616 };
    const r = def.compute(st);
    expect(r.warnings.some((w) => w.startsWith('Generated leg: the idler cannot'))).toBe(false);
    expect(res(r, 'slip0')).toBeGreaterThan(0);
    expect(res(r, 'slip0')).toBeLessThan(0.01);
  });
});
