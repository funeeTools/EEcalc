import { describe, expect, it } from 'vitest';
import { def, type RcState } from '@/calculators/rc-time-constant/def';
import { highPass, lowPass, tauMultiple, vAt } from '@/calculators/rc-time-constant/model';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<RcState>) => def.compute({ ...def.defaults(), ...p });

describe('rc-time-constant: textbook relations', () => {
  it('63.2 % at τ, 50 % at τ·ln2, 90 % at 2.303τ, 10–90 % rise = 2.197τ (Horowitz & Hill §1.4.2)', () => {
    expect(vAt(1, 1, 0, 1)).toBeCloseTo(0.63212, 5);
    expect(tauMultiple(0, 1, 0.5)).toBeCloseTo(0.693147, 6);
    expect(tauMultiple(0, 1, 0.9)).toBeCloseTo(2.302585, 6);
    expect(tauMultiple(0, 1, 0.9) - tauMultiple(0, 1, 0.1)).toBeCloseTo(2.197225, 6);
  });
  it('defaults: 10 kΩ × 100 nF = 1 ms, 50 % at 693.1 µs, f_c = 159.15 Hz', () => {
    const r = def.compute(def.defaults());
    expect(r.ok).toBe(true);
    expect(res(r, 'tau')).toBeCloseTo(1e-3, 12);
    expect(res(r, 't')).toBeCloseTo(693.147e-6, 9);
    expect(res(r, 'fc')).toBeCloseTo(159.1549, 3);
    expect(res(r, 'trBw')).toBeCloseTo(0.3497, 4);
  });
  it('single-pole filters are −3.01 dB and ∓45° at f_c', () => {
    expect(lowPass(100, 100).db).toBeCloseTo(-3.0103, 4);
    expect(lowPass(100, 100).deg).toBeCloseTo(-45, 9);
    expect(highPass(100, 100).db).toBeCloseTo(-3.0103, 4);
    expect(highPass(100, 100).deg).toBeCloseTo(45, 9);
    // 20 dB/decade asymptotes
    expect(lowPass(1e6, 100).db).toBeCloseTo(-80, 3);
    expect(highPass(1e-2, 100).db).toBeCloseTo(-80, 3);
  });
  it('Python cross-check: bleeder 400 V → 50 V, 100 kΩ, 470 µF = 97.734 s; energy split', () => {
    const r = run({ solveFor: 't', r: 100e3, c: 470e-6, v0: 400, vInf: 0, vth: 50 });
    expect(res(r, 't')).toBeCloseTo(97.73375, 4);
    expect(res(r, 'eR')).toBeCloseTo(37.6, 9);
    expect(res(r, 'i0')).toBeCloseTo(-4e-3, 12);
  });
  it('part-charged start: step from 1 V to −2 V matches an RK4 integration (Python)', () => {
    const r = run({ solveFor: 'vth', r: 2e3, c: 3e-6, v0: 1, vInf: -2, t: 1.7 * 6e-3 });
    expect(res(r, 'vth')).toBeCloseTo(-1.45194942784, 9);
  });
});

describe('rc-time-constant: solve round trips', () => {
  const base: Partial<RcState> = { r: 22e3, c: 47e-9, v0: 0.3, vInf: 3.3, vth: 2.1 };
  const fwd = run({ ...base, solveFor: 't' });
  const t = res(fwd, 't');
  it('t → vth reproduces the threshold', () => {
    expect(res(run({ ...base, solveFor: 'vth', t }), 'vth')).toBeCloseTo(2.1, 10);
  });
  it('R and C from (V_th, t)', () => {
    expect(res(run({ ...base, solveFor: 'r', target: 'threshold', t, r: 1 }), 'r') / 22e3).toBeCloseTo(1, 10);
    expect(res(run({ ...base, solveFor: 'c', target: 'threshold', t, c: 1e-12 }), 'c') / 47e-9).toBeCloseTo(1, 10);
  });
  it('R and C from a τ target, and t then follows', () => {
    const r1 = run({ ...base, solveFor: 'r', target: 'tau', tau: 22e3 * 47e-9 });
    expect(res(r1, 'r') / 22e3).toBeCloseTo(1, 10);
    expect(res(r1, 't') / t).toBeCloseTo(1, 10);
    const r2 = run({ ...base, solveFor: 'c', target: 'tau', tau: 22e3 * 47e-9 });
    expect(res(r2, 'c') / 47e-9).toBeCloseTo(1, 10);
  });
  it('discharge round trip', () => {
    const d = { r: 1e3, c: 1e-6, v0: 12, vInf: 0, vth: 3 };
    const tt = res(run({ ...d, solveFor: 't' }), 't');
    expect(tt).toBeCloseTo(1e-3 * Math.log(4), 12);
    expect(res(run({ ...d, solveFor: 'c', t: tt, c: 5 }), 'c')).toBeCloseTo(1e-6, 15);
  });
  it('E-series rounding of a solved R', () => {
    const r = run({ solveFor: 'r', target: 'tau', c: 1e-6, tau: 21.5e-3, eseries: 'E24' });
    expect(res(r, 'rStd')).toBe(22000);
    expect(res(r, 'tauStd')).toBeCloseTo(22e-3, 12);
  });
});

describe('rc-time-constant: edge cases', () => {
  it('unreachable threshold is a warning (t → null), never NaN', () => {
    const r = run({ solveFor: 't', vth: 6 });
    expect(r.ok).toBe(true);
    expect(res(r, 't')).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/never reached/);
    expect(JSON.stringify(r)).not.toMatch(/NaN/);
  });
  const err = (p: Partial<RcState>) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('threshold beyond the asymptote cannot be designed for', () => {
    expect(err({ solveFor: 'r', target: 'threshold', vth: 5, t: 1e-3 })).toBe('The threshold voltage (5 V) is the same as the capacitor’s final voltage, which it never quite reaches.');
    expect(err({ solveFor: 'r', target: 'threshold', vth: 6, t: 1e-3 })).toBe('The threshold voltage (6 V) is not between the capacitor’s start voltage (0 V) and its final voltage (5 V).');
    expect(err({ solveFor: 'c', target: 'threshold', vth: 0, t: 1e-3 })).toBe('The threshold voltage (0 V) is the same as the capacitor’s start voltage, so it is reached at once.');
    expect(err({ solveFor: 'c', target: 'threshold', vth: 2, t: 0 })).toBe('Time after step must be more than 0 when designing for a threshold.');
  });
  it('V₀ = V∞, zero parts, negative time and non-numbers are input errors', () => {
    expect(err({ v0: 5, vInf: 5 })).toBe('The source voltages before and after the step are the same (5 V), so the capacitor voltage never changes.');
    expect(err({ solveFor: 't', r: 0 })).toBe('Resistance must be more than 0.');
    expect(err({ solveFor: 't', c: 0 })).toBe('Capacitance must be more than 0.');
    expect(err({ solveFor: 'r', c: 0 })).toBe('Capacitance must be more than 0.');
    expect(err({ solveFor: 'c', r: 0 })).toBe('Resistance must be more than 0.');
    expect(err({ solveFor: 'r', target: 'tau', tau: 0 })).toBe('Time constant must be more than 0.');
    expect(err({ solveFor: 'vth', t: -1 })).toBe('Time after step cannot be negative.');
    expect(err({ vth: NaN })).toBe('Threshold voltage is not a number.');
  });
  it('threshold near V∞ warns', () => {
    expect(run({ vth: 4.995 }).warnings.join(' ')).toMatch(/asymptote/);
  });
  it('extreme values stay finite', () => {
    const r = run({ solveFor: 't', r: 1e12, c: 100, vth: 2.5 });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
  });
  it('every example computes', () => {
    for (const ex of def.examples ?? []) {
      const r = def.compute({ ...def.defaults(), ...structuredClone(ex.state) } as RcState);
      expect(r.ok, ex.id).toBe(true);
      expect(JSON.stringify(r), ex.id).not.toMatch(/NaN/);
    }
  });
});

describe('rc-time-constant: review regressions', () => {
  it('asymptote warning starts beyond 3 τ, matching its advice', () => {
    expect(run({ vth: 4.7 }).warnings.join(' ')).not.toMatch(/Beyond 3 τ/); // 94 %, 2.81 τ
    expect(run({ vth: 4.8 }).warnings.join(' ')).toMatch(/Beyond 3 τ/);
  });
  it('summary and graph title agree on charge / discharge', () => {
    const r = run({ v0: -5, vInf: 0, vth: -1 });
    expect(r.summary).toMatch(/^Discharge/);
    expect(r.graphs[0].title).toMatch(/Discharge/);
    const c = run({ v0: 1, vInf: -2, vth: -1 });
    expect(c.summary).toMatch(/^Charge/);
    expect(c.graphs[0].title).toMatch(/Charging/);
  });
});

describe('rc-time-constant: mode-switch regressions', () => {
  it('solved R, C and τ at the field limits land in a readable unit (GΩ, mF/F, ps exist)', async () => {
    const { runCompute } = await import('@/core/calc/page');
    const st: RcState = { ...def.defaults(), solveFor: 'c', target: 'tau', r: 1e-3, tau: 1e-3 };
    runCompute(def, st as any);
    expect(st.c).toBeCloseTo(1, 12);
    expect(st.cUnit).toBe('F');
    const s2: RcState = { ...def.defaults(), solveFor: 'r', target: 'tau', c: 1e-12, tau: 0.5 };
    runCompute(def, s2 as any);
    expect(s2.rUnit).toBe('GΩ');
    const s3: RcState = { ...def.defaults(), solveFor: 't', r: 1, c: 10e-12 };
    runCompute(def, s3 as any);
    expect(s3.tauUnit).toBe('ps');
  });
});

describe('rc-time-constant: extra resistor', () => {
  const graph = (r: ReturnType<typeof run>, id: string) => r.graphs.find((g) => g.id === id)!;
  it('None leaves every result as before (no extra results, plain τ = RC)', () => {
    const r = run({});
    expect(r.results.some((x) => x.key === 'vcf' || x.key === 'req')).toBe(false);
    expect(res(r, 'eR')).toBeCloseTo(0.5 * 100e-9 * 25, 15);
  });
  it('pull-down: 5 V step, R = R_pd = 10 kΩ, 100 nF → settles at 2.5 V with τ = 0.5 ms', () => {
    const r = run({ extra: 'pulldown', rpd: 10e3, vth: 1.25 });
    expect(res(r, 'vcf')).toBeCloseTo(2.5, 12);
    expect(res(r, 'tau')).toBeCloseTo(0.5e-3, 15);
    expect(res(r, 't')).toBeCloseTo(0.5e-3 * Math.log(2), 15);
    expect(res(r, 'ipd')).toBeCloseTo(0.25e-3, 15);
    expect(res(r, 'kdc')).toBeCloseTo(0.5, 12);
  });
  it('pull-up and pull-down, discharge 5 V → 0 V: start and final voltages from the divider', () => {
    const r = run({ extra: 'both', r: 1e3, c: 1e-6, rpu: 10e3, vpu: 3.3, rpd: 100e3, v0: 5, vInf: 0, vth: 1 });
    const g = 1 / 1e3 + 1 / 10e3 + 1 / 100e3;
    expect(res(r, 'vc0')).toBeCloseTo((5 / 1e3 + 3.3 / 10e3) / g, 12);
    expect(res(r, 'vcf')).toBeCloseTo(3.3 / 10e3 / g, 12);
    expect(res(r, 'tau')).toBeCloseTo(1e-6 / g, 15);
  });
  it('open-drain release: only the pull-up charges the capacitor (RK4 reference: 0.92161 ms to 2.0 V)', () => {
    const r = run({ extra: 'pullup', driver: 'opendrain', r: 100, c: 100e-9, rpu: 10e3, vpu: 3.3, v0: 0, vInf: 5, vth: 2.0 });
    expect(res(r, 'vc0')).toBeCloseTo(0.0326732673, 9);
    expect(res(r, 'vcf')).toBeCloseTo(3.3, 12);
    expect(res(r, 'tau')).toBeCloseTo(1e-3, 15);
    expect(res(r, 't') / 0.00092160787).toBeCloseTo(1, 6);
  });
  it('open-drain falling edge pulls down through R ∥ R_pu', () => {
    const r = run({ extra: 'pullup', driver: 'opendrain', r: 100, c: 100e-9, rpu: 10e3, vpu: 3.3, v0: 5, vInf: 0, vth: 1 });
    expect(res(r, 'vc0')).toBeCloseTo(3.3, 12);
    expect(res(r, 'tau')).toBeCloseTo(100e-9 / (1 / 100 + 1 / 10e3), 15);
  });
  it('R solved numerically round-trips (threshold and τ targets)', () => {
    const base: Partial<RcState> = { extra: 'both', rpu: 47e3, vpu: 3.3, rpd: 100e3, c: 220e-9, v0: 0, vInf: 5, vth: 2 };
    const t = res(run({ ...base, solveFor: 't', r: 15e3 }), 't');
    expect(res(run({ ...base, solveFor: 'r', target: 'threshold', t, r: 1 }), 'r') / 15e3).toBeCloseTo(1, 9);
    const tau = res(run({ ...base, solveFor: 't', r: 15e3 }), 'tau');
    expect(res(run({ ...base, solveFor: 'r', target: 'tau', tau, r: 1 }), 'r') / 15e3).toBeCloseTo(1, 9);
    expect(res(run({ ...base, solveFor: 'c', target: 'threshold', t, r: 15e3, c: 1e-12 }), 'c') / 220e-9).toBeCloseTo(1, 10);
  });
  it('two resistances can meet a threshold target: the one nearest the entered R is kept, the other is named', () => {
    const b: Partial<RcState> = { extra: 'both', rpu: 10e3, vpu: 5, rpd: 100e3 };
    const t = res(run(b), 't');
    const r = run({ ...b, solveFor: 'r', target: 'threshold', t });
    expect(res(r, 'r') / 10e3).toBeCloseTo(1, 9);
    expect(r.notes.join(' ')).toMatch(/More than one resistance .*386\.4 Ω/);
    expect(r.warnings.join(' ')).not.toMatch(/only .* of the way from/);
    expect(res(run({ ...b, solveFor: 'r', target: 'threshold', t, r: 300 }), 'r')).toBeCloseTo(386.42, 1);
  });
  it('review: R solve finds a root in a reachable band narrower than a grid step, and a root pair around a peak', () => {
    const a: Partial<RcState> = { extra: 'pullup', v0: 3.2, vInf: 3.1, rpu: 3800.3, vpu: 6, c: 2.1975e-6, vth: 5.80782 };
    const ta = res(run({ ...a, r: 53225 }), 't');
    expect(res(run({ ...a, solveFor: 'r', target: 'threshold', t: ta, r: 53225 }), 'r') / 53225).toBeCloseTo(1, 7);
    const b: Partial<RcState> = { extra: 'pullup', rpu: 648.91, vpu: -10.2, v0: 7.9, vInf: 3.9, c: 9.679e-6, vth: 7.01113 };
    const tb = res(run({ ...b, r: 16.32 }), 't');
    const rb = run({ ...b, solveFor: 'r', target: 'threshold', t: tb, r: 16.32 });
    expect(rb.ok).toBe(true);
    expect(res(run({ ...b, r: res(rb, 'r') }), 't') / tb).toBeCloseTo(1, 7);
  });
  it('review: a root with the threshold 5–95 % along the curve is preferred over a near-degenerate one', () => {
    const r = run({ extra: 'pullup', rpu: 10e3, vpu: 3.3, v0: 0, vInf: 5, vth: 2.5, c: 1e-6, solveFor: 'r', target: 'threshold', t: 10e-6, r: 10e3 });
    expect(res(r, 'r')).toBeCloseTo(14.46, 1);
    const forced = run({ extra: 'pullup', rpu: 10e3, vpu: 3.3, v0: 0, vInf: 5, vth: 2.5, c: 1e-6, r: 31.17e3 });
    expect(forced.warnings.join(' ')).toMatch(/only .* of the way from the capacitor’s start voltage/);
  });
  it('review: no-root errors name the real cause', () => {
    expect(run({ extra: 'pulldown', rpd: 10e3, c: 1e-6, solveFor: 'r', target: 'tau', tau: 1e-12 }).error).toBe('No resistance between 1 mΩ and 1 TΩ gives a time constant (1 ps) this short with this capacitance.');
    expect(run({ extra: 'pulldown', rpd: 10e3, solveFor: 'r', target: 'threshold', vth: 7, t: 1e-3 }).error).toBe('The threshold voltage (7 V) is never crossed, whatever the resistance, with the extra resistor fitted.');
  });
  it('review: open-drain f_c is the push-pull network, the same for both step directions', () => {
    const o = { extra: 'pullup', driver: 'opendrain', r: 1e3, rpu: 10e3, vpu: 3.3, c: 1e-6 } as const;
    const up = res(run({ ...o, v0: 0, vInf: 3.3, vth: 1 }), 'fc');
    const down = res(run({ ...o, v0: 3.3, vInf: 0, vth: 1 }), 'fc');
    expect(up).toBeCloseTo(down, 9);
    expect(up).toBeCloseTo(1 / (2 * Math.PI * 1e-6 / (1 / 1e3 + 1 / 10e3)), 6);
  });
  it('review: R > 10 MΩ warning uses the current in R and skips a released source', () => {
    expect(run({ extra: 'pullup', driver: 'opendrain', r: 50e6, v0: 0, vInf: 3.3, vth: 1 }).warnings.join(' ')).not.toMatch(/R = 50 MΩ/);
    expect(run({ extra: 'pullup', rpu: 10e6, vpu: 3.3, r: 50e6, v0: 0, vInf: 5, vth: 3 }).warnings.join(' ')).toMatch(/starts at only 45 nA/);
  });
  it('review: square min/max notes follow the actual phase', () => {
    const r = run({ v0: 5, vInf: 0, vth: 2, duty: 20, freq: 1e3 });
    expect(r.results.find((x) => x.key === 'wfMin')?.note).toBe('at the end of the time at V∞');
  });
  it('open-drain with only a pull-down: nothing pulls the capacitor up', () => {
    expect(run({ extra: 'pulldown', driver: 'opendrain' }).error).toBe('With an open-drain source and only a pull-down, nothing pulls the capacitor up, so its voltage never changes.');
  });
  it('an unreachable τ target with a pull resistor is an error, not NaN', () => {
    const r = run({ extra: 'pulldown', rpd: 1e3, c: 100e-9, solveFor: 'r', target: 'tau', tau: 1e-3 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('No resistance between 1 mΩ and 1 TΩ gives this time constant (1 ms) with the extra resistor fitted.');
    const od = run({ extra: 'pullup', driver: 'opendrain', solveFor: 'r', target: 'tau', tau: 1e-3 });
    expect(od.error).toBe('Resistance has no effect on the time constant here, because the open-drain source lets go at the step.');
  });
  it('a threshold beyond the divided final voltage is explained with the divider', () => {
    const r = run({ extra: 'pulldown', rpd: 10e3, solveFor: 'c', target: 'threshold', vth: 3, t: 1e-3 });
    expect(r.error).toBe('The threshold voltage (3 V) is not between the capacitor’s start voltage (0 V) and its final voltage (2.5 V).');
    expect(JSON.stringify(r.errorDetail)).toMatch(/divider/);
  });
  it('Bode with a pull-down: low-pass DC gain is R_eq/R', () => {
    const r = run({ extra: 'pulldown', rpd: 10e3 });
    const lp = graph(r, 'frequency').series![0];
    expect(lp.y[0]).toBeCloseTo(20 * Math.log10(0.5), 4);
  });
});

describe('rc-time-constant: waveform', () => {
  const graph = (r: ReturnType<typeof run>) => r.graphs.find((g) => g.id === 'waveform')!;
  it('square 1 kHz, 30 %, 0–5 V into 10 kΩ / 100 nF with a 10 kΩ pull-down matches RK4 (min, max, mean)', () => {
    const r = run({ extra: 'pulldown', rpd: 10e3, wave: 'square', freq: 1e3, duty: 30, v0: 0, vInf: 5 });
    expect(res(r, 'wfMin')).toBeCloseTo(0.32169024174, 8);
    expect(res(r, 'wfMax')).toBeCloseTo(1.30451825765, 8);
    expect(res(r, 'wfMean')).toBeCloseTo(0.75, 9);
  });
  it('square without extra resistors averages to D·V∞ + (1 − D)·V₀', () => {
    const r = run({ freq: 10e3, duty: 25, v0: 1, vInf: 5 });
    expect(res(r, 'wfMean')).toBeCloseTo(2, 9);
  });
  it('sine 0–5 V at 500 Hz with a 10 kΩ pull-up to 5 V matches RK4', () => {
    const r = run({ extra: 'pullup', rpu: 10e3, vpu: 5, wave: 'sine', freq: 500, v0: 0, vInf: 5 });
    expect(res(r, 'wfMin')).toBeCloseTo(3.07871341675, 7);
    expect(res(r, 'wfMax')).toBeCloseTo(4.421286583, 7);
  });
  it('sine gain and lag are the low-pass values at that frequency', () => {
    const r = run({ wave: 'sine', freq: 159.1549430919, v0: -1, vInf: 1, vth: 0 });
    expect(res(r, 'wfGain')).toBeCloseTo(-3.0103, 4);
    expect(res(r, 'wfLag')).toBeCloseTo(45, 6);
  });
  it('start-up begins at rest at the low level; steady state starts on the periodic orbit', () => {
    const up = graph(run({ wfStart: 'startup', freq: 1e3 }));
    expect(up.series![1].y[0]).toBeCloseTo(0, 12);
    const ss = run({ freq: 1e3 });
    expect(graph(ss).series![1].y[0]).toBeCloseTo(res(ss, 'wfMin'), 9);
  });
  it('the graph always shows 4 cycles and stays finite', () => {
    for (const wave of ['square', 'sine'] as const) {
      const r = run({ wave, freq: 2e3, wfStart: 'startup' });
      const x = graph(r).series![1].x;
      expect(x[x.length - 1]).toBeCloseTo(4 / 2e3, 12);
      expect(JSON.stringify(graph(r))).not.toMatch(/NaN|Infinity|null/);
    }
  });
  it('a ripple that underflows (τ ≪ period) shows as 0 V, not 1e-101 fV', () => {
    const r = run({ r: 1e12, c: 2e-9, extra: 'pulldown', rpd: 10e3, vInf: 10, vth: 4 });
    expect(res(r, 'wfMin')).toBe(0);
    expect(r.results.map((x) => x.display).join(' ')).not.toMatch(/e-\d\d/);
  });
  it('the waveform levels are V₀ and V∞: the source series only takes those two values, starting at V₀', () => {
    const g = graph(run({ v0: 1.2, vInf: 4.4, vth: 3, freq: 1e3 }));
    expect(new Set(g.series![0].y)).toEqual(new Set([1.2, 4.4]));
    const sine = graph(run({ wave: 'sine', v0: 1.2, vInf: 4.4, vth: 3, freq: 1e3 })).series![0].y;
    expect(sine[0]).toBeCloseTo(1.2, 12);
    expect(Math.max(...sine)).toBeCloseTo(4.4, 6);
  });
  it('bad waveform inputs are errors', () => {
    expect(run({ duty: 100 }).error).toBe('Duty cycle must be between 0 and 100 % (not 100 %).');
    expect(run({ freq: 0 }).error).toBe('Frequency must be more than 0.');
  });
});
