import { describe, expect, it } from 'vitest';
import { def, type GpState } from '@/calculators/ground-plane-impedance/def';
import { MU0, groverTape, kRatio, slotInductance, slotLprime, slotResonance, slotZ, spreadFactor, stripInductance, surfaceZ, traceReturnL } from '@/calculators/ground-plane-impedance/model';
import type { CalcReport } from '@/core/calc/types';
import { abs } from '@/core/math/complex';
import { fuzz } from './fuzz-gen3';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<GpState>) => def.compute({ ...def.defaults(), ...p });

describe('ground-plane impedance — references', () => {
  it('matches the Python re-implementation (tanh-sinh double integrals, cmath coth, K by quadrature)', () => {
    expect(stripInductance(0.02, 0.005) / 1.0640715028634026e-8).toBeCloseTo(1, 6);
    const t = traceReturnL(0.05, 0.02, 0.2e-3);
    expect((t.lp - t.m) / 5.996075182376626e-10).toBeCloseTo(1, 4);
    expect(slotLprime(0.5e-3, 10e-3) / 3.8706473722906053e-7).toBeCloseTo(1, 10);
    expect(res(run({ mode: 'slot', slotModel: 'line' }), 'L') / 2.58043158152707e-9).toBeCloseTo(1, 10);
    expect(res(run({}), 'rac') / 0.005202747073853394).toBeCloseTo(1, 10);
  });
  it('Grover’s thin-tape formula (Inductance Calculations, 1946) is the ℓ ≫ w limit of the exact strip inductance', () => {
    for (const [l, w] of [[0.1, 1e-4], [0.1, 1e-3], [1, 5e-3]]) expect(stripInductance(l, w) / groverTape(l, w)).toBeCloseTo(1, 3);
    // the classic rule: a 1 mm-wide, 100 mm long thin strip is about 1.16 nH/cm
    expect(stripInductance(0.1, 1e-3)).toBeCloseTo(1.16e-7, 9);
  });
  it('surface impedance: 1/(σt) at DC, (1+j)/(σδ) when thick; both faces = half thickness in parallel', () => {
    expect(surfaceZ(0, 5.8e7, 35e-6).re).toBeCloseTo(1 / (5.8e7 * 35e-6), 12);
    expect(surfaceZ(1, 5.8e7, 35e-6).re).toBeCloseTo(1 / (5.8e7 * 35e-6), 9);
    const f = 10e9;
    const d = 1 / Math.sqrt(Math.PI * f * MU0 * 5.8e7);
    const z = surfaceZ(f, 5.8e7, 35e-6);
    expect(z.re * 5.8e7 * d).toBeCloseTo(1, 6);
    expect(z.im * 5.8e7 * d).toBeCloseTo(1, 6);
    expect(surfaceZ(f, 5.8e7, 35e-6, 'both').re).toBeCloseTo(z.re / 2, 9);
  });
  it('Ott’s return-current spread: R′ → R_s/(2πh) for a wide plane, R_s/w for a narrow strip', () => {
    expect(spreadFactor(1, 1e-4) * 2 * Math.PI * 1e-4).toBeCloseTo(1, 3);
    expect(spreadFactor(1e-5, 1) * 1e-5).toBeCloseTo(1, 6);
  });
  it('slot line: K(k)/K(k′) = 1 at k = 1/√2; low-frequency slot Z = jωL′ab/(a+b); half-wave resonance', () => {
    expect(kRatio(Math.SQRT1_2)).toBeCloseTo(1, 12);
    const g = { a: 0.01, b: 0.02, lp: 4e-7, eeff: 2.65, ends: 'closed' as const };
    expect(slotInductance(g)).toBeCloseTo((4e-7 * 0.01 * 0.02) / 0.03, 18);
    expect(abs(slotZ(g, 1e6)) / (2 * Math.PI * 1e6 * slotInductance(g))).toBeCloseTo(1, 5);
    expect(slotResonance(g)).toBeCloseTo(299792458 / Math.sqrt(2.65) / 0.06, 0);
    expect(slotInductance({ ...g, ends: 'open' })).toBeCloseTo(4e-7 * 0.01, 18);
  });
});

describe('ground-plane impedance — physics', () => {
  it('inductance falls with width and rises with length; a trace above cancels most of the plane’s inductance', () => {
    expect(res(run({ w: 10e-3 }), 'L')).toBeLessThan(res(run({}), 'L'));
    expect(res(run({ len: 40e-3 }), 'L')).toBeGreaterThan(res(run({}), 'L'));
    const tr = run({ spread: 'trace', faces: 'one', h: 0.2e-3 });
    expect(res(tr, 'L')).toBeLessThan(0.2 * res(run({}), 'L'));
    expect(res(tr, 'L')).toBeGreaterThan(0);
    // and the uniform-current limit of the trace formula (trace very high above) is the strip formula
    const far = traceReturnL(0.02, 0.005, 10);
    expect(far.lp / stripInductance(0.02, 0.005)).toBeCloseTo(1, 6);
  });
  it('ground bounce = L·ΔI/t_r; crossover where ωL = R', () => {
    const r = run({});
    expect(res(r, 'vb')).toBeCloseTo((res(r, 'L') * 0.1) / 1e-9, 12);
    const fx = res(r, 'fx');
    expect(fx).toBeGreaterThan(1e3);
    expect(fx).toBeLessThan(1e6);
  });
});

describe('ground-plane impedance — solve round trips', () => {
  it('width, length, slot length, edge time and current step reproduce the target bounce', () => {
    const cases: [Partial<GpState>, keyof GpState][] = [
      [{ solveFor: 'w', vb: 0.3 }, 'w'],
      [{ solveFor: 'w', vb: 0.05, spread: 'trace', faces: 'one', len: 50e-3, h: 0.2e-3 }, 'w'],
      [{ solveFor: 'len', vb: 0.3 }, 'len'],
      [{ solveFor: 'slen', mode: 'slot', slotModel: 'line', vb: 0.2 }, 'slen'],
      [{ solveFor: 'tr', vb: 0.2 }, 'tr'],
      [{ solveFor: 'di', vb: 0.2, mode: 'slot' }, 'di'],
    ];
    for (const [p, k] of cases) {
      const r = run(p);
      expect(r.ok, `${k} ${r.error}`).toBe(true);
      const back = run({ ...p, solveFor: 'vb', [k]: res(r, k) });
      expect(res(back, 'vb') / (p.vb as number)).toBeCloseTo(1, 8);
    }
  });
  it('switching the geometry or the slot ends leaves a solve that no longer applies', () => {
    const fs = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [x]));
    const mode = fs.find((x) => x.kind === 'select' && x.key === 'mode');
    const st = { ...def.defaults(), solveFor: 'w' } as GpState;
    if (mode && mode.kind === 'select') mode.apply!('slot', st, st);
    expect(st.solveFor).toBe('vb');
    const ends = fs.find((x) => x.kind === 'select' && x.key === 'ends');
    const s2 = { ...def.defaults(), mode: 'slot', solveFor: 'slen' } as GpState;
    if (ends && ends.kind === 'select') ends.apply!('open', s2, s2);
    expect(s2.solveFor).toBe('vb');
  });
});

describe('ground-plane impedance — warnings and notes', () => {
  it('large bounce, slot detour, near resonance, wide plane under a trace, wider than long', () => {
    expect(run({}).warnings.some((w) => w.includes('noise margin'))).toBe(true);
    expect(run({ mode: 'slot' }).warnings.some((w) => w.includes('detours'))).toBe(true);
    expect(run({ mode: 'slot', f: 2.5e9 }).warnings.some((w) => w.includes('resonance'))).toBe(true);
    expect(run({ spread: 'trace', h: 0.1e-3, w: 20e-3 }).notes.some((n) => n.includes('±3h'))).toBe(true);
    expect(run({ w: 40e-3 }).notes.some((n) => n.includes('wider than it is long'))).toBe(true);
    expect(run({ di: 0.02 }).warnings).toEqual([]);
  });
});

describe('ground-plane impedance — errors (style guide §5b)', () => {
  const err = (p: Partial<GpState>) => {
    const r = run(p);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  const S = { mode: 'slot' as const };
  it('every failure path has its short message', () => {
    expect(err({ len: NaN })).toBe('Strip length is not a number.');
    expect(err({ len: 0 })).toBe('Strip length must be more than 0.');
    expect(err({ w: 0 })).toBe('Strip width must be more than 0.');
    expect(err({ t: 0 })).toBe('Copper thickness must be more than 0.');
    expect(err({ sigma: 0 })).toBe('Conductivity must be more than 0.');
    expect(err({ spread: 'trace', h: 0 })).toBe('Trace height must be more than 0.');
    expect(err({ ...S, slen: 0 })).toBe('Slot length must be more than 0.');
    expect(err({ ...S, dEnd: 0 })).toBe('Distance to the slot end must be more than 0.');
    expect(err({ ...S, g: 0 })).toBe('Slot width must be more than 0.');
    expect(err({ ...S, we: 0 })).toBe('Copper beside the slot must be more than 0.');
    expect(err({ ...S, eeff: 0.5 })).toBe('The slot permittivity must be 1 or more.');
    expect(err({ di: 0 })).toBe('Current step must be more than 0.');
    expect(err({ tr: 0 })).toBe('Edge time must be more than 0.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ solveFor: 'tr', vb: 0 })).toBe('Ground bounce must be more than 0.');
    expect(err({ ...S, dEnd: 40e-3 })).toBe('The distance from the crossing to the slot end (40 mm) must be less than the slot length (30 mm).');
    expect(err({ solveFor: 'w', vb: 100 })).toBe('Even a 10 µm wide strip keeps the ground bounce below the target (100 V).');
    expect(err({ solveFor: 'w', vb: 1e-3 })).toBe('Even a 1 m wide strip gives more ground bounce than the target (1 mV).');
    expect(err({ solveFor: 'len', vb: 1e4 })).toBe('Even a 10 m long strip keeps the ground bounce below the target (10 kV).');
    expect(err({ solveFor: 'len', vb: 1e-6 })).toBe('Even a 0.1 mm long strip gives more ground bounce than the target (1 µV).');
    expect(err({ ...S, solveFor: 'slen', ends: 'open' })).toBe('A slot that runs off the plane forces the return current round its closed end, so its length past the crossing does not change the inductance.');
    expect(err({ ...S, solveFor: 'slen', slotModel: 'line', vb: 10 })).toBe('The ground bounce stays below the target (10 V) for any slot up to 10 m long.');
    expect(err({ ...S, solveFor: 'slen', vb: 0.2 })).toBe('Even a slot just longer than the crossing distance (10 mm) gives more ground bounce than the target (200 mV).');
    expect(err({ ...S, solveFor: 'di', slotModel: 'hhm', slen: 0.8e-3, dEnd: 0.2e-3, g: 1e-3 })).toBe('This return path adds no inductance by the chosen estimate, so the ground bounce does not limit the edge time or the current.');
    expect(err({ solveFor: 'tr', vb: 1e-9 })).toBe('The edge time would have to be 1.06 s, outside 1 ps to 1 ms.');
    expect(err({ solveFor: 'di', vb: 1e8 })).toBe('The current step would have to be 9.4 MA, outside 1 µA to 10 kA.');
  });
});

describe('ground-plane impedance — examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('320 random states through runCompute', () => {
    const ok = fuzz(def, 320, 77, (st, rnd) => {
      if (rnd() < 0.6) st.dEnd = st.slen * (0.05 + 0.9 * rnd());
    });
    expect(ok).toBeGreaterThan(120);
  });
});

describe('ground-plane impedance — mode-switch review (regressions)', () => {
  it('a target exactly at the end of the width range stays bracketed (was “brent: root not bracketed”)', () => {
    const ex = def.examples!.find((e) => e.id === 'trace')!.state;
    const a = run({ ...ex, w: 1e-5 });
    const b = run({ ...ex, w: 1e-5, solveFor: 'w', vb: res(a, 'vb') });
    expect(b.ok, b.error).toBe(true);
    expect(res(b, 'w')).toBeCloseTo(1e-5, 9);
  });
  it('◎ on the slot length closes an open-ended slot', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [x])).find((x) => x.kind === 'number' && x.key === 'slen');
    const st = { ...def.defaults(), mode: 'slot', ends: 'open' } as GpState;
    if (f && f.kind === 'number') f.onSolve!(st, st);
    expect(st.ends).toBe('closed');
  });
});

describe('ground-plane impedance — review fixes (2026-11-28)', () => {
  it('Hall, Hall & McCall (2000) slot estimate 5·D·ln(D/W) nH shown beside the slot-line model; the larger sets the bounce', () => {
    // 30 mm × 0.5 mm slot: D = 15 mm = 0.5906 in → 5 × 0.5906 × ln 30 = 10.04 nH
    const r = run({ mode: 'slot' });
    expect(res(r, 'lHhm')).toBeCloseTo(5e-9 * (15 / 25.4) * Math.log(30), 15);
    expect(res(r, 'lLine')).toBeCloseTo(2.58043158152707e-9, 15);
    expect(res(r, 'L')).toBeCloseTo(res(r, 'lHhm'), 18);
    expect(r.notes.some((n) => n.includes('estimate'))).toBe(true);
    expect(res(run({ mode: 'slot', slotModel: 'line' }), 'L')).toBeCloseTo(2.58043158152707e-9, 15);
  });
  it('copper beside the slot is capped at the slot length (W_e = 1 m no longer lowers L′ without limit)', () => {
    const a = res(run({ mode: 'slot', slotModel: 'line', we: 1 }), 'lLine');
    const b = res(run({ mode: 'slot', slotModel: 'line', we: 30e-3 }), 'lLine');
    expect(a).toBeCloseTo(b, 18);
  });
  it('slot-length solve with the conservative estimate round-trips', () => {
    const r = run({ mode: 'slot', solveFor: 'slen', vb: 0.5 });
    expect(r.ok, r.error).toBe(true);
    const back = run({ mode: 'slot', slen: res(r, 'slen') });
    expect(res(back, 'vb') / 0.5).toBeCloseTo(1, 8);
  });
});
