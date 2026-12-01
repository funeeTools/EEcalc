import { describe, expect, it } from 'vitest';
import { def, type ClipState } from '@/calculators/amplifier-clipping/def';
import { clipPoint, clippedSine } from '@/calculators/amplifier-clipping/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<ClipState>) => def.compute({ ...def.defaults(), ...p });
const res = (r: CalcReport, k: string) => {
  const x = r.results.find((y) => y.key === k);
  return (x ? x.value : (r.details as any)?.[k]) as number;
};
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const SINE = 20 * Math.log10(Math.SQRT2);

describe('clipping: TI LM3886 data sheet (SNAS091C) rail rule used backwards', () => {
  it('“Design a 40 W/4 Ω amplifier”: V_pk 17.9 V + 4 V dropout → a ±21.9 V rail clips at 17.9 V, 40 W', () => {
    const vpk = Math.sqrt(2 * 40 * 4);
    const r = run({ solveFor: 'headroom', rail: vpk + 4, vdrop: 4, rl: 4, cf: SINE, gainDb: 20 * Math.log10(vpk / Math.SQRT2), vin: 1 });
    expect(res(r, 'vclip')).toBeCloseTo(17.8885, 4);
    expect(res(r, 'pSine')).toBeCloseTo(40, 9);
    expect(res(r, 'headroom')).toBeCloseTo(0, 9);
  });
});

describe('clipping: hard-clipped sine vs a numerical Fourier analysis (scratch clip_ref.py, 16384 samples, odd harmonics to 199)', () => {
  // DFT values: c/a = 0.5 → THD 0.2329381, 0.9 → 0.0421993, 0.99 → 0.0028617; agree to 2e-5 relative
  it('THD at c/a = 0.5, 0.9, 0.99 and the clipped fraction 1 − 2·asin(c/a)/π', () => {
    expect(clippedSine(1, 0.5).thd).toBeCloseTo(0.2329381, 6);
    expect(clippedSine(1, 0.9).thd).toBeCloseTo(0.0421993, 6);
    expect(clippedSine(1, 0.99).thd).toBeCloseTo(0.0028617, 6);
    expect(clippedSine(1, 0.5).frac).toBeCloseTo(2 / 3, 12);
  });
  it('limits: no clipping → pure sine; c → 0 → no output', () => {
    const u = clippedSine(1, 1);
    expect([u.vrms, u.b1, u.thd, u.frac]).toEqual([1 / Math.SQRT2, 1, 0, 0]);
    expect(clippedSine(1, 1 - 1e-12).thd).toBeLessThan(1e-8);
    expect(clippedSine(1, 1e-9).thd).toBeCloseTo(Math.sqrt(Math.PI ** 2 / 8 - 1), 4); // square wave: 48.3 %
  });
  it('overdriven example: +4 dBu sine at 27 dB into a 31 V clip → THD 9.0946 %, 41.2 % of the time clipped', () => {
    const r = run(ex('overdriven'));
    expect(res(r, 'thd')).toBeCloseTo(0.0909463, 6);
    expect(res(r, 'frac')).toBeCloseTo(0.41223, 4);
  });
});

describe('clipping: independent Python re-implementation (scratch clip_ref.py, 235 random points agree to 1e-15)', () => {
  it('defaults: clip 31 V, headroom 2.868434 dB, 60.0625 W sine, 7.579375 W programme, sensitivity 0.979144 V', () => {
    const r = run({});
    expect(res(r, 'vclip')).toBeCloseTo(31, 12);
    expect(res(r, 'headroom')).toBeCloseTo(2.868433703, 8);
    expect(res(r, 'pSine')).toBeCloseTo(60.0625, 9);
    expect(res(r, 'pProg')).toBeCloseTo(7.579375101, 8);
    expect(res(r, 'vinClipSine')).toBeCloseTo(0.97914429087, 9);
  });
  it('rail for 6 dB headroom, −10 dBu pink noise, 26 dB, 4 Ω: ±42.821796 V', () => expect(res(run(ex('rail-6db')), 'rail')).toBeCloseTo(42.821796183, 8));
  it('car BTL 14.4 V, 1.5 V dropout: clip 11.4 V, 16.245 W; gain for 3 dB headroom 12.158697 dB', () => {
    const r = run(ex('car-btl'));
    expect(res(r, 'vclip')).toBeCloseTo(11.4, 12);
    expect(res(r, 'pSine')).toBeCloseTo(16.245, 9);
    expect(res(r, 'gainDb')).toBeCloseTo(12.15869694, 7);
  });
});

describe('clipping: solve round trips', () => {
  const pts: Partial<ClipState>[] = [{}, ex('car-btl'), ex('current-limit'), { supply: 'single', topology: 'se', rail: 24, vdrop: 1, rl: 4, gainDb: 20, vin: 0.3, cf: 15 }, { supply: 'split', topology: 'btl', rail: 20, vdrop: 2.5, rl: 8, gainDb: 32, vin: 0.1, cf: 10 }];
  pts.forEach((p, i) => {
    it(`point ${i}: headroom → rail / input / gain → same headroom`, () => {
      const a = run({ ...p, solveFor: 'headroom' });
      expect(a.ok).toBe(true);
      const H = res(a, 'headroom');
      const st = { ...def.defaults(), ...p };
      // a current-limited clip point does not depend on the rail, so the rail solve only round-trips when the rail sets it
      if ((a.details as any).limitedBy === 'rail') expect(Math.abs(res(run({ ...p, solveFor: 'rail', headroom: H }), 'rail') / st.rail - 1)).toBeLessThan(1e-9);
      expect(Math.abs(res(run({ ...p, solveFor: 'vin', headroom: H }), 'vin') / st.vin - 1)).toBeLessThan(1e-9);
      expect(Math.abs(res(run({ ...p, solveFor: 'gainDb', headroom: H }), 'gainDb') - st.gainDb)).toBeLessThan(1e-9);
    });
  });
});

describe('clipping: physics sanity', () => {
  it('bridge on the same single supply: 4× the power (+6.02 dB) with no dropout', () => {
    const se = clipPoint(24, 0, 8, 'se', 'single', null).vpk;
    const btl = clipPoint(24, 0, 8, 'btl', 'single', null).vpk;
    expect(20 * Math.log10(btl / se)).toBeCloseTo(6.0206, 4);
    expect(res(run({ supply: 'single', vdrop: 0, topology: 'btl' }), 'ratio')).toBeCloseTo(6.0206, 4);
  });
  it('the current limit sets the clip level when I_lim·R_L is below the rail swing', () => {
    const c = clipPoint(50, 4, 2, 'se', 'split', 10);
    expect(c.vpk).toBe(20);
    expect(c.limitedBy).toBe('current');
  });
  it('headroom falls 1 dB per dB of input or gain', () => {
    const h = res(run({}), 'headroom');
    expect(res(run({ gainDb: 28 }), 'headroom')).toBeCloseTo(h - 1, 12);
    expect(res(run({ vin: 0.25 * 10 ** (1 / 20) }), 'headroom')).toBeCloseTo(h - 1, 12);
  });
  it('programme power at clip = sine power × 2/CF²', () => {
    const r = run({ cf: 15 });
    expect(res(r, 'pProg')).toBeCloseTo((res(r, 'pSine') * 2) / 10 ** 1.5, 9);
  });
});

describe('clipping: errors (exact wording)', () => {
  const e = (p: Partial<ClipState>) => run(p).error;
  it('no answer', () => {
    expect(e({ solveFor: 'rail', ilim: 2, headroom: 10 })).toBe('The current limit (2 A) caps the output at 16 V peak into 8 Ω, below the 70.5 V this signal and headroom need.');
    expect(e({ solveFor: 'rail', vin: 50, headroom: 20 })).toBe('The rail would have to be 44.6 kV, more than the 1 kV this calculator accepts.');
    expect(e({ vdrop: 40 })).toBe('The dropout (40 V) uses up the whole rail (35 V): the output cannot swing at all.');
    expect(e({ supply: 'single', vdrop: 20 })).toBe('The dropout (20 V) uses up the whole half supply (17.5 V): the output cannot swing at all.');
  });
  it('input errors', () => {
    expect(e({ rl: 0 })).toBe('Load must be more than 0.');
    expect(e({ vdrop: -1 })).toBe('Dropout cannot be negative.');
    expect(e({ cf: -1 })).toBe('Crest factor cannot be negative.');
    expect(e({ ilim: 0 })).toBe('Current limit must be more than 0.');
    expect(e({ rail: 0 })).toBe('Supply rail must be more than 0.');
    expect(e({ vin: 0 })).toBe('Input level must be more than 0.');
    expect(e({ rl: NaN })).toBe('Load is not a number.');
    expect(e({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    for (const p of [{ solveFor: 'rail' as const, ilim: 2, headroom: 10 }, { vdrop: 40 }]) expect(run(p).errorDetail!.length).toBeGreaterThanOrEqual(3);
  });
});

describe('clipping: warnings and notes', () => {
  it('clipping and current limit', () => {
    expect(run(ex('overdriven')).warnings).toEqual(['The signal peaks clip by 2.0 dB: lower the input or the gain by at least that, or raise the rail to ±42.87 V.']);
    expect(run(ex('current-limit')).warnings.some((w) => w.startsWith('The current limit (10 A) clips the output at 20 V peak'))).toBe(true);
  });
  it('low loads, single-supply coupling capacitor, low headroom', () => {
    expect(run({ topology: 'btl', rl: 3 }).warnings.some((w) => w.includes('each half sees R_L/2'))).toBe(true);
    expect(run({ rl: 1 }).warnings.some((w) => w.includes('below what most amplifiers are rated for'))).toBe(true);
    expect(run({ supply: 'single', vdrop: 1 }).notes.some((n) => n.includes('coupling capacitor'))).toBe(true);
    expect(run({ vin: 0.33 }).notes.some((n) => n.startsWith('Only'))).toBe(true);
  });
  it('switching split ↔ single keeps the total supply, so the clip level and headroom stay (harness regression: 4.39 V split → single)', () => {
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'supply');
    const s: any = { ...def.defaults(), rail: 4.39, vdrop: 4 };
    const h0 = res(run(s), 'headroom');
    s.supply = 'single';
    f.apply('single', s, s);
    expect(s.rail).toBeCloseTo(8.78, 12);
    expect(res(run(s), 'headroom')).toBeCloseTo(h0, 12);
    s.supply = 'split';
    f.apply('split', s, s);
    expect(s.rail).toBeCloseTo(4.39, 12);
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
      if (f.optional && rnd() < 0.4) {
        scope[f.key] = null;
        continue;
      }
      const lo = f.min ?? -1e3;
      const hi = f.max ?? 1e3;
      scope[f.key] = lo > 0 && hi / lo > 100 ? lo * (hi / lo) ** rnd() : lo + (hi - lo) * rnd();
    } else if (f.kind === 'select') {
      const o = f.options[Math.floor(rnd() * f.options.length)];
      scope[f.key] = typeof o === 'string' ? o : o.value;
    }
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('clipping: examples and fuzz', () => {
  it('first example equals the defaults; examples compute; only the two warning examples warn', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const x of def.examples!) {
      const r = run(x.state);
      expect(r.ok, x.id).toBe(true);
      expect(r.warnings.length > 0, x.id).toBe(x.id === 'overdriven' || x.id === 'current-limit');
    }
  });
  it('400 random states over every field and option: never throws, finite, readable, stable', () => {
    const rnd = rng(5);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Scope = def.defaults();
      randomize(def.fields, st, rnd);
      st.solveFor = def.solve!.options[i % 4].key;
      let r!: CalcReport;
      expect(() => (r = runCompute(def, st))).not.toThrow();
      if (!r.ok) {
        expect((r.status as any)?.text === 'OUT OF RANGE' || /^The (current limit|rail would|dropout)/.test(r.error!), `${i} ${r.error}`).toBe(true);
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
    // wide boxes (50 V dropout on a 0.1 V rail, ±100 dB headroom targets) make many random states impossible
    expect(ok).toBeGreaterThan(100);
  });
  it('compute is fast (< 5 ms average)', () => {
    const t = performance.now();
    for (let i = 0; i < 200; i++) run({ vin: 0.1 + i / 100 });
    expect((performance.now() - t) / 200).toBeLessThan(5);
  });
});

describe('clipping: review regressions (0.1.1)', () => {
  it('a rail solve for a tiny signal says the rail would be below 0.1 V (0 V dropout, 90 µV input)', () => {
    expect(run({ solveFor: 'rail', vdrop: 0, vin: 9e-5 }).error).toBe('The rail would have to be only 11.2 mV, less than the 100 mV this calculator accepts.');
  });
});
