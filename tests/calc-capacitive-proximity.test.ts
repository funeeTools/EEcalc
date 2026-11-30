import { describe, expect, it } from 'vitest';
import { def, type CapState } from '@/calculators/capacitive-proximity/def';
import { EPS0, cDiscOverPlane, cTilde, cTildeKirchhoff } from '@/calculators/capacitive-proximity/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<CapState>) => def.compute({ ...def.defaults(), ...p });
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

describe('Capacitive: published results', () => {
  it('Kirchhoff (1877) as quoted by Reichert & Ristivojevic eq. (2): the series starts with his two terms', () => {
    for (const k of [1e-4, 1e-3]) expect(rel(cTilde(k), cTildeKirchhoff(k))).toBeLessThan(5 * k);
  });
  it('Reichert & Ristivojevic eq. (41): far apart, two discs in series → 4ε₀R (C̃ → 1/π)', () => {
    expect(rel(cTilde(1e4), 1 / Math.PI)).toBeLessThan(1e-3);
    // an isolated thin disc has 8ε₀R; the disc over a far plane tends to it
    expect(rel(cDiscOverPlane(1, 1e5), 8 * EPS0)).toBeLessThan(1e-4);
  });
  it('ideal parallel plate: 1 cm² at 5 mm in air = 177.1 fF; ×εr in a medium', () => {
    const r = run({ shape: 'rect', w: 10e-3, l: 10e-3, guard: 'ideal', d: 5e-3 });
    expect(rel(val(r, 'c'), (EPS0 * 1e-4) / 5e-3)).toBeLessThan(1e-12);
    expect(val(r, 'c') * 1e15).toBeCloseTo(177.08, 1);
    expect(rel(val(run({ shape: 'rect', w: 10e-3, l: 10e-3, guard: 'ideal', d: 5e-3, em: 4.4 }), 'c'), (4.4 * EPS0 * 1e-4) / 5e-3)).toBeLessThan(1e-12);
  });
});

describe('Capacitive: independent Python reference (Nyström solution of Love’s equation)', () => {
  it('unguarded Ø20 mm disc at 20 mm: 0.836401 pF', () => expect(rel(val(run({ guard: 'bare', d: 20e-3 }), 'c'), 8.364014377005126e-13)).toBeLessThan(3e-4));
  it('touch example (Ø12 mm, 2 mm glass, 0.1 mm): 2.41190 pF', () => expect(rel(val(run(def.examples!.find((e) => e.id === 'touch')!.state), 'c'), 2.4119030750998918e-12)).toBeLessThan(3e-4));
  it('Ø10 mm at 1 mm: 1.09874 pF; Ø20 mm at 5 mm in water: 103.307 pF', () => {
    expect(rel(val(run({ guard: 'bare', w: 10e-3, d: 1e-3 }), 'c'), 1.0987357166316064e-12)).toBeLessThan(3e-4);
    expect(rel(val(run({ guard: 'bare', d: 5e-3, em: 80.1, matM: 'water' }), 'c'), 1.0330703468788351e-10)).toBeLessThan(3e-4);
  });
  it('guarded default: ε₀π(10.25 mm)²/5 mm', () => expect(rel(val(run({}), 'c'), (EPS0 * Math.PI * 0.01025 ** 2) / 5e-3)).toBeLessThan(1e-12));
});

describe('Capacitive: solve round trips', () => {
  const rnd = rng(9);
  for (let i = 0; i < 12; i++) {
    const p: Partial<CapState> = { guard: (['guarded', 'bare', 'ideal'] as const)[i % 3], shape: i % 4 === 3 ? 'rect' : 'disc', w: 5e-3 + 40e-3 * rnd(), l: 5e-3 + 40e-3 * rnd(), d: 0.2e-3 + 20e-3 * rnd(), tc: i % 2 ? 1e-3 : 0, ec: 3, em: i % 5 === 0 ? 2.1 : 1 };
    it(`case ${i} (${p.guard}, ${p.shape}): d → C → d and C → size`, () => {
      const f = run(p);
      expect(f.ok).toBe(true);
      const c = val(f, 'c');
      const rd = run({ ...p, solveFor: 'd', c, d: 1e-3 });
      expect(rd.ok, rd.error).toBe(true);
      expect(rel(val(rd, 'd'), p.d!)).toBeLessThan(1e-6);
      const rw = run({ ...p, solveFor: 'size', c, w: 1e-3 });
      expect(rw.ok, rw.error).toBe(true);
      expect(rel(val(rw, 'w'), p.w!)).toBeLessThan(1e-6);
    });
  }
});

describe('Capacitive: physics sanity', () => {
  it('C falls with distance; fringing makes the bare disc larger than the ideal plate', () => {
    expect(val(run({ d: 2e-3 }), 'c')).toBeGreaterThan(val(run({ d: 4e-3 }), 'c'));
    expect(val(run({ guard: 'bare' }), 'c')).toBeGreaterThan(val(run({ guard: 'ideal' }), 'c'));
  });
  it('a cover adds t/εr to the distance', () => {
    const a = val(run({ guard: 'ideal', d: 3e-3 }), 'c');
    const b = val(run({ guard: 'ideal', d: 1e-3, tc: 4e-3, ec: 2 }), 'c');
    expect(rel(a, b)).toBeLessThan(1e-12);
  });
  it('ideal plate: dC/dd = −C/d; CDC resolution = σ_C/|dC/dd|', () => {
    const r = run({ guard: 'ideal' });
    expect(rel(val(r, 'slope'), -val(r, 'c') / 5e-3)).toBeLessThan(1e-6);
    expect(rel(val(r, 'resolution'), 0.25e-15 / Math.abs(val(r, 'slope')))).toBeLessThan(1e-12);
  });
  it('oscillators: RC f = 1/(kRC), LC f = 1/(2π√LC) with C_p added when unguarded', () => {
    const rc = run({ guard: 'ideal', readout: 'rc' });
    expect(rel(val(rc, 'freq'), 1 / (2 * Math.LN2 * 1e6 * (val(rc, 'c') + 10e-12)))).toBeLessThan(1e-12);
    const lc = run({ readout: 'lc' });
    expect(rel(val(lc, 'freq'), 1 / (2 * Math.PI * Math.sqrt(18e-6 * (val(lc, 'c') + 33e-12))))).toBeLessThan(1e-12);
  });
});

describe('Capacitive: errors (exact messages)', () => {
  it('reading above the reach with the gap closed', () => expect(run({ solveFor: 'd', c: 1e-6, tc: 1e-3, ec: 3 }).error).toBe('The capacitance (1 µF) is more than this electrode can reach through the layers (8.765 pF).'));
  it('reading below the unguarded self-capacitance', () => expect(run({ solveFor: 'd', guard: 'bare', c: 0.05e-12 }).error).toBe('The capacitance (50 fF) is below the electrode’s own capacitance to distant surroundings (708.6 fF).'));
  it('reading too small for a guarded plate', () => expect(run({ solveFor: 'd', c: 1e-18 }).error).toBe('The capacitance (0.001 fF) is so small the target would be more than 10 m away.'));
  it('no electrode size reaches the target', () => expect(run({ solveFor: 'size', c: 1e-6 }).error).toBe('No electrode between 10 µm and 2 m gives 1 µF at 5 mm.'));
  it('permittivity below 1 and negative layers', () => {
    expect(run({ em: 0.5 }).error).toBe('Relative permittivities cannot be below 1.');
    expect(run({ tc: -1e-3 }).error).toBe('Layer thicknesses cannot be negative.');
  });
  it('zero sizes', () => {
    expect(run({ w: 0 }).error).toBe('Diameter must be more than 0.');
    expect(run({ shape: 'rect', l: 0 }).error).toBe('Length must be more than 0.');
    expect(run({ d: 0 }).error).toBe('Distance must be more than 0.');
    expect(run({ solveFor: 'd', c: 0 }).error).toBe('Sensor capacitance must be more than 0.');
  });
});

describe('Capacitive: warnings', () => {
  it('none for the defaults', () => expect(run({}).warnings).toEqual([]));
  it('guard gap too wide; guard ring too narrow', () => {
    expect(run({ g: 2e-3 }).warnings.some((w) => w.includes('half-gap rule'))).toBe(true);
    expect(run({ gw: 3e-3 }).warnings.some((w) => w.includes('narrower than twice the distance'))).toBe(true);
  });
  it('unguarded rectangle; ideal plate far away', () => {
    expect(run({ shape: 'rect', guard: 'bare' }).warnings.some((w) => w.includes('no closed-form fringing'))).toBe(true);
    expect(run({ guard: 'ideal', d: 10e-3 }).warnings.some((w) => w.includes('lower bound'))).toBe(true);
  });
  it('CDC saturation; too few counts', () => {
    expect(run({ guard: 'bare', cp: 200e-12 }).warnings.some((w) => w.includes('saturates'))).toBe(true);
    expect(run({ readout: 'rc', rOsc: 1e9, tg: 1e-4 }).warnings.some((w) => w.includes('cycles per gate'))).toBe(true);
  });
});

describe('Capacitive: review fixes (0.1.1)', () => {
  it('BUG: the LC tank includes its capacitor: 18 µH ∥ (33 pF + C_s) → about 6.5 MHz, not 49 MHz', () => {
    const r = run({ readout: 'lc' });
    expect(val(r, 'freq')).toBeGreaterThan(6.3e6);
    expect(val(r, 'freq')).toBeLessThan(6.6e6);
    expect(run({ readout: 'lc', cTank: 0 }).results.find((x) => x.key === 'freq')!.value as number).toBeGreaterThan(40e6);
    // the slope uses the same total capacitance: resolution ≈ 1/t_g ÷ (f/2C_tot · dC/dd)
    const ctot = val(r, 'c') + 33e-12;
    expect(rel(val(r, 'resolution'), 1 / 0.1 / ((val(r, 'freq') / (2 * ctot)) * Math.abs(val(r, 'slope'))))).toBeLessThan(1e-9);
  });
  it('FUZZ: a far unguarded disc whose capacitance has levelled off reports no resolution instead of ∞', () => {
    const r = run({ guard: 'bare', w: 13.5e-6, d: 1e-5, em: 158, tc: 0.018, ec: 2.74, tt: 0.99, et: 1.83, readout: 'lc', cTank: 8.6e-7, lOsc: 1.4e-6, tg: 1.4e-5, cp: 4.2e-7 });
    expect(r.ok).toBe(true);
    expect(val(r, 'resolution')).toBeNull();
    expect(r.warnings.some((w) => w.includes('no longer changes measurably'))).toBe(true);
  });
  it('SPEC: permittivity presets — polycarbonate 3.0 (Makrolon), FR-4 labelled typical', async () => {
    const { MATS } = await import('@/calculators/capacitive-proximity/def');
    expect(MATS.pc.er).toBe(3.0);
    expect(MATS.fr4.label).toContain('typical');
    expect(MATS.glass.er).toBe(4.6);
    expect(MATS.water.er).toBe(80.1);
  });
});

describe('Capacitive: examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = def.compute({ ...def.defaults(), ...ex.state } as CapState);
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
    }
  });
  it('360 random states through runCompute: never throws, finite, stable', () => {
    const rnd = rng(17);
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
        if (typeof x.value === 'number' && typeof y?.value === 'number') expect(Math.abs(y.value - x.value), `case ${i} ${x.key}`).toBeLessThanOrEqual(1e-6 * Math.max(Math.abs(x.value), 1e-9) + 1e-24);
      }
    }
    expect(ok).toBeGreaterThan(150);
  });
});
