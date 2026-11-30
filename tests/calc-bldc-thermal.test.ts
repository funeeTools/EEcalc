import { describe, expect, it } from 'vitest';
import { def, type ThermalState } from '@/calculators/bldc-thermal/def';
import { RPM } from '@/calculators/dc-motor-speed/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const run = (p: Partial<ThermalState>) => def.compute({ ...D(), ...p });

describe('BLDC thermal: maxon RE 40 catalogue (48 V windings), continuous current for 155 °C', () => {
  // [article, R Ω, I₀ A, K N·m/A, nominal speed rpm, nominal current A]; R_th1 1.9, R_th2 4.7 K/W, τ_w 41.5 s, τ_s 809 s
  const RE40: [string, number, number, number, number, number][] = [
    ['148877', 1.13, 0.0686, 0.0603, 7000, 3.17],
    ['218011', 10, 0.0166, 0.17, 2060, 1.13],
    ['218014', 36.3, 0.00776, 0.321, 781, 0.6],
  ];
  for (const [art, r25, i0, k, nN, iN] of RE40)
    it(`${art}: copper + no-load loss K·I₀·ω_N at the housing reproduces I_N = ${iN} A within 2 %`, () => {
      const out = run({ solveFor: 'iOn', r25, rth1: 1.9, rth2: 4.7, tauW: 41.5, tauS: 809, po: k * i0 * nN * RPM, ta: 25, tMax: 155, tw: 155, profile: 'cont' });
      expect(Math.abs(res(out, 'iOn') / iN - 1)).toBeLessThan(0.02);
    });
});

describe('BLDC thermal: independent Python reference (RK4, fixed-point steady state, bisection)', () => {
  it('EC 45 flat at 3.29 A, copper loss only: 98.0454 °C; I_cont for 125 °C 3.70231 A', () => {
    const r = run({ po: 0 });
    expect(res(r, 'tw')).toBeCloseTo(98.045388755, 7);
    expect(res(r, 'iCont')).toBeCloseTo(3.7023136498, 8);
  });
  it('6 A for 10 s / off 30 s: cycle peak 98.953 °C; 4.5 A from cold reaches 125 °C after 108.7 s', () => {
    expect(res(run({ po: 0, profile: 'duty', iOn: 6, tOn: 10, tOff: 30 }), 'tw')).toBeCloseTo(98.953242, 4);
    expect(res(run({ po: 0, iOn: 4.5 }), 'tLimit')).toBeCloseTo(108.7, 1);
  });
  it('defaults include the no-load loss 5.43 W at the housing (review 2026-11-30): 115.790 °C at 3.29 A, I_cont 3.4364 A (maxon 3.29 A, +4.4 %)', () => {
    const r = def.compute(D());
    expect(res(r, 'tw')).toBeCloseTo(115.7901796, 6);
    expect(res(r, 'iCont')).toBeCloseTo(3.4364471638, 8);
    expect(def.examples![0].state.po).toBe(5.43);
  });
  it('RE 40 148877 with P_o 3.03 W: 3.21564 A; without P_o 3.40771 A', () => {
    const base = { solveFor: 'iOn' as const, r25: 1.13, rth1: 1.9, rth2: 4.7, tauW: 41.5, tauS: 809, ta: 25, tMax: 155, tw: 155 };
    expect(res(run({ ...base, po: 3.03 }), 'iOn')).toBeCloseTo(3.2156442377, 8);
    expect(res(run({ ...base, po: 0 }), 'iOn')).toBeCloseTo(3.4077073233, 8);
  });
});

describe('BLDC thermal: solve round trips', () => {
  for (const p of [{}, { profile: 'duty' as const, iOn: 5, tOn: 8, iOff: 1, tOff: 20 }, { conv: 'sine' as const, po: 2, ta: 40 }]) {
    it(`current and ambient recover the state ${JSON.stringify(p)}`, () => {
      const fw = run(p);
      const tw = res(fw, 'tw');
      const i = run({ ...p, solveFor: 'iOn', tw, iOn: 1 });
      expect(res(i, 'iOn')).toBeCloseTo(p.iOn ?? 3.29, 7);
      const a = run({ ...p, solveFor: 'ta', tw, ta: 0 });
      expect(res(a, 'ta')).toBeCloseTo(p.ta ?? 25, 7);
    });
  }
});

describe('BLDC thermal: errors (§5b)', () => {
  const cases: [Partial<ThermalState>, string | RegExp][] = [
    [{ tauS: NaN }, 'Motor time constant is not a number.'],
    [{ rth1: 0 }, 'Winding–housing thermal resistance must be more than 0.'],
    [{ profile: 'duty', tOn: 0 }, 'On time must be more than 0.'],
    [{ iOn: -1 }, 'Current cannot be negative.'],
    [{ solveFor: 'iOn', tw: 20, po: 0 }, 'The winding temperature target (20.0 °C) is not above the temperature with no current (25.0 °C).'],
    [{ solveFor: 'ta', profile: 'duty', iOn: 1, iOff: 20, tw: 100 }, 'The off-time current (20 A) makes the winding run away thermally at any ambient temperature.'],
    [{ solveFor: 'iOn', profile: 'duty', iOff: 20, tw: 125 }, 'The off-time current (20 A) alone makes the winding run away thermally.'],
    [{ solveFor: 'ta', iOn: 20, tw: 100 }, 'The winding runs away thermally at 20 A at any ambient temperature.'],
    [{ solveFor: 'ta', po: 100, iOn: 3, tw: 30 }, 'Even at absolute zero ambient the winding would be above 30.0 °C at 3 A.'],
  ];
  for (const [p, msg] of cases)
    it(String(msg), () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      if (typeof msg === 'string') expect(r.error).toBe(msg);
      else expect(r.error).toMatch(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(1);
    });
});

describe('BLDC thermal: runaway and extreme heating are results (harness: duty → continuous switch)', () => {
  it('20 A continuous: status RUNAWAY, no winding temperature, a time to the limit and a capped plot', () => {
    const r = run({ iOn: 20 });
    expect(r.ok).toBe(true);
    expect(r.status?.text).toBe('RUNAWAY');
    expect(r.results.find((x) => x.key === 'tw')!.value).toBeNull();
    expect(res(r, 'tLimit')).toBeGreaterThan(0);
    expect(Math.max(...r.graphs[0].series![0].y)).toBeLessThan(1e4);
  });
  it('6.9 A continuous settles far above any insulation class: shown with a warning', () => {
    const r = run({ iOn: 6.9 });
    expect(r.ok).toBe(true);
    expect(res(r, 'tw')).toBeGreaterThan(400);
    expect(r.warnings.some((w) => w.includes('far beyond any insulation class'))).toBe(true);
  });
});

describe('BLDC thermal: review regressions (2026-11-30)', () => {
  it('runaway explanations: W/K wording, and advice that fits the current that causes it', () => {
    const on = JSON.stringify(run({ solveFor: 'ta', iOn: 20, tw: 100 }).errorDetail);
    expect(on).toContain('dP/dT, in W/K');
    expect(on).toContain('Lower the current or cool the housing');
    const off = JSON.stringify(run({ solveFor: 'ta', profile: 'duty', iOn: 1, iOff: 20, tw: 100 }).errorDetail);
    expect(off).toContain('Lower the off-time (holding) current');
    expect(off).not.toContain('shorten the on time');
  });
});

describe('BLDC thermal: physics and warnings', () => {
  it('too hot, close to the limit, cycle swing, no continuous rating, ambient above the limit', () => {
    const hot = run({ iOn: 4.5 });
    expect(hot.status?.text).toBe('TOO HOT');
    expect(hot.warnings[0]).toMatch(/above its 125\.0 °C limit/);
    expect(run({ iOn: 3.6, po: 0 }).warnings.some((w) => w.includes('within 10 K'))).toBe(true);
    expect(run({ profile: 'duty', iOn: 6, tOn: 10, tOff: 30 }).notes.some((n) => n.includes('rms-current estimate'))).toBe(true);
    const amb = run({ ta: 130, iOn: 0.1 });
    expect(amb.warnings.some((w) => w.includes('cannot run continuously'))).toBe(true);
    expect(amb.warnings.some((w) => w.includes('ambient is above'))).toBe(true);
  });
  it('no current: winding at T_A + R_th2·P_o; below the limit the time to it is "never"', () => {
    const r = run({ iOn: 0, po: 4 });
    expect(res(r, 'tw')).toBeCloseTo(25 + 2.55 * 4, 9);
    expect(r.results.find((x) => x.key === 'tLimit')!.display).toBe('never');
  });
  it('very short cycles approach the steady state at the rms current; zero off time equals continuous', () => {
    const fast = run({ profile: 'duty', iOn: 4, tOn: 0.05, iOff: 0, tOff: 0.05 });
    expect(res(fast, 'tw')).toBeCloseTo(res(run({ iOn: 4 / Math.SQRT2 }), 'tw'), 1);
    expect(res(run({ profile: 'duty', tOff: 0 }), 'tw')).toBeCloseTo(res(run({}), 'tw'), 12);
  });
  it('sinusoidal current heats 1.5 × as much; temperature rises with current', () => {
    const b = run({ iOn: 2 });
    const s = run({ iOn: 2, conv: 'sine' });
    expect(res(s, 'pCu') / res(b, 'pCu')).toBeGreaterThan(1.5);
    expect(res(run({ iOn: 3 }), 'tw')).toBeGreaterThan(res(run({ iOn: 2 }), 'tw'));
  });
});

describe('BLDC thermal: examples', () => {
  it('the first example equals the defaults; every example computes in under 50 ms', () => {
    expect({ ...D(), ...def.examples![0].state }).toEqual(D());
    for (const ex of def.examples!) {
      const t = performance.now();
      const r = run(ex.state);
      expect(performance.now() - t).toBeLessThan(50);
      expect(r.ok, ex.id).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${ex.id} ${g.id}`).toBe(true);
    }
  });
});

describe('BLDC thermal: fuzz through runCompute', () => {
  it('300+ random states never throw, stay finite and explain every failure', () => {
    let seed = 4242;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const lg = (a: number, b: number) => 10 ** (Math.log10(a) + rnd() * (Math.log10(b) - Math.log10(a)));
    let ok = 0;
    for (let i = 0; i < 350; i++) {
      const st: any = {
        ...D(), solveFor: pick(['tw', 'iOn', 'ta']), conv: pick(['block', 'sine']), profile: pick(['cont', 'duty']),
        r25: lg(1e-5, 1e5), rth1: lg(1e-4, 1e4), rth2: lg(1e-4, 1e4), tauW: lg(1e-3, 1e6), tauS: lg(1e-3, 1e7), po: rnd() < 0.5 ? 0 : lg(1e-3, 1e3),
        ta: -60 + rnd() * 260, tMax: rnd() * 400, iOn: rnd() < 0.1 ? 0 : lg(1e-3, 1e4), tOn: lg(1e-3, 1e6), iOff: rnd() < 0.5 ? 0 : lg(1e-3, 1e4), tOff: rnd() < 0.1 ? 0 : lg(1e-3, 1e6), tw: -60 + rnd() * 460,
      };
      if (rnd() < 0.5) Object.assign(st, { r25: lg(0.05, 5), rth1: lg(0.5, 10), rth2: lg(1, 10), tauW: lg(5, 100), tauS: lg(50, 2000), iOn: lg(0.1, 5), tOn: lg(0.1, 100), tOff: lg(0.1, 100), ta: rnd() * 60, tMax: 100 + rnd() * 80, tw: 60 + rnd() * 100 });
      const t = performance.now();
      const r = runCompute(def as any, st);
      expect(performance.now() - t, JSON.stringify(st)).toBeLessThan(200);
      if (r.ok) ok++;
      const txt = JSON.stringify([r.results.map((x) => [x.display, x.note]), r.warnings, r.notes, r.summary, r.error]);
      expect(txt, JSON.stringify(st)).not.toMatch(/NaN|undefined|Infinity/);
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${x.key} ${JSON.stringify(st)}`).toBe(true);
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
    }
    expect(ok).toBeGreaterThan(100);
  });
});
