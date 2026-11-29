import { describe, expect, it } from 'vitest';
import { def, type DfState } from '@/calculators/digital-filter-order/def';
import { ellipDesign, ellipR, exactOrder, firResponseDb, iirKs, iirResponseDb, kaiserA, kaiserBeta, kaiserTaps, type Spec } from '@/calculators/digital-filter-order/model';
import { runCompute } from '@/core/calc/page';

const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const st = (p: Partial<DfState>): DfState => ({ ...def.defaults(), ...p });
const ex = (id: string) => ({ ...def.defaults(), ...structuredClone(def.examples!.find((e) => e.id === id)!.state) }) as DfState;
const spec = (fp: number, fst: number, rp: number, ast: number, fs = 1, band: Spec['band'] = 'lowpass'): Spec => ({ band, fs, fp, fst, rp, ast });
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('digital filter order: Oppenheim & Schafer worked examples', () => {
  it('Kaiser window (O&S §7.5.3 example): ωp 0.4π, ωs 0.6π, δ 0.01/0.001 → β = 5.653, M = 37', () => {
    const r = def.compute(ex('os-kaiser'));
    expect(val(r, 'order')).toBe(37);
    expect(val(r, 'beta')).toBeCloseTo(5.653, 3);
  });
  it('Kaiser’s equiripple estimate for the same spec (O&S §7.7): M ≈ 25.34 → 26', () => {
    const s = spec(0.2, 0.3, 20 * Math.log10(1.01 / 0.99), 60);
    expect(exactOrder('equiripple', s)).toBeCloseTo(25.34, 2);
  });
  it('bilinear Butterworth (O&S §7.2 example): 0.2π / 0.3π, 1 dB / 15 dB → N = 5.305 → 6', () => {
    const r = def.compute(ex('os-butter'));
    expect(val(r, 'order')).toBe(6);
    expect((r.details as any).exact.butter).toBeCloseTo(5.305, 2); // O&S rounds the tolerances (0.89125, 0.17783)
  });
});

describe('digital filter order: independent Python re-implementation (ε forms, K by quadrature)', () => {
  it('40 / 150 Hz at 1 kHz, 3 dB / 60 dB', () => {
    const s = spec(40, 150, 3, 60, 1000);
    expect(exactOrder('butter', s)).toBeCloseTo(4.95496394721046, 10);
    expect(exactOrder('cheby1', s)).toBeCloseTo(3.669535699318713, 10);
    expect(exactOrder('ellip', s)).toBeCloseTo(3.000389716339775, 9);
    expect(exactOrder('kaiser', s)).toBeCloseTo(32.92642546559998, 9);
  });
  it('default audio spec and the high-pass example', () => {
    expect(exactOrder('ellip', spec(4000, 6000, 0.5, 60, 48000))).toBeCloseTo(5.5195376504588065, 9);
    expect(exactOrder('equiripple', spec(4000, 6000, 0.5, 60, 48000))).toBeCloseTo(53.268872394700125, 9);
    expect(exactOrder('butter', spec(20, 5, 1, 40, 1000, 'highpass'))).toBeCloseTo(3.805849662329065, 10);
  });
  it('elliptic rational function, N = 4: Python zeros/poles product with numerically inverted F', () => {
    const d = ellipDesign(4, iirKs(spec(40, 150, 3, 60, 1000)).k1, 3);
    expect(d.k).toBeCloseTo(0.47259977282767596, 10);
    expect(ellipR(d, 0.3)).toBeCloseTo(0.409216967587932, 9);
    expect(ellipR(d, 0.7)).toBeCloseTo(-0.9862483446237434, 9);
    expect(ellipR(d, 1.5)).toBeCloseTo(39.40759938879127, 7);
    expect(ellipR(d, 3) / -1011.7527610118873).toBeCloseTo(1, 10);
  });
});

describe('digital filter order: designs meet the mask', () => {
  const s = spec(40, 150, 3, 60, 1000);
  it('Butterworth and Chebyshev I are −R_p at f_p; Chebyshev II is −A_s at f_stop', () => {
    expect(iirResponseDb('butter', s, 5, 40)).toBeCloseTo(-3, 9);
    expect(iirResponseDb('cheby1', s, 4, 40)).toBeCloseTo(-3, 9);
    expect(iirResponseDb('cheby2', s, 4, 150)).toBeCloseTo(-60, 9);
  });
  it('elliptic: passband ripple R_p, stopband never above −A_s', () => {
    const d = ellipDesign(4, iirKs(s).k1, 3);
    expect(iirResponseDb('ellip', s, 4, 40, d)).toBeCloseTo(-3, 8);
    let worst = -Infinity;
    for (let f = 150; f < 500; f += 0.5) worst = Math.max(worst, iirResponseDb('ellip', s, 4, f, d));
    expect(worst).toBeLessThanOrEqual(-60 + 1e-6);
    expect(worst).toBeGreaterThan(-60.01);
  });
  it('Kaiser FIR (O&S example) meets ±0.01 in the passband and −60 dB in the stopband', () => {
    const o = spec(0.2, 0.3, 20 * Math.log10(1.01 / 0.99), 60);
    const h = kaiserTaps(o, 37);
    let pass = 0;
    let stop = -Infinity;
    for (let f = 0; f <= 0.2; f += 0.001) pass = Math.max(pass, Math.abs(10 ** (firResponseDb(h, f, 1) / 20) - 1));
    for (let f = 0.3; f <= 0.5; f += 0.001) stop = Math.max(stop, firResponseDb(h, f, 1));
    expect(pass).toBeLessThan(0.0105);
    expect(stop).toBeLessThan(-59.5);
    expect(kaiserBeta(kaiserA(o))).toBeCloseTo(5.65326, 5);
  });
});

describe('digital filter order: solve round trips', () => {
  for (const type of ['kaiser', 'equiripple', 'butter', 'cheby1', 'cheby2', 'ellip'] as const) {
    it(type, () => {
      const order = val(def.compute(st({ type })), 'order');
      const a = val(def.compute(st({ type, order, solveFor: 'ast' })), 'ast');
      expect(val(def.compute(st({ type, ast: a })), 'order')).toBe(order);
      const f = val(def.compute(st({ type, order, solveFor: 'fst' })), 'fst');
      expect(val(def.compute(st({ type, fst: f })), 'order')).toBe(order);
      expect(exactOrder(type, { ...spec(4000, f, 0.5, 60, 48000) })).toBeCloseTo(order, 6);
    });
  }
});

describe('digital filter order: errors (§5b)', () => {
  const err = (p: DfState, msg: string) => {
    const r = runCompute(def, p as any);
    expect(r.ok).toBe(false);
    expect(r.error).toBe(msg);
    expect(r.errorDetail!.length).toBeGreaterThan(1);
  };
  it('edges and levels', () => {
    err(st({ fst: 3e3 }), 'For a low-pass filter the stopband edge (3 kHz) must be above the passband edge (4 kHz).');
    err(st({ band: 'highpass' }), 'For a high-pass filter the stopband edge (6 kHz) must be below the passband edge (4 kHz).');
    err(st({ fst: 30e3 }), 'The stopband edge (30 kHz) must be below half the sample rate (24 kHz).');
    err(st({ fp: 25e3, fst: 26e3 }), 'The passband edge (25 kHz) must be below half the sample rate (24 kHz).');
    err(st({ ast: 0.4 }), 'The stopband attenuation (0.4 dB) must be more than the passband ripple (0.5 dB).');
  });
  it('order out of reach', () => {
    err(st({ fst: 4.001e3 }), 'The FIR, Kaiser window design would need order 173,852, more than this calculator accepts (100,000).');
    err(st({ solveFor: 'ast', order: 3 }), 'Order 3 is too low for even the smallest stopband attenuation with this passband ripple (the FIR, Kaiser window design needs 39).');
    err(st({ solveFor: 'fst', type: 'kaiser', order: 3 }), 'Order 3 is too low for this attenuation and ripple at any stopband edge (the FIR, Kaiser window design needs 9 even with the widest transition band).');
  });
  it('input errors', () => {
    err(st({ fs: NaN }), 'Sample rate is not a number.');
    err(st({ rp: 0 }), 'Passband ripple must be more than 0.');
  });
});

describe('digital filter order: behaviour', () => {
  it('order ranking: elliptic ≤ Chebyshev ≤ Butterworth, equiripple ≤ Kaiser', () => {
    const w = (def.compute(def.defaults()).details as any).whole;
    expect(w.ellip).toBeLessThanOrEqual(w.cheby1);
    expect(w.cheby1).toBeLessThanOrEqual(w.butter);
    expect(w.equiripple).toBeLessThanOrEqual(w.kaiser);
    expect(w.cheby1).toBe(w.cheby2);
  });
  it('order grows with attenuation and with a narrower transition', () => {
    for (const type of ['kaiser', 'butter', 'ellip'] as const) {
      expect(val(def.compute(st({ type, ast: 80 })), 'order')).toBeGreaterThanOrEqual(val(def.compute(st({ type, ast: 50 })), 'order'));
      expect(val(def.compute(st({ type, fst: 5e3 })), 'order')).toBeGreaterThan(val(def.compute(st({ type, fst: 8e3 })), 'order'));
    }
  });
  it('switching low-pass ↔ high-pass swaps the edges instead of leaving an error', () => {
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'band');
    const s = st({});
    f.apply('highpass', s, s);
    expect([s.fp, s.fst]).toEqual([6e3, 4e3]);
    expect(runCompute(def, { ...s, band: 'highpass' } as any).ok).toBe(true);
  });
  it('high-pass FIR orders are even; warnings for high IIR orders and huge attenuation', () => {
    expect(val(def.compute(ex('hp-dc')), 'firOrder') % 2).toBe(0);
    expect(def.compute(st({ type: 'butter' })).warnings.some((w) => w.includes('cascaded second-order sections'))).toBe(true);
    expect(def.compute(st({ ast: 200 })).warnings.some((w) => w.startsWith('More than 150 dB'))).toBe(true);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, ex(e.id) as any);
      expect(r.ok, e.id + ' ' + r.error).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${e.id} ${g.id} ${s.label}`).toBe(true);
    }
  });
});

describe('digital filter order: fuzz', () => {
  it('400 random states: no plain errors, finite values, no NaN text', () => {
    const r = rng(21);
    const lu = (a: number, b: number) => a * (b / a) ** r();
    const types = ['kaiser', 'equiripple', 'butter', 'cheby1', 'cheby2', 'ellip'] as const;
    const opts = ['order', 'ast', 'fst'] as const;
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const fs = lu(1e-3, 1e15);
      const s = st({
        solveFor: opts[i % 3],
        band: r() < 0.5 ? 'lowpass' : 'highpass',
        fs,
        fp: r() < 0.8 ? fs * r() * 0.5 : lu(1e-6, 1e15),
        fst: r() < 0.8 ? fs * r() * 0.5 : lu(1e-6, 1e15),
        rp: lu(1e-6, 20),
        ast: lu(1e-3, 400),
        type: types[Math.floor(r() * 6)],
        order: 1 + Math.floor(lu(1, 1e5)),
      });
      const rep = runCompute(def, s as any);
      if (!rep.ok) {
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        expect(rep.error, JSON.stringify(s)).not.toMatch(/could not be calculated/);
        continue;
      }
      ok++;
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key + JSON.stringify(s)).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const se of g.series ?? []) expect(se.y.every(Number.isFinite), g.id + se.label + JSON.stringify(s)).toBe(true);
    }
    expect(ok).toBeGreaterThan(100);
  });
});

describe('digital filter order: review regressions (2026-11-29)', () => {
  it('solving A_s for a high-pass FIR with an odd order uses the next even order, with a note', () => {
    const hp = st({ band: 'highpass', fp: 6e3, fst: 4e3, type: 'kaiser', solveFor: 'ast' });
    const odd = def.compute({ ...hp, order: 87 });
    expect(odd.notes.some((n) => n.includes('order 87 is used as 88'))).toBe(true);
    expect(val(odd, 'ast')).toBe(val(def.compute({ ...hp, order: 88 }), 'ast'));
  });
});
