import { describe, expect, it } from 'vitest';
import { type QState, def } from '@/calculators/q-factor/def';
import { halfPower, resonator } from '@/calculators/q-factor/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<QState>) => def.compute({ ...def.defaults(), ...p } as QState);
const solved = (p: Partial<QState>) => {
  const st: any = { ...def.defaults(), ...p };
  const r = runCompute(def, st);
  return { r, st: st as QState };
};
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Q factor — published and reference values', () => {
  it('Alexander & Sadiku ch. 14 series RLC (R = 2 Ω, L = 1 mH, C = 0.4 µF): ω₀ = 50 krad/s, Q = 25, BW = 2 krad/s', () => {
    const f0 = 50e3 / (2 * Math.PI);
    const r = run({ mode: 'part', kind: 'L', l: 1e-3, f: f0, esr: 2, solveFor: 'q' });
    expect(val(r, 'q')).toBeCloseTo(25, 10);
    expect(val(r, 'bwRes') * 2 * Math.PI).toBeCloseTo(2000, 6);
    expect(val(r, 'partner')).toBeCloseTo(0.4e-6, 15);
    // exact half-power points ω = ∓R/2L + √((R/2L)² + ω₀²) = 49.010 / 51.010 krad/s
    expect(val(r, 'f1') * 2 * Math.PI).toBeCloseTo(-1000 + Math.sqrt(1e6 + 2.5e9), 6);
    expect(val(r, 'f2') * 2 * Math.PI).toBeCloseTo(1000 + Math.sqrt(1e6 + 2.5e9), 6);
  });
  it('Python reference: 100 nH, 1 Ω at 100 MHz → Q 62.83, R_p 3948.8 Ω, L_p 100.025 nH', () => {
    const r = run({});
    expect(val(r, 'q')).toBeCloseTo(62.83185307179586, 11);
    expect(val(r, 'rp')).toBeCloseTo(3948.8417604357433, 8);
    expect(val(r, 'lp')).toBeCloseTo(1.0002533029591058e-7, 18);
  });
  it('Python reference: C0G 100 pF, tan δ 0.001 → Q 1000, ESR 15.915 mΩ at 100 MHz', () => {
    const r = run(def.examples!.find((e) => e.id === 'c0g')!.state);
    expect(val(r, 'q')).toBeCloseTo(1000, 9);
    expect(val(r, 'esrOut')).toBeCloseTo(0.015915494309189534, 14);
  });
  it('Python reference: Q_U 500, Q_E 50 → Q_L 45.4545, BW 22 MHz at 1 GHz, IL 0.8279 dB', () => {
    const r = run(def.examples!.find((e) => e.id === 'pozar-6-1')!.state);
    expect(val(r, 'qL')).toBeCloseTo(500 / 11, 10);
    expect(val(r, 'bw')).toBeCloseTo(22e6, 3);
    expect(val(r, 'il')).toBeCloseTo(0.8278537031645, 10);
    expect(val(r, 'rl')).toBeCloseTo(20.8278537031645, 10);
  });
  it('unloaded-Q measurement: 2.4 GHz, BW 12 MHz, IL 1.5 dB → Q_U = 200/(1 − 10^(−0.075))', () => {
    const r = run(def.examples!.find((e) => e.id === 'measure-qu')!.state);
    const t = 10 ** (-1.5 / 20);
    expect(val(r, 'qU')).toBeCloseTo(200 / (1 - t), 8);
    expect(val(r, 'qE')).toBeCloseTo(200 / t, 9);
  });
  it('model identities: |S21| = Q_L/Q_E = 1 − Q_L/Q_U, f₁f₂ = f₀², f₂ − f₁ = f₀/Q', () => {
    const m = resonator(300, 40);
    expect(m.s21).toBeCloseTo(1 - m.qL / 300, 14);
    const hp = halfPower(1e9, 7.3);
    expect((hp.f1 * hp.f2) / 1e18).toBeCloseTo(1, 13);
    expect(hp.f2 - hp.f1).toBeCloseTo(1e9 / 7.3, 3);
  });
});

describe('Q factor — solve round trips', () => {
  const base: Partial<QState> = { mode: 'part', kind: 'L', l: 2.2e-6, f: 7e6, esr: 0.8, lossForm: 'esr' };
  const qOf = (p: Partial<QState>) => val(run({ ...p, solveFor: 'q' }), 'q');
  it('ESR, f and L for a target Q reproduce it (inductor)', () => {
    for (const sv of ['esr', 'f', 'l'] as const) {
      const { st } = solved({ ...base, solveFor: sv, q: 37 });
      expect(qOf(st), sv).toBeCloseTo(37, 9);
    }
  });
  it('ESR, f, C and tan δ for a target Q reproduce it (capacitor)', () => {
    const cb: Partial<QState> = { mode: 'part', kind: 'C', c: 47e-12, f: 400e6, esr: 0.12, lossForm: 'esr' };
    for (const sv of ['esr', 'f', 'c'] as const) {
      const { st } = solved({ ...cb, solveFor: sv, q: 210 });
      expect(qOf(st), sv).toBeCloseTo(210, 8);
    }
    const { st } = solved({ ...cb, lossForm: 'df', solveFor: 'df', q: 800 });
    expect(st.df).toBeCloseTo(1 / 800, 15);
    expect(qOf(st)).toBeCloseTo(800, 9);
  });
  it('resonator: bw → qE → qU round trip keeps every value', () => {
    const a = solved({ mode: 'res', solveFor: 'bw', f0: 433e6, qU: 180, qE: 60 }).st;
    const b = solved({ ...a, solveFor: 'qE', qE: 1, il: 99 }).st;
    expect(b.qE).toBeCloseTo(60, 9);
    expect(b.il).toBeCloseTo(a.il, 10);
    const c = solved({ ...a, solveFor: 'qU', qU: 1, qE: 1 }).st;
    expect(c.qU).toBeCloseTo(180, 7);
    expect(c.qE).toBeCloseTo(60, 8);
  });
});

describe('Q factor — errors and warnings', () => {
  it('bandwidth narrower than the resonator allows', () => {
    const r = run({ mode: 'res', solveFor: 'qE', f0: 1e9, qU: 100, bw: 5e6 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The bandwidth (5 MHz) is narrower than the resonator alone allows (10 MHz).');
    expect(r.errorDetail!.length).toBeGreaterThanOrEqual(3);
  });
  it('0 dB insertion loss has no finite unloaded Q', () => {
    const r = run({ mode: 'res', solveFor: 'qU', f0: 1e9, bw: 5e6, il: 0 });
    expect(r.error).toBe('An insertion loss of 0 dB means a lossless resonator, whose unloaded Q is infinite.');
  });
  it('solving f or C with a dissipation factor is refused', () => {
    const r = run({ mode: 'part', kind: 'C', lossForm: 'df', solveFor: 'f' });
    expect(r.error).toBe('With the loss given as a dissipation factor, Q does not depend on the frequency.');
    expect(run({ mode: 'part', kind: 'C', lossForm: 'df', solveFor: 'c' }).error).toBe('With the loss given as a dissipation factor, Q does not depend on the capacitance.');
  });
  it('non-positive inputs (API) are input errors', () => {
    expect(run({ esr: 0 }).error).toBe('Series resistance must be more than 0.');
    expect(run({ l: Number.NaN }).error).toBe('Inductance is not a number.');
    expect(run({ mode: 'res', solveFor: 'bw', qE: -1 }).error).toBe('External Q must be more than 0.');
  });
  it('low Q warns (below 1 and overdamped)', () => {
    const r = run({ esr: 200 });
    expect(r.warnings.some((w) => w.includes('is below 1'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('overdamped'))).toBe(true);
  });
  it('large insertion loss and a broad band warn', () => {
    expect(run({ mode: 'res', solveFor: 'bw', qU: 100, qE: 1000 }).warnings.some((w) => w.includes('coupled so weakly'))).toBe(true);
    expect(run({ mode: 'res', solveFor: 'bw', qU: 10, qE: 3 }).warnings.some((w) => w.includes('single-pole response'))).toBe(true);
  });
});

describe('Q factor — examples, mode switches and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      expect(r.warnings, e.id).toEqual([]);
    }
  });
  it('◎ on f or C while the loss is tan δ switches to the equivalent ESR (same Q) instead of failing', () => {
    const f = (def.fields[1] as any).fields.find((x: any) => x.key === 'f');
    const s: any = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'c0g')!.state };
    f.onSolve(s, s);
    expect(s.lossForm).toBe('esr');
    expect(s.solveFor).toBe('f');
    expect(val(runCompute(def, s), 'q')).toBeCloseTo(1000, 9);
  });
  it('review: switching “Loss given as” DF → ESR → DF keeps Q (C0G 1000), no stale ESR', () => {
    const lf = (def.fields[1] as any).fields.find((x: any) => x.key === 'lossForm');
    const s: any = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'c0g')!.state };
    s.lossForm = 'esr';
    lf.apply('esr', s, s);
    expect(val(runCompute(def, s), 'q')).toBeCloseTo(1000, 9);
    s.lossForm = 'df';
    lf.apply('df', s, s);
    expect(s.df).toBeCloseTo(0.001, 15);
    expect(val(runCompute(def, s), 'q')).toBeCloseTo(1000, 9);
  });
  it('review: resonator input errors explain resonator Q, not X/ESR', () => {
    const r = run({ mode: 'res', solveFor: 'bw', qU: 0 });
    expect(r.error).toBe('Unloaded Q must be more than 0.');
    const txt = JSON.stringify(r.errorDetail);
    expect(txt).toContain('Q_L = f₀ / BW');
    expect(txt).not.toContain('ESR');
  });
  it('switching mode or part returns to analysis', () => {
    const s: any = { ...def.defaults(), solveFor: 'l' };
    const kind = (def.fields[1] as any).fields[0];
    kind.apply('C', s, s);
    expect(s.solveFor).toBe('q');
    const mode = (def.fields[0] as any).fields[0];
    s.mode = 'res';
    mode.apply('res', s, s);
    expect(s.solveFor).toBe('bw');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const r = rng(7);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * r());
    const parts: QState['solveFor'][] = ['q', 'esr', 'df', 'f', 'l', 'c'];
    const res: QState['solveFor'][] = ['bw', 'qE', 'qU'];
    for (let i = 0; i < 400; i++) {
      const mode = i % 2 ? 'res' : 'part';
      const st: any = {
        ...def.defaults(),
        mode,
        kind: r() < 0.5 ? 'L' : 'C',
        lossForm: r() < 0.5 ? 'esr' : 'df',
        solveFor: mode === 'res' ? res[i % 3] : parts[i % 6],
        l: lg(-15, 3),
        c: lg(-18, 1),
        f: lg(-3, 13),
        esr: lg(-9, 9),
        df: lg(-9, 2),
        q: lg(-6, 12),
        f0: lg(-3, 13),
        qU: lg(-6, 12),
        qE: lg(-6, 12),
        bw: lg(-6, 14),
        il: r() * 300,
      };
      let rep!: CalcReport;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) expect(rep.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
      for (const it of rep.results) {
        expect(it.display).not.toMatch(/NaN|undefined|Infinity/);
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
      }
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});
