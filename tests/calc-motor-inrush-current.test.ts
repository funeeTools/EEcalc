import { describe, expect, it } from 'vitest';
import { def, type InState } from '@/calculators/motor-inrush-current/def';
import { HP, NEC, peakFactor } from '@/calculators/motor-inrush-current/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const C = (p: Partial<InState>) => def.compute({ ...D(), ...p });
const DC: Partial<InState> = { kind: 'dc', necType: 'dc' };

describe('motor inrush: published values', () => {
  it('US DOE Motor Systems Tip Sheet #6: first peak up to about 2.8 × the rms locked-rotor current (κ → 2 as X/R → ∞)', () => {
    expect(peakFactor(0.02).k).toBeGreaterThan(1.9);
    expect(peakFactor(0.02).k).toBeLessThan(2);
    expect(peakFactor(1).k).toBeCloseTo(1, 6); // purely resistive: no DC offset
    expect(res(C({ pfLR: 0.02 }), 'iMax') / res(C({ pfLR: 0.02 }), 'iLR')).toBeLessThan(2 * Math.SQRT2);
  });
  it('NEC Table 430.52(C)(1) (EEPower 2024): 300 / 175 / 250 % for squirrel cage; 150 % for wound rotor and DC', () => {
    expect(NEC.ac).toEqual({ ntd: 300, td: 175, itb: 250 });
    expect(NEC.wound).toEqual({ ntd: 150, td: 150, itb: 150 });
    const t = C({ iN: 28 }).tables[0];
    expect(t.rows.map((r) => r.amps)).toEqual([84, 49, 70]);
  });
  it('Chapman 4th ed. code-letter example (numbering unverified): 15 hp, 208 V, code F → 233 A', () => {
    expect(res(C({ pN: 15 * HP, vl: 208, lrBy: 'letter', letter: 'F' }), 'iLR')).toBeCloseTo(233.1, 0);
  });
});

describe('motor inrush: Python reference (independent script)', () => {
  it('AC default: κ(0.35) = 1.33907 (brute force over 0.1° closing angles)', () => {
    expect(res(C({}), 'kPk')).toBeCloseTo(1.339069, 5);
    expect(res(C({}), 'iMax')).toBeCloseTo(Math.SQRT2 * 199.5 * 1.3390694, 2);
  });
  it('DC direct start: peak 201.325 A (RK4 reference); ramp 56.44 ms → 40.000 A', () => {
    expect(Math.abs(res(C({ ...DC, tr: 0 }), 'iMax') / 201.324998 - 1)).toBeLessThan(1e-4); // peak sampled on each method's step grid
    expect(Math.abs(res(C({ ...DC, tr: 0.05644291802580352 }), 'iMax') / 39.99997469 - 1)).toBeLessThan(1e-4);
  });
  it('long ramp approaches T_L/K + J·V/(K²·t_r)', () => {
    const r = C({ ...DC, tr: 2 });
    expect(Math.abs(res(r, 'iMax') / (6 + (2e-4 * 24) / (0.0025 * 2)) - 1)).toBeLessThan(0.02);
  });
});

describe('motor inrush: round trip and sanity', () => {
  it('ramp → peak → ramp', () => {
    const a = C({ ...DC, tr: 0.12 });
    const b = C({ ...DC, solveFor: 'tr', iMax: res(a, 'iMax'), tr: 1 });
    expect(res(b, 'tr')).toBeCloseTo(0.12, 6);
  });
  it('a limit above the direct-start peak needs no ramp; the peak falls with the ramp time and the PF', () => {
    expect(res(C({ ...DC, solveFor: 'tr', iMax: 250 }), 'tr')).toBe(0);
    expect(res(C({ ...DC, tr: 0.4 }), 'iMax')).toBeLessThan(res(C({ ...DC, tr: 0.1 }), 'iMax'));
    expect(res(C({ pfLR: 0.2 }), 'kPk')).toBeGreaterThan(res(C({ pfLR: 0.4 }), 'kPk'));
  });
});

describe('motor inrush: errors (§5b), warnings, examples, fuzz', () => {
  const cases: [Partial<InState>, string][] = [
    [{ pfLR: NaN }, 'Locked-rotor PF is not a number.'],
    [{ lrBy: 'letter', letter: 'Q' }, 'Code letter (Q) is not a NEMA code letter.'],
    [{ ...DC, solveFor: 'tr', iMax: 5 }, 'The current limit (5 A) is not above the current the load torque needs (6 A).'],
    [{ ...DC, solveFor: 'tr', iMax: 6.01, j: 1 }, 'A ramp longer than the largest this page accepts (10 000 s) would be needed to keep the peak below 6.01 A.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = C(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(0);
    });
  it('warnings', () => {
    expect(C({ pfLR: 0.8 }).warnings.some((w) => w.includes('high for an induction motor'))).toBe(true);
    expect(C({ ...DC, tl: 20 }).warnings.some((w) => w.includes('never turns'))).toBe(true);
    expect(C({}).warnings).toEqual([]);
  });
  it('examples compute, first equals defaults', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const ex of def.examples!) expect(def.compute({ ...D(), ...ex.state } as InState).ok, ex.id).toBe(true);
  });
  it('fuzz: 300 states through runCompute', () => {
    let seed = 23;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const L = ['A', 'C', 'G', 'K', 'P', 'U', 'V'];
    for (let k = 0; k < 300; k++) {
      const dc = rnd() < 0.5;
      const st: any = { ...D(), kind: dc ? 'dc' : 'ac', solveFor: dc && rnd() < 0.5 ? 'tr' : 'ipk', pN: lu(1, 1e8), vl: lu(1, 1e5), f: lu(1, 400), iN: lu(1e-3, 1e5), lrBy: rnd() < 0.5 ? 'ratio' : 'letter', iRatio: 1 + 19 * rnd(), letter: L[Math.floor(rnd() * 7)], pfLR: 0.02 + 0.98 * rnd(), necType: dc ? 'dc' : rnd() < 0.5 ? 'ac' : 'wound', v: lu(0.1, 1e4), r: lu(1e-3, 1e2), l: rnd() < 0.2 ? 0 : lu(1e-7, 1e-1), kt: lu(1e-3, 10), j: lu(1e-8, 1), tl: rnd() * lu(1e-3, 10), tr: rnd() < 0.3 ? 0 : lu(1e-4, 10), iMax: lu(1e-3, 1e4) };
      const r = runCompute(def as any, st);
      if (!r.ok) expect(r.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(/NaN|undefined|Infinity/.test(x.display + (x.note ?? '')), `${x.key}: ${x.display}`).toBe(false);
      }
      for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.y.every(Number.isFinite), g.id).toBe(true);
    }
  }, 60000);
});

describe('motor inrush: review regressions (2026-11-30)', () => {
  it('code letter top is the NEC upper value (G 6.29 kVA/hp), V notes the open band', () => {
    const r = C({ lrBy: 'letter', letter: 'G', pN: 20 * HP, vl: 460 });
    expect(res(r, 'iLR')).toBeCloseTo((6.29 * 20 * 1000) / (Math.sqrt(3) * 460), 9);
    expect(C({ lrBy: 'letter', letter: 'V' }).notes.some((n) => n.includes('open-ended'))).toBe(true);
  });
});
