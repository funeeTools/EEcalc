import { describe, expect, it } from 'vitest';
import { def, type PidState } from '@/calculators/pid-tuning/def';
import { simulate, toSeries, tune, ultimate } from '@/calculators/pid-tuning/model';
import { runCompute } from '@/core/calc/page';

const val = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const st = (o: Partial<PidState> = {}): PidState => ({ ...def.defaults(), ...structuredClone(o) }) as PidState;

describe('pid: Åström & Hägglund, Advanced PID Control (2006), example 7.1, table 7.2 (AMIGO-step)', () => {
  const p = { k: 1, tau: 1.04, theta: 0.075 };
  it('PI: K = 4.13, Ti = 0.539', () => {
    const g = tune('amigo', 'PI', p, p.theta)!;
    expect(g.kp).toBeCloseTo(4.13, 2);
    expect(g.ti).toBeCloseTo(0.539, 3);
  });
  it('PID: K = 6.44, Ti = 0.361, Td = 0.0367', () => {
    const g = tune('amigo', 'PID', p, p.theta)!;
    expect(g.kp).toBeCloseTo(6.44, 2);
    expect(g.ti).toBeCloseTo(0.361, 3);
    expect(g.td).toBeCloseTo(0.0367, 4);
  });
});

describe('pid: Skogestad (2003), table 3 case 5, g = e^(−s)/(4s+1), τc = θ', () => {
  const p = { k: 1, tau: 4, theta: 1 };
  it('Kc = 2, τI = 4; setpoint IAE 2.17; load IAE 2 (k = 1)', () => {
    const g = tune('simc', 'PI', p, 1)!;
    expect(g.kp).toBeCloseTo(2, 12);
    expect(g.ti).toBeCloseTo(4, 12);
    const sp = simulate(p, g, 'setpoint', 40);
    expect(sp.iae).toBeCloseTo(2.17, 2);
    const ld = simulate(p, g, 'load', 40);
    expect(ld.iae).toBeCloseTo(2.0, 1);
  });
});

describe('pid: Python reference values (independent script)', () => {
  const p = { k: 1, tau: 10, theta: 2 };
  it('ultimate gain and period of the defaults: Ku 8.50242, Pu 7.44152 s', () => {
    const u = ultimate(p);
    expect(u.ku).toBeCloseTo(8.50242498844502, 8);
    expect(u.pu).toBeCloseTo(7.44152272601801, 8);
  });
  it('Cohen–Coon PID of the defaults: 6.91667, 4.54795 s, 0.70175 s', () => {
    const g = tune('cc', 'PID', p, 2)!;
    expect(g.kp).toBeCloseTo(6.916666666666666, 10);
    expect(g.ti).toBeCloseTo(4.5479452054794525, 10);
    expect(g.td).toBeCloseTo(0.7017543859649122, 10);
  });
  it('ZN step PID and series conversion (Skogestad eq. 36 round trip)', () => {
    const g = tune('zn-step', 'PID', p, 2)!;
    expect(g.kp).toBeCloseTo(6, 12);
    expect(g.ti).toBe(4);
    expect(g.td).toBe(1);
    const s = toSeries(g)!; // Ti = 4 Td exactly: τI = τD = 2, Kc = 3
    expect(s.kp).toBeCloseTo(3, 12);
    expect(s.ti).toBeCloseTo(2, 12);
    const back = { kp: s.kp * (1 + s.td / s.ti), ti: s.ti + s.td, td: (s.ti * s.td) / (s.ti + s.td) };
    expect(back.kp).toBeCloseTo(6, 12);
    expect(back.ti).toBeCloseTo(4, 12);
    expect(back.td).toBeCloseTo(1, 12);
    expect(toSeries({ kp: 1, ti: 3, td: 1 })).toBeNull();
  });
});

describe('pid: step-test fit round trip', () => {
  it('model → t₂₈, t₆₃ → model', () => {
    const a = def.compute(st({ tau: 7.3, theta: 1.9 }));
    const b = def.compute(st({ modelForm: 'step', t28: val(a, 't28'), t63: val(a, 't63') }));
    expect(Math.abs(val(b, 'tau') / 7.3 - 1)).toBeLessThan(1e-9);
    expect(Math.abs(val(b, 'theta') / 1.9 - 1)).toBeLessThan(1e-9);
    expect(val(b, 'kp')).toBeCloseTo(val(a, 'kp'), 9);
  });
});

describe('pid: errors', () => {
  it('t63 not after t28', () => {
    expect(def.compute(st({ modelForm: 'step', t28: 5, t63: 5 })).error).toBe('The time to 63.2 % (5 s) must be later than the time to 28.3 % (5 s).');
  });
  it('step test with no dead time', () => {
    const r = def.compute(st({ modelForm: 'step', t28: 2, t63: 9 }));
    expect(r.error).toBe('The step test shows no dead time: the time to 28.3 % (2 s) must be more than a third of the time to 63.2 % (9 s).');
    expect(r.errorDetail!.length).toBe(3);
  });
  it('input errors from compute', () => {
    expect(def.compute(st({ k: 0 })).error).toBe('Process gain must be more than 0.');
    expect(def.compute(st({ tau: 0 })).error).toBe('Time constant must be more than 0.');
    expect(def.compute(st({ theta: 0 })).error).toBe('Dead time must be more than 0.');
    expect(def.compute(st({ k: NaN })).error).toBe('Process gain is not a number.');
  });
});

describe('pid: warnings and physics', () => {
  it('lag- and delay-dominated warnings', () => {
    expect(def.compute(st({ theta: 0.5 })).warnings.some((w) => w.includes('lag-dominated'))).toBe(true);
    expect(def.compute(st({ theta: 15 })).warnings.some((w) => w.includes('delay-dominated'))).toBe(true);
  });
  it('AMIGO has no P rule', () => {
    const r = def.compute(st({ ctrl: 'P' }));
    expect(r.ok).toBe(true);
    expect(val(r, 'kp')).toBeNull();
    expect(r.warnings.some((w) => w.includes('no rule for a P-only'))).toBe(true);
  });
  it('overshoot above the limit', () => {
    const r = def.compute(st({ osMax: 10 }));
    expect(r.warnings.some((w) => w.includes('above the 10 % limit'))).toBe(true);
    expect(r.status?.text).toBe('OVERSHOOT');
  });
  it('not settled within the horizon', () => {
    const r = def.compute(st({ tau: 1, theta: 3, rule: 'zn-step' }));
    expect(r.warnings.some((w) => w.includes('does not settle'))).toBe(true);
  });
  it('unstable: ZN ultimate PID on θ/τ = 30', () => {
    const r = def.compute(st({ tau: 1, theta: 30, rule: 'zn-ult' }));
    expect(r.warnings.some((w) => w.includes('unstable'))).toBe(true);
    expect(r.status?.text).toBe('UNSTABLE');
  });
  it('P-only offset: settles at K·Kp/(1 + K·Kp)', () => {
    const p = { k: 2, tau: 5, theta: 1 };
    const sim = simulate(p, { kp: 1, ti: Infinity, td: 0 }, 'setpoint', 60);
    expect(sim.y[sim.y.length - 1]).toBeCloseTo(2 / 3, 4);
    expect(sim.settling).not.toBeNull();
  });
  it('SIMC: larger τc gives less overshoot and a lower gain', () => {
    const a = def.compute(st({ rule: 'simc', ctrl: 'PI', tauC: 1 }));
    const b = def.compute(st({ rule: 'simc', ctrl: 'PI', tauC: 6 }));
    expect(val(b, 'kp')).toBeLessThan(val(a, 'kp'));
    expect(val(b, 'overshoot')).toBeLessThanOrEqual(val(a, 'overshoot'));
  });
});

describe('pid: review regressions (0.1.1)', () => {
  it('ZN step-response PI uses the 1942 integral time θ/0.3', () => {
    expect(tune('zn-step', 'PI', { k: 1, tau: 10, theta: 2 }, 2)!.ti).toBeCloseTo(2 / 0.3, 12);
  });
  it('a slow SIMC (τ 10 s, θ 0.5 s, τc 10 s) is simulated long enough: settles, IAE = τc + θ', () => {
    const r = def.compute(st({ tau: 10, theta: 0.5, tauC: 10, ctrl: 'PI', rule: 'simc' }));
    expect(val(r, 'settling')).not.toBeNull();
    expect(val(r, 'iae')).toBeCloseTo(10.5, 1);
    expect(r.warnings.some((w) => w.includes('does not settle'))).toBe(false);
  });
  it('P-only IAE excludes the offset (does not grow with the horizon)', () => {
    const p = { k: 1, tau: 10, theta: 2 };
    const g = { kp: 2, ti: Infinity, td: 0 };
    expect(simulate(p, g, 'setpoint', 60).iae).toBeCloseTo(simulate(p, g, 'setpoint', 120).iae, 2);
  });
  it('P-only limit line sits about the final value', () => {
    const r = def.compute(st({ ctrl: 'P', rule: 'simc', osMax: 20 }));
    const fin = 1 / (1 + 1 / val(r, 'kp')); // K·Kp/(1 + K·Kp) with K = 1
    expect(r.graphs[0].hlines![0].value).toBeCloseTo(fin * 1.2, 9);
  });
  it('extreme θ/τ = 1e-18: the plant still moves (1 − a via expm1)', () => {
    const sim = simulate({ k: 1, tau: 1e9, theta: 1e-9 }, { kp: 1, ti: Infinity, td: 0 }, 'setpoint', 1e-7);
    expect(sim.y[sim.y.length - 1]).toBeGreaterThan(0);
  });
  it('load step enters ahead of the dead time (as drawn): nothing moves before θ', () => {
    const sim = simulate({ k: 1, tau: 4, theta: 1 }, { kp: 2, ti: 4, td: 0 }, 'load', 40);
    const before = sim.y.filter((_, i) => sim.t[i] < 0.99);
    expect(Math.max(...before.map(Math.abs))).toBe(0);
    expect(Math.max(...sim.y)).toBeGreaterThan(0.1);
  });
});

describe('pid: examples and speed', () => {
  it('first example equals the defaults; all compute well under 50 ms', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    // Warm up first: under a full parallel test run the first (cold) simulation can take longer than 50 ms.
    for (const ex of def.examples!) def.compute(st(ex.state));
    for (const ex of def.examples!) {
      const t0 = performance.now();
      const r = def.compute(st(ex.state));
      expect(performance.now() - t0).toBeLessThan(50);
      expect(r.ok, ex.id).toBe(true);
    }
  });
});

describe('pid: fuzz through runCompute', () => {
  it('300+ random states', () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let n = 0; n < 320; n++) {
      const tau = lu(1e-9, 1e9);
      const s = st({ modelForm: n % 4 === 0 ? 'step' : 'direct', k: lu(1e-9, 1e9), tau, theta: lu(1e-9, 1e9), t28: lu(1e-9, 1e9), t63: lu(1e-9, 1e9), ctrl: (['P', 'PI', 'PID'] as const)[n % 3], rule: (['zn-step', 'zn-ult', 'cc', 'simc', 'amigo'] as const)[n % 5], tauC: rnd() < 0.5 ? null : lu(1e-9, 1e9), test: rnd() < 0.5 ? 'setpoint' : 'load', osMax: 200 * rnd() });
      const r = runCompute(def as any, s);
      const txt = JSON.stringify([r.results.map((x) => x.display), r.tables.map((t) => t.display), r.warnings, r.notes, r.summary, r.error ?? '']);
      expect(txt).not.toMatch(/NaN|undefined|Infinity|\[object/);
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      for (const g of r.graphs) for (const se of g.series ?? []) expect(se.y.every(Number.isFinite)).toBe(true);
      if (!r.ok) expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });
});
