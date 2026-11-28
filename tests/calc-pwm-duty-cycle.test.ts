import { describe, expect, it } from 'vitest';
import { def, type PwmState } from '@/calculators/pwm-duty-cycle/def';
import { levels, rcFilter, timer } from '@/calculators/pwm-duty-cycle/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<PwmState>) => def.compute({ ...def.defaults(), ...p });

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
  for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
}

describe('PWM duty cycle — equations', () => {
  it('ATmega328P datasheet §15.9.3 fast PWM: 16 MHz, no prescaler, TOP = 255 → 62.5 kHz, 8 bits', () => {
    const t = timer(1 / 62.5e3, 0.5 / 62.5e3, 16e6);
    expect(t.n).toBe(256);
    expect(t.fSet).toBe(62.5e3);
    expect(t.bits).toBe(8);
    expect(t.m).toBe(128);
  });
  it('rectangular-wave mean and rms (Erickson & Maksimović App. A): ±12 V at 75 % → 6 V avg, 12 V rms, 10.392 V ac', () => {
    const l = levels(0.75, 12, -12);
    expect(l.avg).toBeCloseTo(6, 12);
    expect(l.rms).toBeCloseTo(12, 12);
    expect(l.acRms).toBeCloseTo(10.392304845413264, 12);
    expect(levels(0.25, 5, 0).rms).toBeCloseTo(2.5, 12); // unipolar: √D·V_H
  });
  it('Python RK4 time-domain simulation (independent): steady-state ripple and crest/trough', () => {
    expect(res(run({}), 'ripple')).toBeCloseTo(0.006969684702889389, 9);
    const f = rcFilter(0.4 / 25e3, 0.6 / 25e3, 5, 0, 10e3, 100e-9, 47e3);
    expect(f.vmin).toBeCloseTo(1.625162742420169, 9);
    expect(f.vmax).toBeCloseTo(1.6731604834005518, 9);
    expect(f.mean).toBeCloseTo((5 * 0.4 * 47) / 57, 12);
  });
  it('small-ripple limit ΔV → ΔV·D(1−D)T/τ and the full swing for τ → 0', () => {
    const big = rcFilter(0.3e-4, 0.7e-4, 3.3, 0, 1e6, 1e-3, null); // τ = 1000 s ≫ T
    expect(big.ripple / ((3.3 * 0.21 * 1e-4) / 1000)).toBeCloseTo(1, 6);
    expect(rcFilter(0.5e-3, 0.5e-3, 3.3, 0, 1, 1e-12, null).ripple).toBeCloseTo(3.3, 9);
  });
  it('ripple is largest at 50 % and falls with C', () => {
    const at = (d: number) => res(run({ solveFor: 'vout', duty: d }), 'ripple');
    expect(at(50)).toBeGreaterThan(at(30));
    expect(at(50)).toBeGreaterThan(at(70));
    expect(res(run({ solveFor: 'vout', c: 2e-6 }), 'ripple')).toBeLessThan(res(run({ solveFor: 'vout', c: 1e-6 }), 'ripple'));
  });
  it('settling time is τ·ln(100/ε)', () => {
    const r = run({ solveFor: 'vout', band: 1 });
    expect(res(r, 'tSettle')).toBeCloseTo(10e-3 * Math.log(100), 12);
  });
});

describe('PWM duty cycle — solve round trips', () => {
  it('duty for a target average (with a load) → forward reproduces it', () => {
    const r = run({ solveFor: 'duty', vout: 1.2, rl: 100e3 });
    expect(r.ok).toBe(true);
    const fwd = run({ solveFor: 'vout', timing: 'fd', duty: res(r, 'duty'), rl: 100e3 });
    expect(res(fwd, 'vout') / 1.2).toBeCloseTo(1, 9);
  });
  for (const k of ['c', 'r'] as const) {
    it(`${k} for a target ripple → forward reproduces it`, () => {
      const r = run({ solveFor: k, timing: 'fd', duty: 40, ripple: 2e-3, rl: 220e3 });
      expect(r.ok).toBe(true);
      const fwd = run({ solveFor: 'vout', timing: 'fd', duty: 40, rl: 220e3, [k]: res(r, k) });
      expect(res(fwd, 'ripple') / 2e-3).toBeCloseTo(1, 7);
    });
  }
  it('the timing forms agree: f & D, t_on & t_off, f & t_on', () => {
    const a = run({ solveFor: 'vout', timing: 'fd', f: 20e3, duty: 25 });
    const b = run({ solveFor: 'vout', timing: 'onoff', tOn: 12.5e-6, tOff: 37.5e-6 });
    const c = run({ solveFor: 'vout', timing: 'fon', f: 20e3, tOn: 12.5e-6 });
    for (const r of [b, c]) {
      expect(res(r, 'f') / 20e3).toBeCloseTo(1, 12);
      expect(res(r, 'duty')).toBeCloseTo(25, 10);
      expect(res(r, 'ripple') / res(a, 'ripple')).toBeCloseTo(1, 9);
    }
  });
});

describe('PWM duty cycle — errors (exact messages)', () => {
  const cases: [Partial<PwmState>, string][] = [
    [{ vLow: 5, vHigh: 3 }, 'The low level (5 V) must be below the high level (3 V).'],
    [{ vLow: 3, vHigh: 3 }, 'The low level and the high level are the same (3 V).'],
    [{ solveFor: 'vout', timing: 'onoff', tOn: 0, tOff: 0 }, 'On-time and off-time cannot both be zero.'],
    [{ solveFor: 'vout', timing: 'fon', tOn: 200e-6 }, 'The on-time (200 µs) is longer than the period (100 µs) at 10 kHz.'],
    [{ solveFor: 'duty', vout: 4 }, 'The average output (4 V) is outside what this PWM can give (0 V to 3.3 V).'],
    [{ solveFor: 'duty', vout: 3, rl: 47e3 }, 'The average output (3 V) is outside what this PWM can give (0 V to 2.721 V).'],
    [{ solveFor: 'c', ripple: 0 }, 'Output ripple must be more than 0.'],
    [{ solveFor: 'c', duty: 0, timing: 'fd', ripple: 1e-3 }, 'There is no ripple to filter at 0 % duty.'],
    [{ solveFor: 'c', duty: 50, ripple: 4 }, 'The output ripple (4 V) is not below the full PWM swing at the filter (3.3 V), so no capacitor is needed.'],
    [{ solveFor: 'r', duty: 50, ripple: 1e-9, rl: 10e3 }, 'The ripple target is only reached with a series resistor (82.5 GΩ) larger than the load (10 kΩ), which divides the output down to 0.0000121 % of the PWM average.'],
    [{ solveFor: 'c', duty: 50, f: 1e-3, ripple: 1e-9 }, 'Even a 10 F capacitor leaves more ripple (8.25 mV) than the target (1 nV).'],
  ];
  for (const [st, msg] of cases)
    it(msg, () => {
      const r = run(st);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
});

describe('PWM duty cycle — warnings', () => {
  it('timer: too few bits sets CHECK, period overflow, no resolution', () => {
    const r = run({ bitsReq: 12 });
    expect(r.status?.text).toBe('CHECK');
    expect(r.warnings[0]).toMatch(/^Only 10.64 bits/);
    expect(run({ counterBits: 8 }).warnings[0]).toMatch(/more than an 8-bit counter holds \(256\)/);
    expect(run({ fTim: 5e3 }).warnings[0]).toMatch(/no duty resolution/);
    expect(run({}).status?.text).toBe('PASS');
  });
  it('large ripple and a heavy load warn', () => {
    expect(run({ solveFor: 'vout', duty: 50, c: 1e-9 }).warnings[0]).toMatch(/^The ripple is 98.7 % of the PWM swing/);
    expect(run({ solveFor: 'vout', rl: 47e3 }).warnings.some((w) => w.startsWith('The load divides the output by 0.825'))).toBe(true);
  });
});

describe('PWM duty cycle — examples and fuzz', () => {
  it('every example computes cleanly; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...e.state });
      expect(r.ok, e.id).toBe(true);
      clean(r);
    }
  });
  it('400 random states through runCompute: no throw, finite, failures explained, recompute stable', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * rnd());
    const solves = ['vout', 'duty', 'c', 'r'] as const;
    const timings = ['fd', 'onoff', 'fon'] as const;
    let ok = 0;
    for (let n = 0; n < 400; n++) {
      const vl = rnd() < 0.5 ? 0 : -lg(-2, 4);
      const st: PwmState = {
        ...def.defaults(),
        solveFor: solves[n % 4], timing: timings[Math.floor(n / 4) % 3], f: lg(-3, 9), duty: rnd() < 0.1 ? (rnd() < 0.5 ? 0 : 100) : 100 * rnd(),
        tOn: lg(-12, 4), tOff: rnd() < 0.05 ? 0 : lg(-12, 4), vHigh: vl + lg(-3, 4), vLow: vl, vout: (rnd() - 0.3) * 20,
        filter: rnd() < 0.8, r: lg(-3, 12), c: lg(-15, 1), rl: rnd() < 0.5 ? null : lg(-3, 15), ripple: lg(-12, 2), band: lg(-3, 1.7),
        useTimer: rnd() < 0.7, fTim: lg(0, 11), counterBits: 1 + Math.floor(rnd() * 64), bitsReq: rnd() < 0.5 ? null : 1 + Math.floor(rnd() * 64),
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
      for (const x of r.results) if (typeof x.value === 'number') expect(res(r2, x.key), x.key).toBeCloseTo(x.value, 6);
    }
    expect(ok).toBeGreaterThan(150);
  });
  it('compute is fast', () => {
    const t0 = performance.now();
    for (let k = 0; k < 20; k++) run({ solveFor: 'c', ripple: 1e-3 });
    expect((performance.now() - t0) / 20).toBeLessThan(50);
  });
});

describe('PWM duty cycle — review regressions', () => {
  it('f = 10 µHz at 50 % is in range (t_on = 50 ks used to be OUT OF RANGE)', () => {
    const st = { ...def.defaults(), solveFor: 'vout' as const, timing: 'fd' as const, f: 1e-5, duty: 50 };
    expect(runCompute(def, st).ok).toBe(true);
    expect(st.tOn).toBeCloseTo(5e4, 6);
  });
  it('driver peak current is the steady-state edge current, not (V_H − V_L)/R', () => {
    const r = run({});
    const f = r.details!.filter as { vmin: number; vmax: number };
    expect(res(r, 'iPeak')).toBeCloseTo(Math.max(3.3 - f.vmin, f.vmax) / 10e3, 12);
    expect(res(r, 'iPeak')).toBeCloseTo(230.3e-6, 7);
    const bip = run({ solveFor: 'vout', timing: 'fd', duty: 50, vHigh: 12, vLow: -12, f: 10e3, r: 10e3, c: 1e-6 });
    expect(res(bip, 'iPeak')).toBeCloseTo(1.2e-3, 5);
  });
  it('the AVR compare value is M − 1', () => {
    expect(run({}).results.find((x) => x.key === 'onTicks')!.note).toBe('compare value OCR = M − 1 = 484 (AVR fast PWM)');
  });
});
