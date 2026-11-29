import { describe, expect, it } from 'vitest';
import { def, type RtState } from '@/calculators/rise-time-bandwidth/def';
import { K_GAUSS, K_SINGLE, stepGauss, stepSingle } from '@/calculators/rise-time-bandwidth/model';
import { runCompute } from '@/core/calc/page';

const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const st = (p: Partial<RtState>): RtState => ({ ...def.defaults(), ...p });
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('rise time ↔ bandwidth: published values', () => {
  it('single pole: t_r·BW = ln 9/2π = 0.3497 (Johnson & Graham App. B): 100 MHz → 3.497 ns', () => {
    expect(K_SINGLE).toBeCloseTo(0.34970, 5);
    const r = def.compute(st({ solveFor: 'tr', edge: 'single', bw: 100e6 }));
    expect(val(r, 'tr')).toBeCloseTo(3.497e-9, 12);
  });
  it('Johnson & Graham §1.1: knee frequency 0.5/t_r — 1 ns edge → 500 MHz', () => {
    expect(val(def.compute(st({ tr: 1e-9 })), 'fKnee')).toBeCloseTo(500e6, 0);
  });
  it('root-sum-square rule (Tektronix): a scope 3× faster reads 5.4 % slow, 5× faster 2.0 %', () => {
    const k = K_GAUSS;
    const r3 = def.compute(st({ edge: 'gauss', scope: 'gauss', tr: 1e-9, bwScope: (3 * k) / 1e-9, bwProbe: null }));
    expect(val(r3, 'err')).toBeCloseTo(5.409, 2);
    const r5 = def.compute(st({ edge: 'gauss', scope: 'gauss', tr: 1e-9, bwScope: (5 * k) / 1e-9, bwProbe: null }));
    expect(val(r5, 'err')).toBeCloseTo(1.980, 2);
  });
});

describe('rise time: independent Python re-implementation (10/90 crossings solved numerically)', () => {
  it('K factors: single pole 0.3496991525660598, Gaussian 0.3396244462538267', () => {
    expect(K_SINGLE).toBeCloseTo(0.3496991525660598, 13);
    expect(K_GAUSS).toBeCloseTo(0.3396244462538267, 12);
  });
  it('step responses cross 10 % and 90 % K/BW apart', () => {
    const bw = 1e9;
    const t10 = -Math.log(0.9) / (2 * Math.PI * bw);
    const t90 = Math.log(10) / (2 * Math.PI * bw);
    expect(stepSingle(t10, bw)).toBeCloseTo(0.1, 12);
    expect(stepSingle(t90, bw)).toBeCloseTo(0.9, 12);
    expect(stepGauss(K_GAUSS / bw / 2, bw)).toBeCloseTo(0.9, 10);
  });
  it('de-embedding and scope bandwidth agree with Python', () => {
    // defaults with t_meas = 1.2 ns: t_r = √(1.2² − (0.3396)² − (0.2331)²) ns
    const r = def.compute(st({ solveFor: 'tSig', tMeas: 1.2e-9 }));
    const exp = Math.sqrt(1.2e-9 ** 2 - (K_GAUSS / 1e9) ** 2 - (K_SINGLE / 1.5e9) ** 2);
    expect(val(r, 'tr')).toBeCloseTo(exp, 20);
    expect(val(r, 'tr') / 1.1270778e-9).toBeCloseTo(1, 6);
    const b = def.compute(st({ solveFor: 'bwScope', err: 3, bwProbe: null }));
    expect(val(b, 'bwScope')).toBeCloseTo(K_GAUSS / Math.sqrt(1.03 ** 2 - 1) / 1e-9, 0);
    expect(val(b, 'bwScope') / 1.3762277068e9).toBeCloseTo(1, 9);
  });
});

describe('rise time: solve round trips', () => {
  const base = st({ tOther: 20e-12 });
  const a = runCompute(def, { ...base });
  const tMeas = val(a, 'tMeas');
  const err = val(a, 'err');
  it('bandwidth → rise time → bandwidth', () => {
    const r = def.compute({ ...base, solveFor: 'tr', bw: val(a, 'bw') });
    expect(val(r, 'tr') / base.tr).toBeCloseTo(1, 12);
  });
  it('measured rise time → true rise time', () => {
    expect(val(def.compute({ ...base, solveFor: 'tSig', tMeas }), 'tr') / base.tr).toBeCloseTo(1, 9);
  });
  it('allowed error → scope bandwidth', () => {
    expect(val(def.compute({ ...base, solveFor: 'bwScope', err }), 'bwScope') / base.bwScope).toBeCloseTo(1, 9);
  });
});

describe('rise time: errors (§5b)', () => {
  const err = (p: Partial<RtState>, msg: string) => {
    const r = runCompute(def, st(p) as any);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail?.length).toBeGreaterThan(1);
  };
  it('measurement faster than the measuring system', () => {
    err({ solveFor: 'tSig', tMeas: 300e-12 }, 'The measured rise time (300 ps) is not measurably longer than the measuring system’s own rise time (411.9 ps).');
  });
  it('probe alone exceeds the allowed error', () => {
    err({ solveFor: 'bwScope', err: 1 }, 'The probe alone already adds 2.68 % to the rise time, more than the allowed error (1 %).');
  });
  it('input errors', () => {
    err({ tr: 0 }, 'Rise time must be more than 0.');
    err({ bwScope: 0 }, 'Scope bandwidth must be more than 0.');
    err({ solveFor: 'bwScope', err: 0 }, 'Measurement error must be more than 0.');
    err({ bwProbe: 0 }, 'Probe bandwidth must be more than 0.');
    err({ tr: NaN }, 'Rise time is not a number.');
  });
});

describe('rise time: physics, warnings, examples', () => {
  it('error falls as the scope gets faster', () => {
    let prev = Infinity;
    for (const b of [0.5e9, 1e9, 2e9, 5e9, 20e9]) {
      const e = val(def.compute(st({ bwScope: b })), 'err');
      expect(e).toBeLessThan(prev);
      prev = e;
    }
  });
  it('a slow measuring system warns and suggests a faster scope', () => {
    const r = def.compute(st({ bwScope: 300e6, bwProbe: null }));
    expect(r.warnings.some((w) => w.startsWith('The measurement is') && w.includes('for a 3 % error'))).toBe(true);
  });
  it('flat scope near the edge rate warns about ringing', () => {
    expect(def.compute(st({ scope: 'flat45', bwScope: 600e6 })).warnings.some((w) => w.includes('rings and overshoots'))).toBe(true);
  });
  it('de-embedding a value close to the system rise time warns', () => {
    expect(def.compute(st({ solveFor: 'tSig', tMeas: 450e-12 })).warnings.some((w) => w.includes('small difference of squares'))).toBe(true);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) } as any);
      expect(r.ok, ex.id + ' ' + r.error).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${ex.id} ${g.id}`).toBe(true);
    }
  });
});

describe('rise time: fuzz', () => {
  it('400 random states: no plain errors, finite values, no NaN text, errors explained', () => {
    const r = rng(1);
    const lu = (a: number, b: number) => a * (b / a) ** r();
    const opts = ['bw', 'tr', 'tSig', 'bwScope'] as const;
    const resp = ['single', 'gauss', 'flat40', 'flat45', 'custom'] as const;
    for (let i = 0; i < 400; i++) {
      const s = st({
        solveFor: opts[i % 4],
        edge: resp[Math.floor(r() * 5)] === 'flat40' ? 'gauss' : resp[Math.floor(r() * 5)],
        scope: resp[Math.floor(r() * 5)],
        kEdge: 0.2 + 0.4 * r(),
        kScope: 0.2 + 0.4 * r(),
        tr: lu(1e-16, 10),
        bw: lu(1e-3, 1e16),
        bwScope: lu(1e-3, 1e16),
        bwProbe: r() < 0.5 ? null : lu(1e-3, 1e16),
        tOther: r() < 0.5 ? null : lu(1e-16, 10),
        tMeas: lu(1e-16, 1e3),
        err: lu(1e-4, 1e4),
      });
      const rep = runCompute(def, s as any);
      if (!rep.ok) {
        expect(rep.errorDetail?.length, JSON.stringify(s)).toBeGreaterThan(0);
        expect(rep.error).not.toMatch(/could not be calculated/);
        continue;
      }
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('rise time: review regressions (2026-11-29)', () => {
  it('a 1 µs edge on a 1 GHz scope has a tiny error (8.5e-6 %), shown instead of OUT OF RANGE', () => {
    const r = runCompute(def, st({ tr: 1e-6, trUnit: 'µs' }) as any);
    expect(r.ok, r.error).toBe(true);
    expect(val(r, 'err')).toBeCloseTo(8.5e-6, 7);
  });
  it('custom-constant errors name the input without symbols', () => {
    expect(runCompute(def, st({ edge: 'custom', kEdge: 0 }) as any).error).toBe('Rise-time constant must be more than 0.');
    expect(runCompute(def, st({ scope: 'custom', kScope: 0 }) as any).error).toBe('Scope constant must be more than 0.');
  });
});
