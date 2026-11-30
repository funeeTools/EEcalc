import { describe, expect, it } from 'vitest';
import { PARTS, def, type AccState } from '@/calculators/accelerometer-sensitivity/def';
import { G0, enbwFactor, resp, tiltRes, usableFreq } from '@/calculators/accelerometer-sensitivity/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<AccState>) => def.compute({ ...def.defaults(), ...p });
const val = (r: CalcReport, k: string) => {
  const x = r.results.find((y) => y.key === k);
  return (x ? x.value : (r.details as Record<string, unknown>)?.[k]) as number;
};
const det = (r: CalcReport, k: string) => (r.details as Record<string, number>)[k];
const rel = (a: number, b: number) => Math.abs(a / b - 1);
const ex = (id: string) => ({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state }) as AccState;

// ── fuzz helpers ──────────────────────────────────────────────────────────────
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
      if (f.integer) v = Math.round(v);
      scope[f.key] = v;
    } else if (f.kind === 'select') {
      const o = f.options[Math.floor(rnd() * f.options.length)];
      scope[f.key] = typeof o === 'string' ? o : o.value;
      f.apply?.(scope[f.key], scope, scope);
    } else if (f.kind === 'toggle') scope[f.key] = rnd() < 0.5;
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;
function checkReport(r: CalcReport, tag: string): void {
  if (!r.ok) {
    expect(typeof r.error, tag).toBe('string');
    expect(r.errorDetail?.length, `${tag} detail`).toBeGreaterThan(0);
    expect(BAD.test(r.error!), `${tag} error text: ${r.error}`).toBe(false);
    return;
  }
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${tag} ${x.key}=${x.value}`).toBe(true);
    expect(BAD.test(x.display), `${tag} ${x.key} display "${x.display}"`).toBe(false);
    if (x.note) expect(BAD.test(x.note), `${tag} ${x.key} note "${x.note}"`).toBe(false);
  }
  for (const s of [r.summary ?? '', ...r.warnings, ...r.notes]) expect(BAD.test(s), `${tag} text "${s}"`).toBe(false);
  for (const g of r.graphs)
    for (const s of g.series ?? []) {
      expect(s.x.length, `${tag} ${g.id}`).toBe(s.y.length);
      expect(s.x.every(Number.isFinite) && s.y.every(Number.isFinite), `${tag} ${g.id}/${s.label}`).toBe(true);
    }
}

describe('Accelerometer: published values', () => {
  it('ADXL335 data sheet: rms noise = 150 µg/√Hz × √(BW × 1.6); the page uses π/2 (within 1 %)', () => {
    const r = def.compute(ex('adxl335-noise'));
    expect(rel(det(r, 'sigN') / G0, 150e-6 * Math.sqrt(100 * 1.6))).toBeLessThan(0.01);
    expect(rel(det(r, 'sigN') / G0, 150e-6 * Math.sqrt(100 * Math.PI / 2))).toBeLessThan(1e-12);
  });
  it('ADXL335: 0 g at 1.5 V and 300 mV/g at 3 V; ratiometric 330 mV/g at 3.3 V', () => {
    expect(val(run({ acc: 0 }), 'vout')).toBeCloseTo(1.5, 12);
    expect(val(run({ vs: 3.3, vref: 3.3 }), 'vout')).toBeCloseTo(1.65 + 0.33, 12);
  });
  it('ADXL355 data sheet: 256 000 LSB/g = 3.9 µg/LSB; LIS3DH: 1 mg/digit at ±2 g high resolution', () => {
    expect((val(run({ ...PARTS.adxl355.set, sensor: 'digital', part: 'adxl355' }), 'step') / G0) * 1e6).toBeCloseTo(3.906, 3);
    expect(val(run({ ...PARTS.lis3dh.set, sensor: 'digital', part: 'lis3dh', acc: G0 }), 'code')).toBe(1000);
  });
  it('AN-1057: one axis at 30° sees 0.5 g; a reading of 0.5 g gives 30°', () => {
    expect(rel(det(def.compute(ex('tilt')), 'a'), 0.5 * G0)).toBeLessThan(1e-12);
    expect(val(def.compute(ex('adxl355')), 'theta')).toBeCloseTo(30, 9);
  });
  it('Butterworth ENBW: 1 pole π/2, 2 poles 1.1107', () => {
    expect(enbwFactor('rc1')).toBeCloseTo(Math.PI / 2, 12);
    expect(enbwFactor('bw2')).toBeCloseTo(1.1107, 4);
  });
  it('SDOF rule of thumb: ζ → 0 gives +5 % at f_n/4.6 and +10 % at f_n/3.3', () => {
    expect(usableFreq(1, 1e-4, 0.05)).toBeCloseTo(Math.sqrt(1 - 1 / 1.05), 4);
    expect(usableFreq(1, 1e-4, 0.1)).toBeCloseTo(Math.sqrt(1 - 1 / 1.1), 4);
    expect(resp(1, 0.05)).toBeCloseTo(10, 9);
  });
});

describe('Accelerometer: independent Python reference', () => {
  it('defaults: 1.50461 mg rms (150 µg/√Hz, single pole 50 Hz, 12-bit on 3 V)', () => expect(rel(det(run({}), 'sig') / G0, 0.0015046099962357402)).toBeLessThan(1e-10));
  it('352C33 IEPE example: 0.451470 mg rms', () => expect(rel(det(def.compute(ex('iepe')), 'sig') / G0, 0.00045147041583942646)).toBeLessThan(1e-10));
  it('357B11 charge example: bandwidth for 0.4 mg rms = 8334.60 Hz', () => expect(rel(val(def.compute(ex('charge')), 'bw'), 8334.601033977217)).toBeLessThan(1e-10));
});

describe('Accelerometer: solve round trips', () => {
  const sensors = ['analog', 'digital', 'iepe', 'charge'] as const;
  for (const sensor of sensors)
    for (const input of ['accel', 'tilt'] as const) {
      if (input === 'tilt' && (sensor === 'iepe' || sensor === 'charge')) continue;
      it(`${sensor}, ${input}: out → acc → out and res → bw → res`, () => {
        const base: Partial<AccState> = { sensor, input, part: 'custom', acc: 0.7 * G0, theta: 23, range: 5 * G0, vswing: 10, gain: 1 };
        const f = run(base);
        expect(f.ok, f.error).toBe(true);
        const out = sensor === 'digital' ? { code: val(f, 'code') } : { vout: val(f, 'vout') };
        const b = run({ ...base, ...out, solveFor: 'acc', acc: 0, theta: 0 });
        expect(b.ok, b.error).toBe(true);
        if (input === 'tilt') expect(Math.abs(val(b, 'theta') - 23)).toBeLessThan(sensor === 'digital' ? 1e-3 : 1e-6);
        else expect(rel(val(b, 'acc'), 0.7 * G0)).toBeLessThan(sensor === 'digital' ? 1e-5 : 1e-9);
        const sig = det(f, 'sig');
        const w = run({ ...base, solveFor: 'bw', res: sig, bw: 1 });
        expect(w.ok, w.error).toBe(true);
        expect(rel(val(w, 'bw'), 50)).toBeLessThan(1e-6);
      });
    }
});

describe('Accelerometer: physics sanity', () => {
  it('resolution grows with √BW; more ADC bits lower the quantisation', () => {
    expect(det(run({ bw: 400, bits: 24 }), 'sigN') / det(run({ bw: 100, bits: 24 }), 'sigN')).toBeCloseTo(2, 9);
    expect(det(run({ bits: 13 }), 'sigQ')).toBeCloseTo(det(run({ bits: 12 }), 'sigQ') / 2, 12);
  });
  it('tilt resolution is finest at 0° and coarsest at 90°', () => {
    const s = 1e-3 * G0;
    expect(tiltRes(Math.PI / 2, s)).toBeGreaterThan(10 * tiltRes(0, s));
    expect(tiltRes(0, s)).toBeCloseTo(Math.asin(1e-3), 12);
    expect(tiltRes(Math.PI / 2, s)).toBeCloseTo(Math.acos(1 - 1e-3), 12);
    // monotonic from 0° to 90°
    const v = Array.from({ length: 91 }, (_, i) => tiltRes((i * Math.PI) / 180, s));
    expect(v.every((x, i) => i === 0 || x >= v[i - 1])).toBe(true);
  });
  it('charge amp: gain independent of the cable; noise rises with it', () => {
    const a = def.compute({ ...ex('charge'), solveFor: 'out' });
    const b = def.compute({ ...ex('charge'), solveFor: 'out', cc: 3e-9 });
    expect(val(a, 'vout')).toBeCloseTo(val(b, 'vout'), 15);
    expect(det(b, 'nd')).toBeGreaterThan(2 * det(a, 'nd'));
  });
});

describe('Accelerometer: errors (exact messages)', () => {
  it('target finer than quantisation', () => expect(run({ solveFor: 'bw', res: 1e-4 * G0 }).error).toBe('The target resolution (100 µg rms) is finer than the quantisation noise alone (0.705 mg rms).'));
  it('no sensor noise for a bandwidth solve', () => expect(run({ solveFor: 'bw', nd: 0, res: 0.01 * G0 }).error).toBe('With no sensor noise the bandwidth does not affect the resolution.'));
  it('reading beyond the output swing', () => expect(run({ solveFor: 'acc', vout: 2.95 }).error).toBe('The reading (2.95 V) is at or beyond the end of the output swing, so the acceleration cannot be read from it.'));
  it('reading beyond the output word', () => expect(run({ ...PARTS.lis3dh.set, sensor: 'digital', solveFor: 'acc', code: 5000 }).error).toBe('The reading (5000 LSB) is at or beyond the end of the output word, so the acceleration cannot be read from it.'));
  it('tilt reading above 1 g', () => expect(run({ input: 'tilt', solveFor: 'acc', vout: 2.2 }).error).toBe('The reading means 2.33 g along the axis, more than gravity (1 g), so it is not a tilt.'));
  it('empty swing; zero-g outside the swing', () => {
    expect(run({ vlo: 2, vhi: 1 }).error).toBe('The output swing is empty: its low end (2 V) is not below its high end (1 V).');
    expect(run({ v0: 2.9 }).error).toBe('The zero-g output (2.9 V) is outside the output swing (100 mV to 2.8 V).');
  });
});

describe('Accelerometer: warnings', () => {
  it('none for the defaults', () => expect(run({}).warnings).toEqual([]));
  it('beyond the rated range; clipping', () => {
    expect(run({ acc: 3.65 * G0, range: 3 * G0 }).warnings.some((w) => w.includes('rated range'))).toBe(true);
    expect(run({ acc: 6 * G0 }).warnings.some((w) => w.includes('clips'))).toBe(true);
  });
  it('ADC clipping; bandwidth past the flat band; piezo tilt', () => {
    expect(run({ gain: 12, acc: 0.5 * G0 }).warnings.some((w) => w.includes('code is pinned'))).toBe(true);
    expect(run({ bw: 3000 }).warnings.some((w) => w.includes('flat part of the response'))).toBe(true);
    expect(def.compute({ ...ex('iepe'), input: 'tilt' }).warnings).toEqual([]);
  });
});

describe('Accelerometer: mode-switch fixes', () => {
  const find = (key: string, fs: FieldSpec[] = def.fields): any => {
    for (const f of fs) {
      if ((f.kind === 'section' || f.kind === 'group') && find(key, f.fields)) return find(key, f.fields);
      if ((f as any).key === key) return f;
    }
    return null;
  };
  it('unsolving a clipped output moves the reading inside the swing (no error after the switch)', () => {
    const st = { ...def.defaults(), acc: 6 * G0 } as AccState;
    const r1 = runCompute(def, st as any);
    expect(r1.ok).toBe(true);
    expect(st.vout).toBeCloseTo(2.8, 12);
    find('vout').onUnsolve(st, st);
    expect(st.solveFor).toBe('acc');
    expect(st.vout).toBeCloseTo(2.735, 9);
    expect(runCompute(def, st as any).ok).toBe(true);
  });
  it('a bandwidth solve dominated by quantisation warns', () => expect(run({ solveFor: 'bw', bits: 10, res: 0.0029 * G0 }).warnings.some((w) => w.includes('quantisation noise'))).toBe(true));
});

describe('Accelerometer: review fixes (0.1.1)', () => {
  it('BUG: tilt resolution is the exact arcsin step (σ/g 1e-3 at 88° → 1.25°, σ/g 0.01 at 85° → 4.53°)', () => {
    const deg = (t: number, x: number) => (tiltRes((t * Math.PI) / 180, x * G0) * 180) / Math.PI;
    expect(deg(88, 1e-3)).toBeCloseTo(88 - (Math.asin(Math.sin((88 * Math.PI) / 180) - 1e-3) * 180) / Math.PI, 12);
    expect(deg(88, 1e-3)).toBeCloseTo(1.25, 2);
    expect(deg(85, 0.01)).toBeCloseTo(4.53, 2);
    expect(deg(0, 1e-3)).toBeCloseTo((Math.asin(1e-3) * 180) / Math.PI, 12);
    expect(deg(90, 1e-3)).toBeCloseTo((Math.acos(1 - 1e-3) * 180) / Math.PI, 12);
    expect(deg(-60, 1e-3)).toBeCloseTo(deg(60, 1e-3), 12);
  });
  it('UX: tilt does not apply to piezo sensors — a stale tilt input is ignored for IEPE and charge', () => {
    const r = def.compute({ ...ex('iepe'), input: 'tilt', theta: 89 });
    expect(r.ok).toBe(true);
    expect(rel(val(r, 'vout'), 0.2)).toBeLessThan(1e-12); // the 2 g acceleration, not g·sin 89°
    const f = def.fields.flatMap((x: any) => x.fields ?? []).find((x: any) => x.key === 'input');
    expect(f.visible({}, { sensor: 'iepe' })).toBe(false);
    expect(f.visible({}, { sensor: 'analog' })).toBe(true);
  });
});

describe('Accelerometer: examples and fuzz', () => {
  it('first example equals the defaults; every example computes without unexpected warnings', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = def.compute({ ...def.defaults(), ...e.state } as AccState);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      expect(r.warnings, e.id).toEqual([]);
    }
  });
  it('400 random states through runCompute: never throws, finite, stable', () => {
    const rnd = rng(23);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Scope = def.defaults();
      randomize(def.fields, st, rnd);
      st.solveFor = def.solve!.options[i % 3].key;
      let r!: CalcReport;
      expect(() => (r = runCompute(def, st)), `case ${i}`).not.toThrow();
      checkReport(r, `case ${i} (${st.solveFor})`);
      if (!r.ok) continue;
      ok++;
      const r2 = runCompute(def, structuredClone(st));
      expect(r2.ok, `case ${i} recompute: ${r2.error}`).toBe(true);
      for (const x of r.results) {
        const y = r2.results.find((z) => z.key === x.key);
        if (typeof x.value === 'number' && typeof y?.value === 'number') expect(Math.abs(y.value - x.value), `case ${i} ${x.key}`).toBeLessThanOrEqual(1e-6 * Math.max(Math.abs(x.value), 1e-9) + 1e-12);
      }
    }
    expect(ok).toBeGreaterThan(100);
  });
});
