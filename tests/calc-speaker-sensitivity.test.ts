import { describe, expect, it } from 'vitest';
import { def, type SpkState } from '@/calculators/speaker-sensitivity/def';
import { sensVFromW, sensWFromV, sineRatingFor, splAt } from '@/calculators/speaker-sensitivity/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<SpkState>) => def.compute({ ...def.defaults(), ...p });
const res = (r: CalcReport, k: string) => {
  const x = r.results.find((y) => y.key === k);
  return (x ? x.value : (r.details as any)?.[k]) as number;
};
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;

describe('speaker: JBL Sound System Design Reference Manual (1999) ch. 2, inverse-square exercises', () => {
  it('ex. 1: 113 dB, 1 W at 30 m → 113 − 29.5 = 83.5 dB SPL', () => {
    const L = res(run(ex('jbl-30m')), 'spl');
    expect(L).toBeCloseTo(113 - 20 * Math.log10(30), 12);
    expect(Math.abs(L - 83.5)).toBeLessThan(0.05);
  });
  it('ex. 2: 118 dB, 100 W at 120 m → 118 + 20 − 42 = 96 dB SPL (nomograph reading; exact 96.416)', () => {
    const L = res(run(ex('jbl-120m')), 'spl');
    expect(L).toBeCloseTo(96.416375079, 8);
    expect(Math.abs(L - 96)).toBeLessThan(0.5);
  });
  it('adding power levels: 90 dB + 84 dB → about 91 dB (power sum)', () => {
    expect(10 * Math.log10(10 ** 9 + 10 ** 8.4)).toBeCloseTo(90.97, 2);
  });
});

describe('speaker: independent Python re-implementation (scratch spk_ref.py, pressure sums; 173 random points agree to 6e-15)', () => {
  it('defaults: 86.4473 dB SPL, peaks 101.4473, rating 79.0569 W, 2.83 V sensitivity 89.0048 dB', () => {
    const r = run({});
    expect(res(r, 'spl')).toBeCloseTo(86.447274949, 8);
    expect(res(r, 'lPk')).toBeCloseTo(101.447274949, 8);
    expect(res(r, 'rating')).toBeCloseTo(79.056941504, 8);
    expect(res(r, 'sensV')).toBeCloseTo(89.004828841, 8);
  });
  it('PA example: 2 × 98 dB/2.83 V 4 Ω at 12 m for 96 dB → 90.9589 W each, rating 720.80 W', () => {
    const r = run(ex('pa-power'));
    expect(res(r, 'p')).toBeCloseTo(90.958936972, 7);
    expect(res(r, 'rating')).toBeCloseTo(720.801, 2);
    expect(res(r, 'sensW')).toBeCloseTo(94.984871203, 8);
  });
  it('4 subwoofers in phase, +6 dB placement, 100 W each: 110 dB reached at 17.8673 m', () => {
    expect(res(run(ex('sub-coherent')), 'd')).toBeCloseTo(17.867343686, 7);
  });
});

describe('speaker: solve round trips', () => {
  const pts: Partial<SpkState>[] = [{}, ex('jbl-30m'), ex('pa-power'), ex('sub-coherent'), { sensAs: 'v', sensV: 92, z: 4, n: 3, sum: 'coherent', gb: -3, p: 0.02, d: 0.4, cf: 20 }];
  pts.forEach((p, i) => {
    it(`point ${i}: level → power → level and level → distance → level`, () => {
      const a = run({ ...p, solveFor: 'spl', p: p.p ?? 5, d: p.d ?? 3 });
      expect(a.ok).toBe(true);
      const L = res(a, 'spl');
      const b = run({ ...p, solveFor: 'p', d: res(a, 'd'), spl: L });
      expect(Math.abs(res(b, 'p') / res(a, 'p') - 1)).toBeLessThan(1e-9);
      const c = run({ ...p, solveFor: 'd', p: res(a, 'p'), spl: L });
      expect(Math.abs(res(c, 'd') / res(a, 'd') - 1)).toBeLessThan(1e-9);
      const back = run({ ...p, solveFor: 'spl', p: res(b, 'p'), d: res(c, 'd') });
      expect(Math.abs(res(back, 'spl') - L)).toBeLessThan(1e-6);
    });
  });
});

describe('speaker: physics sanity', () => {
  it('−6.02 dB per doubling of distance, +3.01 dB per doubling of power', () => {
    expect(splAt(90, 1, 2, 1, 'power', 0) - splAt(90, 1, 1, 1, 'power', 0)).toBeCloseTo(-6.0206, 4);
    expect(splAt(90, 2, 1, 1, 'power', 0) - splAt(90, 1, 1, 1, 'power', 0)).toBeCloseTo(3.0103, 4);
  });
  it('two speakers: +3.01 dB uncorrelated, +6.02 dB in phase', () => {
    const one = res(run({}), 'spl');
    expect(res(run({ n: 2, sum: 'power' }), 'spl') - one).toBeCloseTo(3.0103, 4);
    expect(res(run({ n: 2, sum: 'coherent' }), 'spl') - one).toBeCloseTo(6.0206, 4);
  });
  it('1 W and 2.83 V sensitivities: +0.005 dB at 8 Ω, +3.015 dB at 4 Ω; round trip', () => {
    expect(sensVFromW(90, 8) - 90).toBeCloseTo(0.00483, 5);
    expect(sensVFromW(90, 4) - 90).toBeCloseTo(3.01513, 5);
    expect(sensWFromV(sensVFromW(87.3, 6), 6)).toBeCloseTo(87.3, 12);
  });
  it('amplifier rating equals the average power for a sine (3.01 dB) and doubles per 3 dB of crest factor', () => {
    expect(sineRatingFor(10, 20 * Math.log10(Math.SQRT2))).toBeCloseTo(10, 12);
    expect(sineRatingFor(10, 20 * Math.log10(Math.SQRT2) + 10 * Math.log10(2))).toBeCloseTo(20, 12);
  });
  it('the sensitivity form does not change the answer', () => {
    const a = run({ sensAs: 'w', sensW: 88, z: 4 });
    const b = run({ sensAs: 'v', sensV: sensVFromW(88, 4), z: 4 });
    expect(res(b, 'spl')).toBeCloseTo(res(a, 'spl'), 12);
  });
});

describe('speaker: errors (exact wording)', () => {
  const e = (p: Partial<SpkState>) => run(p).error;
  it('no answer', () => {
    expect(e({ solveFor: 'p', spl: 170, d: 30 })).toBe('The target level (170.0 dB SPL) needs 113 GW per speaker, more than the 1 MW this calculator accepts.');
    expect(e({ solveFor: 'p', spl: -40 })).toBe('The target level (−40.0 dB SPL) needs only 1.13 pW per speaker, less than the 1 µW this calculator accepts.');
    expect(e({ solveFor: 'd', spl: 160, p: 1 })).toBe('The target level (160.0 dB SPL) is more than these speakers reach even at 1 cm (129.0 dB SPL).');
    expect(e({ solveFor: 'd', spl: -40, p: 100 })).toBe('The target level (−40.0 dB SPL) is so low that the distance would be more than 100 km.');
  });
  it('input errors', () => {
    expect(e({ z: 0 })).toBe('Nominal impedance must be more than 0.');
    expect(e({ cf: -1 })).toBe('Crest factor cannot be negative.');
    expect(e({ p: 0 })).toBe('Power per speaker must be more than 0.');
    expect(e({ d: 0 })).toBe('Distance must be more than 0.');
    expect(e({ n: 1.5 })).toBe('Number of speakers must be a whole number of 1 or more.');
    expect(e({ sensW: NaN })).toBe('Sensitivity is not a number.');
    expect(e({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    for (const p of [{ solveFor: 'p' as const, spl: 170, d: 30 }, { z: 0 }]) expect(run(p).errorDetail!.length).toBeGreaterThanOrEqual(1);
  });
});

describe('speaker: warnings and notes', () => {
  it('near field below 1 m', () => expect(run(ex('near-field')).warnings.some((w) => w.includes('near field'))).toBe(true));
  it('unusual sensitivity', () => expect(run({ sensW: 125 }).warnings.some((w) => w.includes('outside the usual 70–120'))).toBe(true));
  it('very large amplifier', () => expect(run({ solveFor: 'p', spl: 105, d: 10 }).warnings.some((w) => w.includes('more than most single amplifier channels'))).toBe(true));
  it('4 Ω at 2.83 V, coherent sum, long throw notes', () => {
    expect(run({ sensAs: 'v', sensV: 90, z: 4 }).notes.some((n) => n.includes('draws 2 W at 2.83 V'))).toBe(true);
    expect(run({ n: 2, sum: 'coherent' }).notes.some((n) => n.includes('In-phase summation'))).toBe(true);
    expect(run({ d: 80 }).notes.some((n) => n.includes('ISO 9613-1'))).toBe(true);
  });
  it('no warnings for the defaults', () => expect(run({}).warnings).toEqual([]));
});

// ── fuzz through runCompute (core range guard and write-back included)
type Scope = Record<string, any>;
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function randomize(fields: FieldSpec[], scope: Scope, rnd: () => number): void {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') randomize(f.fields, scope, rnd);
    else if (f.kind === 'number') {
      const lo = f.min ?? -1e3;
      const hi = f.max ?? 1e3;
      let v = lo > 0 && hi / lo > 100 ? lo * (hi / lo) ** rnd() : lo + (hi - lo) * rnd();
      if (f.integer) v = Math.min(hi, Math.max(lo, Math.round(v)));
      scope[f.key] = v;
    } else if (f.kind === 'select') {
      const o = f.options[Math.floor(rnd() * f.options.length)];
      scope[f.key] = typeof o === 'string' ? o : o.value;
    }
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('speaker: examples and fuzz', () => {
  it('first example equals the defaults; examples compute, only the near-field one warns', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const x of def.examples!) {
      const r = run(x.state);
      expect(r.ok, x.id).toBe(true);
      expect(r.warnings.length > 0, x.id).toBe(x.id === 'near-field');
    }
  });
  it('400 random states over every field and option: never throws, finite, readable, stable', () => {
    const rnd = rng(11);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Scope = def.defaults();
      randomize(def.fields, st, rnd);
      st.solveFor = def.solve!.options[i % 3].key;
      let r!: CalcReport;
      expect(() => (r = runCompute(def, st))).not.toThrow();
      if (!r.ok) {
        expect((r.status as any)?.text === 'OUT OF RANGE' || /^The target level/.test(r.error!), `${i} ${r.error}`).toBe(true);
        expect(r.errorDetail?.length, `${i} ${r.error}`).toBeGreaterThan(0);
        expect(BAD.test(r.error!)).toBe(false);
        continue;
      }
      ok++;
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${i} ${x.key}`).toBe(true);
        expect(BAD.test(x.display + (x.note ?? '')), `${i} ${x.key} ${x.display}`).toBe(false);
      }
      for (const t of [r.summary ?? '', ...r.warnings, ...r.notes]) expect(BAD.test(t), t).toBe(false);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.x.every(Number.isFinite) && s.y.every(Number.isFinite), `${i} ${g.id}`).toBe(true);
      const again = runCompute(def, structuredClone(st));
      expect(again.ok).toBe(true);
      for (const x of r.results) {
        const y = again.results.find((z) => z.key === x.key);
        if (typeof x.value === 'number' && typeof y?.value === 'number') expect(Math.abs(y.value - x.value), `${i} ${x.key}`).toBeLessThanOrEqual(1e-9 * Math.max(Math.abs(x.value), 1e-12));
      }
    }
    // the SPL box spans every reachable level (−200 … 400 dB), so random targets often need an impossible power or distance
    expect(ok).toBeGreaterThan(140);
  });
  it('compute is fast (< 5 ms average)', () => {
    const t = performance.now();
    for (let i = 0; i < 200; i++) run({ d: 1 + i });
    expect((performance.now() - t) / 200).toBeLessThan(5);
  });
});

describe('speaker: review regressions (0.1.1)', () => {
  it('peaks above 194 dB SPL (one atmosphere) warn that the linear model fails', () => {
    const r = run({ n: 1000, sum: 'coherent', p: 1e6, d: 0.01 });
    expect(r.warnings.some((w) => w.startsWith('The peak level (') && w.includes('above about 194 dB SPL'))).toBe(true);
    expect(run({}).warnings.some((w) => w.includes('194 dB'))).toBe(false);
  });
});
