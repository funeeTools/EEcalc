import { describe, expect, it } from 'vitest';
import { def, type HallState } from '@/calculators/hall-effect-sensor/def';
import { bBlock, bCylinder, gapFor } from '@/calculators/hall-effect-sensor/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<HallState>) => def.compute({ ...def.defaults(), ...p });
const val = (r: CalcReport, k: string) => {
  const x = r.results.find((y) => y.key === k);
  return (x ? x.value : (r.details as Record<string, unknown>)?.[k]) as number;
};
const rel = (a: number, b: number) => Math.abs(a / b - 1);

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

describe('Hall: published examples', () => {
  it('TI DRV5055 data sheet (SBAS640C §6.3.2): A3 at 3.3 V, 50 °C, 67 mT → 2685 mV', () => {
    const r = def.compute({ ...def.defaults(), ...def.examples!.find((e) => e.id === 'drv5055-ds')!.state } as HallState);
    expect(r.ok).toBe(true);
    expect(Math.abs(val(r, 'vout') - 2.68515)).toBeLessThan(1e-9);
  });
  it('cylinder limits: B → B_r·L/√(R²+L²)/2 at the face; long magnet → B_r/2; far field ∝ 1/z³', () => {
    expect(bCylinder(1, 1, 1, 0)).toBeCloseTo(0.5 / Math.SQRT2, 12);
    expect(bCylinder(1, 1, 1e6, 0)).toBeCloseTo(0.5, 6);
    // dipole limit: B = μ0 m/(2π z³), m = B_r/μ0 · πR²L → B = B_r R² L /(2 z³)
    expect(rel(bCylinder(1, 1e-3, 1e-3, 1), (1e-6 * 1e-3) / 2 / 1.0005 ** 3)).toBeLessThan(1e-5); // dipole at the magnet centre
  });
  it('block limits: an infinite slab face gives B_r/2 and the far field matches the dipole B_r·abL/(2π z³)', () => {
    expect(bBlock(1, 2, 2, 1e9, 0)).toBeCloseTo(0.5, 6); // infinite slab face: half of B_r
    expect(rel(bBlock(1, 1e-3, 2e-3, 3e-3, 1), (1e-3 * 2e-3 * 3e-3) / (2 * Math.PI) / 1.0015 ** 3)).toBeLessThan(1e-5);
  });
});

describe('Hall: independent Python reference (numerical integration of the pole-face charge)', () => {
  it('Ø6 × 3 mm N42 at 25 °C, z = 5.5 mm: 41.4107 mT (the defaults)', () => {
    expect(rel(val(run({}), 'b'), 0.04141068294687625)).toBeLessThan(1e-7);
  });
  it('10 × 10 × 5 mm N35 block at 25 °C, z = 5 mm: 119.290 mT', () => {
    expect(rel(bBlock(1.17 * (1 - 0.0012 * 5), 10e-3, 10e-3, 5e-3, 5e-3), 0.11928970768897845)).toBeLessThan(1e-7);
  });
  it('Ø4 × 2 mm N35 at z = 0.28 mm: 356.518 mT; 20 × 5 × 3 mm Sm₂Co₁₇ block at 2 mm: 156.883 mT', () => {
    expect(rel(bCylinder(1.17 * (1 - 0.0012 * 5), 2e-3, 2e-3, 0.28e-3), 0.35651807142520564)).toBeLessThan(1e-7);
    expect(rel(bBlock(1.07, 20e-3, 5e-3, 3e-3, 2e-3), 0.1568831755966784)).toBeLessThan(1e-7);
  });
});

describe('Hall: solve round trips', () => {
  const rnd = rng(11);
  for (let i = 0; i < 12; i++) {
    const shape = i % 2 ? 'block' : 'cyl';
    const base: Partial<HallState> = { shape, dia: 3e-3 + 10e-3 * rnd(), wa: 3e-3 + 10e-3 * rnd(), depthB: 3e-3 + 10e-3 * rnd(), len: 1e-3 + 5e-3 * rnd(), gap: 2e-3 + 8e-3 * rnd(), temp: 60 * rnd(), pole: i % 3 ? 'S' : 'N' };
    it(`case ${i}: gap → B → gap and gap → V_out → gap`, () => {
      const f = run(base);
      expect(f.ok).toBe(true);
      const b = val(f, 'b');
      const v = val(f, 'vout');
      const g1 = run({ ...base, solveFor: 'gapB', b, gap: 1e-3 });
      expect(g1.ok, g1.error).toBe(true);
      expect(rel(val(g1, 'gap'), base.gap!)).toBeLessThan(1e-6);
      if (v > 0.2 + 1e-6 && v < 4.8 - 1e-6) {
        const g2 = run({ ...base, solveFor: 'gapV', vout: v, gap: 1e-3 });
        expect(g2.ok, g2.error).toBe(true);
        expect(rel(val(g2, 'gap'), base.gap!)).toBeLessThan(1e-6);
      }
    });
  }
  it('field given directly: V_out → B → V_out', () => {
    const f = run({ shape: 'none', b: 0.03 });
    const r = run({ shape: 'none', solveFor: 'gapV', vout: val(f, 'vout') });
    expect(rel(val(r, 'b'), 0.03)).toBeLessThan(1e-9);
  });
  it('switch: the operate distance gives exactly B_OP', () => {
    const r = run(def.examples!.find((e) => e.id === 'switch')!.state);
    const op = val(r, 'opGap');
    const b = run({ ...def.examples!.find((e) => e.id === 'switch')!.state, gap: op });
    expect(rel(val(b, 'b'), 6.9e-3)).toBeLessThan(1e-6);
  });
});

describe('Hall: physics sanity', () => {
  it('field falls monotonically with the gap; a north pole gives the mirror image', () => {
    const b1 = val(run({ gap: 2e-3 }), 'b');
    const b2 = val(run({ gap: 4e-3 }), 'b');
    expect(b1).toBeGreaterThan(b2);
    expect(val(run({ pole: 'N' }), 'b')).toBeCloseTo(-val(run({}), 'b'), 12);
  });
  it('ratiometric: V_Q and S scale with the supply; a non-ratiometric part ignores it', () => {
    const r = run({ shape: 'none', b: 0.02, vcc: 4.5 });
    expect(val(r, 'vout')).toBeCloseTo((2.5 + 0.025 * 1000 * 0.02 * 1.0) * 0.9, 9);
    const n = run({ shape: 'none', b: 0.005, ...{ part: 'drv5053va', sens: -90, vq: 1.02, vl: 0.2, vh: 1.8, vnom: 3.3, ratio: false, stc: 0 }, vcc: 3.0 });
    expect(val(n, 'vout')).toBeCloseTo(1.02 - 0.45, 9);
  });
  it('NdFeB tempco and the +0.12 %/°C sensor tempco cancel to first order', () => {
    const a = val(run({ temp: 25 }), 'vout');
    const b = val(run({ temp: 85 }), 'vout');
    expect(Math.abs(a - b)).toBeLessThan(0.01);
  });
  it('Hall plate: V_H = IB/(nqt)', () => {
    const r = run({ ...def.examples!.find((e) => e.id === 'plate')!.state, shape: 'none', b: 0.01 });
    expect(rel(val(r, 'vh'), (1e-3 * 0.01) / (1e22 * 1.602176634e-19 * 10e-6))).toBeLessThan(1e-12);
  });
  it('gapFor returns null for unreachable targets', () => {
    expect(gapFor({ shape: 'cyl', br: 1, a: 1e-3, b: 0, len: 1e-3 }, 2)).toBeNull();
    expect(gapFor({ shape: 'cyl', br: 1, a: 1e-3, b: 0, len: 1e-3 }, -1)).toBeNull();
  });
});

describe('Hall: errors (exact messages)', () => {
  it('target field stronger than touching', () => expect(run({ solveFor: 'gapB', b: 1 }).error).toBe('The target field (1 T) is stronger than the field with the magnet touching the package (378 mT).'));
  it('target field of the wrong sign', () => expect(run({ solveFor: 'gapB', b: -0.01 }).error).toBe('The target field (−10 mT) has the wrong sign for the south pole facing the sensor.'));
  it('target output needs the wrong sign', () => expect(run({ solveFor: 'gapV', vout: 2 }).error).toBe('The target output (2 V) needs a field of −20 mT, the wrong sign for the south pole facing the sensor.'));
  it('target output outside the linear range', () => expect(run({ solveFor: 'gapV', vout: 4.9 }).error).toBe('The target output (4.9 V) is outside the linear output range (200 mV to 4.8 V).'));
  it('target field too weak (beyond 1 m)', () => expect(run({ solveFor: 'gapB', b: 1e-9 }).error).toBe('The target field (1 nT) is so weak it is only reached more than 1 m from the magnet.'));
  it('switch release above operate', () => expect(run({ kind: 'switch', bop: 3e-3, brp: 4e-3 }).error).toBe('The release point (4 mT) must be below the operate point (3 mT).'));
  it('switch operate point not positive', () => expect(run({ kind: 'switch', bop: -3e-3, brp: -4e-3 }).error).toBe('The operate point (−3 mT) must be more than 0.'));
  it('empty linear range', () => expect(run({ vl: 3, vh: 2 }).error).toBe('The linear output range is empty: its low end (3 V) is not below its high end (2 V).'));
  it('zero sensitivity', () => expect(run({ sens: 0 }).error).toBe('Sensitivity cannot be 0.'));
  it('remanence through zero at temperature', () => expect(run({ alpha: -1, temp: 200 }).error).toBe('At 200 °C the magnet’s remanence falls to zero with this tempco (-1 %/°C).'));
  it('sensitivity tempco through zero', () => expect(run({ stc: -2, temp: 100 }).error).toBe('At 100 °C the sensitivity tempco (-2 %/°C) would take the sensitivity through zero.'));
  it('zero remanence and zero dimensions', () => {
    expect(run({ br: 0 }).error).toBe('Remanence must be more than 0.');
    expect(run({ len: 0 }).error).toBe('Magnet dimensions must be more than 0.');
    expect(run({ gap: -1e-3 }).error).toBe('Air gap cannot be negative.');
  });
  it('every error has a 2+ item explanation', () => {
    for (const p of [{ solveFor: 'gapB', b: 1 }, { solveFor: 'gapV', vout: 4.9 }, { kind: 'switch', bop: 3e-3, brp: 4e-3 }] as Partial<HallState>[]) expect(run(p).errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Hall: warnings', () => {
  it('none for the defaults', () => expect(run({}).warnings).toEqual([]));
  it('clipping', () => expect(run({ gap: 1e-3 }).warnings.some((w) => w.includes('outside the linear range'))).toBe(true));
  it('ADC range', () => expect(run({ vref: 3 }).warnings.some((w) => w.includes('outside the ADC range'))).toBe(true));
  it('N-grade over 80 °C', () => expect(run({ temp: 100 }).warnings.some((w) => w.includes('rated to about 80 °C'))).toBe(true));
  it('switch never operates; switch in the hysteresis band', () => {
    const sw = def.examples!.find((e) => e.id === 'switch')!.state;
    expect(run({ ...sw, gap: 0.05 }).results.find((x) => x.key === 'state')!.value).toBe('off');
    expect(run({ ...sw, bop: 0.9, bopMax: 0.95 }).warnings.some((w) => w.includes('never reaches the operate point'))).toBe(true);
    expect(run({ ...sw, gap: 8e-3 }).warnings.some((w) => w.includes('between the release and operate points'))).toBe(true);
  });
});

describe('Hall: mode-switch fixes', () => {
  const find = (key: string, fs: FieldSpec[] = def.fields): any => {
    for (const f of fs) {
      if ((f.kind === 'section' || f.kind === 'group') && find(key, f.fields)) return find(key, f.fields);
      if ((f as any).key === key) return f;
    }
    return null;
  };
  it('B is written back in forward mode, so B → gap round-trips after a pole change', () => {
    const st = { ...def.defaults(), pole: 'N' } as HallState;
    runCompute(def, st as any);
    expect(st.b).toBeLessThan(0);
    st.solveFor = 'gapB';
    const r = runCompute(def, st as any);
    expect(r.ok, r.error).toBe(true);
    expect(st.gap).toBeCloseTo(5e-3, 9);
  });
  it('the gap ◎ uses the field target when the output is clipped; unsolving a clipped output moves it inside', () => {
    const st = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'clip')!.state } as HallState;
    runCompute(def, st as any);
    const s2 = structuredClone(st);
    find('gap').onSolve(s2, s2);
    expect(s2.solveFor).toBe('gapB');
    expect(runCompute(def, s2 as any).ok).toBe(true);
    find('vout').onUnsolve(st, st);
    expect(st.solveFor).toBe('gapV');
    expect(runCompute(def, st as any).ok).toBe(true);
  });
  it('switches always have a graph (the hysteresis loop), also with the field given directly', () => {
    expect(run({ kind: 'switch', shape: 'none', b: 5e-3 }).graphs.map((g) => g.id)).toEqual(['hysteresis']);
  });
});

describe('Hall: review fixes (0.1.1)', () => {
  const sw = () => def.examples!.find((e) => e.id === 'switch')!.state;
  it('SPEC: guaranteed switch distances use the data-sheet max B_OP / min B_RP (DRV5023AJ 12 / 1 mT)', () => {
    const r = run({ kind: 'switch', sw: 'drv5023aj', bop: 6.9e-3, brp: 3.2e-3, bopMax: 12e-3, brpMin: 1e-3 });
    expect(r.ok, r.error).toBe(true);
    const op = val(r, 'opGapWc');
    const rp = val(r, 'rpGapWc');
    expect(op).toBeLessThan(val(r, 'opGap'));
    expect(rp).toBeGreaterThan(val(r, 'rpGap'));
    expect(rel(val(run({ gap: op }), 'b'), 12e-3)).toBeLessThan(1e-6);
    expect(rel(val(run({ gap: rp }), 'b'), 1e-3)).toBeLessThan(1e-6);
    expect(r.results.filter((x) => x.primary).map((x) => x.key)).toContain('opGapWc');
    expect(run({ kind: 'switch', bopMax: 5e-3 }).error).toBe('The maximum operate point (5 mT) is below the typical one (6.9 mT).');
  });
  it('ERROR-TEXT: a zero-field target needs an infinite gap (not "wrong sign")', () => {
    expect(run({ solveFor: 'gapV', vout: 2.5 }).error).toBe('The target output (2.5 V) is the zero-field output: that needs an infinitely large gap.');
    expect(run({ solveFor: 'gapB', b: 0 }).error).toBe('A zero field is only reached infinitely far from the magnet.');
  });
  it('ERROR-TEXT: an impossible tempco at 150 °C blames the tempco, not the temperature', () => {
    const a = run({ alpha: -1, temp: 150 });
    expect(a.errorDetail!.join(' ')).toContain('zero at 120 °C');
    expect(a.errorDetail!.join(' ')).not.toContain('Bring the temperature');
    const b = run({ stc: -2, temp: 150 });
    expect(b.errorDetail!.join(' ')).toContain('zero at 75 °C');
  });
  it('UX: a switch with the field given directly has a primary worst-case card', () => {
    const r = run({ ...sw(), shape: 'none', b: 8e-3 });
    expect(r.results.find((x) => x.key === 'stateWc')?.primary).toBe(true);
    expect(r.results.find((x) => x.key === 'stateWc')?.display).toBe('Not guaranteed');
  });
  it('NIT: the gradient uses an SI prefix and a typographic minus', () => {
    const d = run({ gap: 0.5 }).results.find((x) => x.key === 'grad')!.display;
    expect(d).toMatch(/^−[\d.]+ [pnµm]?T\/mm$/);
  });
});

describe('Hall: examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = def.compute({ ...def.defaults(), ...ex.state } as HallState);
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
    }
  });
  it('360 random states through runCompute: never throws, finite, stable', () => {
    const rnd = rng(5);
    let ok = 0;
    for (let i = 0; i < 360; i++) {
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
    expect(ok).toBeGreaterThan(30);
  });
  it('compute is fast (< 20 ms)', () => {
    const t = performance.now();
    for (let i = 0; i < 20; i++) run({ solveFor: 'gapV', vout: 3 + i * 0.01 });
    expect((performance.now() - t) / 20).toBeLessThan(20);
  });
});
