import { describe, expect, it } from 'vitest';
import { def, type XfState } from '@/calculators/transformer-turns-ratio/def';
import { bPeak, operate } from '@/calculators/transformer-turns-ratio/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<XfState>) => def.compute({ ...def.defaults(), ...p });

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
  for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
}

describe('transformer — equations', () => {
  it('Fitzgerald, Kingsley & Umans, Electric Machinery 6e Ex. 2.6: 50 kVA 2400:240 V via a 0.30 + j1.60 Ω feeder, rated current at 0.8 PF lag → V_B ≈ 233 V', () => {
    const r = run(def.examples!.find((e) => e.id === 'fitzgerald-2-6')!.state);
    expect(res(r, 'v2')).toBeCloseTo(232.8320766887263, 9); // Python (bisection on |V₂′|)
    expect(Math.abs(res(r, 'v2') - 232.9)).toBeLessThan(0.2); // book: 2329 V referred to the high side
  });
  it('ideal ratio, current ratio and impedance reflection', () => {
    const r = run({ solveFor: 'v2', n1: 500, n2: 100, v1: 120, loadBy: 'z', zl: 8, pf: 1, windings: false, lm: null, pCore: null, core: false });
    expect(res(r, 'v2')).toBeCloseTo(24, 12);
    expect(res(r, 'z1')).toBeCloseTo(200, 12);
    expect(res(r, 'i2')).toBeCloseTo(3, 12);
    expect(res(r, 'i1')).toBeCloseTo(0.6, 12);
  });
  it('Faraday: V = 4.44 f N B A (sine, 2π/√2), 4 f N B A (square)', () => {
    expect(bPeak(230, 50, 1200, 6.25e-4, 'sine')).toBeCloseTo(230 / ((2 * Math.PI) / Math.SQRT2 / 1) / 50 / 1200 / 6.25e-4, 12);
    expect(bPeak(24, 100e3, 4, 76e-6, 'square')).toBeCloseTo(24 / (4 * 100e3 * 4 * 76e-6), 12);
  });
  it('Python reference: default N₂ for 12 V at 4 A through R₁ = 50 Ω, R₂ = 0.15 Ω', () => {
    expect(res(run({}), 'n2')).toBeCloseTo(69.21368013379703, 9);
  });
  it('regulation: lagging load worst, leading load can rise above no-load', () => {
    const w = { r1: 1, x1: 5, r2: 0.01, x2: 0.05 };
    const lag = operate(240, 10, w, { kind: 'i', i: 10, phi: Math.acos(0.8) });
    const lead = operate(240, 10, w, { kind: 'i', i: 10, phi: -Math.acos(0.8) });
    expect(lag.v2).toBeLessThan(24);
    expect(lead.v2).toBeGreaterThan(24);
  });
});

describe('transformer — solve round trips', () => {
  const st: Partial<XfState> = { n1: 1200, n2: 70, v1: 230, v2At: 'load', loadBy: 'i', i2: 4, pf: 0.8, pfSide: 'lag' };
  const v2 = res(run({ ...st, solveFor: 'v2' }), 'v2');
  for (const k of ['v1', 'n1', 'n2'] as const) {
    it(`${k} for the loaded V₂ → forward reproduces it`, () => {
      const r = run({ ...st, solveFor: k, v2, [k]: 1 });
      expect(r.ok, r.error).toBe(true);
      expect(res(r, k) / (st[k] as number)).toBeCloseTo(1, 9);
      expect(res(run({ ...st, solveFor: 'v2', [k]: res(r, k) }), 'v2') / v2).toBeCloseTo(1, 10);
    });
  }
  it('n2z: impedance match 5 kΩ : 8 Ω needs 25 : 1', () => {
    const r = run(def.examples!.find((e) => e.id === 'audio-match')!.state);
    expect(res(r, 'n2')).toBeCloseTo(80, 10);
    expect(res(r, 'ratio')).toBeCloseTo(25, 12);
  });
});

describe('transformer — errors (exact messages)', () => {
  const cases: [Partial<XfState>, string][] = [
    [{ r1: -1 }, 'Winding resistance and leakage reactance cannot be negative.'],
    [{ pf: 1.5 }, 'Load power factor must be between 0 and 1.'],
    [{ loadBy: 'z', zl: 0, solveFor: 'v2' }, 'Load impedance must be more than 0.'],
    [{ solveFor: 'v2', n1: 0 }, 'Primary turns must be more than 0.'],
    [{ solveFor: 'n2', v2: 200 }, 'No secondary turns count gives 200 V at this load: the most the windings can deliver is 65.36 V.'],
    [{ solveFor: 'v2', i2: 100 }, 'The load current (100 A) is more than the windings can deliver at this voltage (at most 41.7 A into a short circuit).'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ ae: 0 }, 'Core area and allowed peak flux must be more than 0.'],
  ];
  for (const [st, msg] of cases)
    it(msg, () => {
      const r = run(st);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
});

describe('transformer — warnings', () => {
  it('saturation and heavy regulation', () => {
    const sat = run({ solveFor: 'v2', n1: 600, n2: 35 });
    expect(sat.status?.text).toBe('SATURATES');
    expect(sat.warnings.some((w) => w.startsWith('The peak flux (2.76 T) is above the allowed 1.4 T'))).toBe(true);
    expect(run({ solveFor: 'v2', r1: 300 }).warnings.some((w) => w.startsWith('The secondary sags 53.0 %'))).toBe(true);
    expect(run({}).status?.text).toBe('FLUX OK');
  });
});

describe('transformer — examples and fuzz', () => {
  it('every example computes cleanly; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...e.state });
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      clean(r);
    }
  });
  it('400 random states through runCompute: no throw, finite, failures explained, recompute stable', () => {
    let seed = 99;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * rnd());
    const solves = ['v2', 'v1', 'n1', 'n2', 'n2z'] as const;
    const loads = ['none', 'i', 'z'] as const;
    let ok = 0;
    for (let n = 0; n < 400; n++) {
      const st: XfState = {
        ...def.defaults(),
        solveFor: solves[n % 5], n1: lg(-2, 7), n2: lg(-2, 7), v1: lg(-6, 7), v2: lg(-6, 7), v2At: rnd() < 0.5 ? 'open' : 'load', loadBy: loads[Math.floor(n / 5) % 3],
        i2: rnd() < 0.05 ? 0 : lg(-6, 6), zl: lg(-6, 9), pf: rnd(), pfSide: rnd() < 0.5 ? 'lag' : 'lead', z1: lg(-6, 12), windings: rnd() < 0.7,
        r1: lg(-3, 6), x1: rnd() < 0.3 ? 0 : lg(-3, 6), r2: lg(-3, 6), x2: lg(-3, 6), f: lg(-3, 9), lm: rnd() < 0.5 ? null : lg(-9, 6), pCore: rnd() < 0.5 ? null : lg(-3, 8),
        core: rnd() < 0.5, ae: lg(-10, 1), bmax: lg(-4, 0.4), wave: rnd() < 0.5 ? 'sine' : 'square',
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
      for (const x of r.results) if (typeof x.value === 'number' && x.value !== 0) expect(res(r2, x.key) / x.value, x.key).toBeCloseTo(1, 5);
    }
    expect(ok).toBeGreaterThan(120);
  });
});

describe('transformer — review regressions', () => {
  const loadSel = def.fields.flatMap((f) => (f.kind === 'section' ? f.fields : [f])).find((f) => f.kind === 'select' && f.key === 'loadBy') as { apply: (v: string, s: unknown, r: unknown) => void };
  const switchLoad = (st: XfState, v: XfState['loadBy']) => {
    st.loadBy = v;
    loadSel.apply(v, st, st);
    return runCompute(def, st);
  };
  it('default → None → Current returns I₂ = 4 A and N₂ = 69.21 (used to give 3.652 A, 68.58)', () => {
    const st = def.defaults();
    runCompute(def, st);
    switchLoad(st, 'none');
    const r = switchLoad(st, 'i');
    expect(st.i2).toBe(4);
    expect(res(r, 'n2')).toBeCloseTo(69.21368013379703, 9);
  });
  it('Current → Impedance → Current keeps the operating point', () => {
    const st = def.defaults();
    const r0 = runCompute(def, st);
    switchLoad(st, 'z');
    const r = switchLoad(st, 'i');
    expect(st.i2).toBeCloseTo(4, 10);
    expect(res(r, 'n2')).toBeCloseTo(res(r0, 'n2'), 9);
  });
  it('the unreachable-target message reports the true peak of V₂(N₂)', () => {
    const r = run({ solveFor: 'n2', v2: 200 });
    const vPeak = Number(/deliver is ([\d.]+) V/.exec(r.error!)![1]);
    let best = 0;
    for (let k = 0; k <= 20000; k++) {
      const n2 = 10 ** (1 + (2 * k) / 20000);
      const v = res(run({ solveFor: 'v2', n2 }), 'v2');
      if (v > best) best = v;
    }
    expect(vPeak / best).toBeCloseTo(1, 3);
  });
  it('a target below what the turns range reaches says so (not “the most … is”)', () => {
    expect(run({ solveFor: 'n2', v2: 1e-6 }).error).toMatch(/^No secondary turns count within this page’s range gives 1 µV: the lowest it reaches is/);
  });
});
