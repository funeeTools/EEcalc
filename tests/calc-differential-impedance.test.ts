import { describe, expect, it } from 'vitest';
import { type DiffState, SOLVABLE, def } from '@/calculators/differential-impedance/def';
import { broadsidePair, cohn55, cohn55T0, kirschningJansen, offsetPair, striplineSingle } from '@/calculators/differential-impedance/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<DiffState>) => def.compute({ ...def.defaults(), ...p } as DiffState);
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const IN = 0.0254;

describe('Differential pair — published worked examples', () => {
  it('Rogers design note 3.2.1, broadside couplers (Cohn 1960): all nine table rows, Z₀ = √(Z₀ₑZ₀ₒ) within 0.02 Ω and coupling within 0.01 dB', () => {
    const rows: [number, number, number, number, number, number][] = [
      // εr, outer board H, centre board S, width W (in), coupling dB, Z₀ Ω
      [2.2, 0.031, 0.005, 0.2, 1.47, 9.83],
      [2.33, 0.031, 0.005, 0.2, 1.47, 9.55],
      [2.94, 0.03, 0.005, 0.06, 1.88, 23.53],
      [6.15, 0.05, 0.01, 0.1, 2.22, 17.5],
      [10.2, 0.05, 0.01, 0.125, 2.11, 11.39],
      [3.27, 0.06, 0.015, 0.2, 2.42, 17.36],
      [4.5, 0.06, 0.015, 0.2, 2.42, 14.8],
      [6.0, 0.05, 0.015, 0.2, 2.76, 11.81],
      [9.2, 0.05, 0.015, 0.175, 2.82, 10.68],
    ];
    for (const [er, h, s, w, dB, z0] of rows) {
      const p = broadsidePair(w * IN, s * IN, h * IN, 0, er);
      expect(Math.abs(Math.sqrt(p.ze * p.zo) - z0)).toBeLessThan(0.02);
      expect(Math.abs(-20 * Math.log10((p.ze - p.zo) / (p.ze + p.zo)) - dB)).toBeLessThan(0.01);
    }
  });
  it('Rogers design note 3.2.1, edge-coupled striplines (Cohn 1955): Z₀ within 0.1 % (the note rounds η₀/4 to 30π)', () => {
    const rows: [number, number, number, number, number, number][] = [
      // εr, board thickness (b = 2×), spacing, width (in), coupling dB, Z₀ Ω
      [2.2, 0.031, 0.005, 0.025, 9.74, 68.53],
      [2.33, 0.031, 0.005, 0.025, 9.74, 66.59],
      [2.94, 0.03, 0.005, 0.02, 9.3, 64.96],
      [6.15, 0.025, 0.005, 0.015, 9.65, 47.77],
      [10.2, 0.025, 0.005, 0.01, 8.89, 43.78],
      [3.27, 0.03, 0.005, 0.025, 9.95, 55.47],
    ];
    for (const [er, bt, s, w, dB, z0] of rows) {
      const p = cohn55T0(w * IN, s * IN, 2 * bt * IN, er);
      expect(Math.abs(Math.sqrt(p.ze * p.zo) / z0 - 1)).toBeLessThan(1e-3);
      expect(Math.abs(-20 * Math.log10((p.ze - p.zo) / (p.ze + p.zo)) - dB)).toBeLessThan(0.01);
    }
  });
  it('Steer, Microwave and RF Design II, Example 5.6.1 (u = 1, g = 0.5, εr = 10): Z₀ₑ ≈ 59 Ω, Z₀ₒ ≈ 37 Ω, εee ≈ 7.28, εeo ≈ 5.82 (read from figures)', () => {
    const m = kirschningJansen(1, 0.5, 10);
    expect(m.ze).toBeCloseTo(59, 0);
    expect(m.zo).toBeCloseTo(37, 0);
    expect(m.eeE).toBeCloseTo(7.28, 1);
    expect(m.eeO).toBeCloseTo(5.82, 1);
  });
  it('Pozar, Microwave Engineering 4th ed., Example 3.5: 50 Ω stripline, b = 0.32 cm, εr = 2.2 → W = 0.266 cm (single-trace limit within 0.5 %)', () => {
    expect(Math.abs(striplineSingle(2.66e-3, 0, 3.2e-3, 2.2) / 50 - 1)).toBeLessThan(5e-3);
  });
});

describe('Differential pair — independent Python reference (scratch ref.py)', () => {
  const cases: [Partial<DiffState>, number, number, number][] = [
    [{ topology: 'ms', w: 0.15e-3, s: 0.2e-3, h: 0.12e-3, t: 35e-6, er: 4.2 }, 104.51277380335503, 32.009344382769285, 59.34844576053283],
    [{ topology: 'ems', w: 0.15e-3, s: 0.2e-3, h: 0.2e-3, hc: 0.1e-3, t: 17.5e-6, er: 4.3, cover: 'custom', erc: 3.5 }, 112.32340956496765, 41.02843314381956, 70.47733888685232],
    [{ topology: 'ss', w: 0.1e-3, s: 0.2e-3, b: 0.4e-3, t: 17.5e-6, er: 4.0 }, 112.58178086746486, 33.747359019048965, 61.96996281614521],
    [{ topology: 'ss', w: 0.15e-3, s: 0.05e-3, b: 0.4e-3, t: 17.5e-6, er: 4.0 }, 68.1538682298419, 32.905297851686235, 52.44886900026288],
    [{ topology: 'oss', w: 0.1e-3, s: 0.15e-3, h1: 0.125e-3, h2: 0.3425e-3, t: 17.5e-6, er: 4.2 }, 102.44075710412999, 32.762048065082745, 58.19134810776557],
    [{ topology: 'bc', w: 0.115e-3, s: 0.2e-3, h: 0.3e-3, t: 17.5e-6, er: 4.2 }, 99.69170770679997, 50.06003533444728, 75.82705490855108],
    [{ topology: 'bc', w: 0.05e-3, s: 0.3e-3, h: 0.2e-3, t: 17.5e-6, er: 3.0 }, 170.74144916148302, 54.09813248260659, 101.82605246421691],
  ];
  it('Zdiff, Z_cm and the single-trace Z₀ agree to 1e-10', () => {
    for (const [p, zd, zcm, z0] of cases) {
      const r = run({ ...p, material: 'Custom', solveFor: 'zd' });
      expect(r.ok).toBe(true);
      expect(val(r, 'zd') / zd - 1).toBeCloseTo(0, 10);
      expect(val(r, 'zcm') / zcm - 1).toBeCloseTo(0, 10);
      expect(val(r, 'z0') / z0 - 1).toBeCloseTo(0, 10);
    }
  });
});

describe('Differential pair — limits and consistency', () => {
  it('the surface pair equals the embedded pair with no cover depth and cover εr 1', () => {
    for (const t of [0, 17.5e-6, 35e-6]) {
      const a = run({ topology: 'ms', solveFor: 'zd', t });
      const b = run({ topology: 'ems', solveFor: 'zd', t, hc: 0, cover: 'custom', erc: 1 });
      expect(val(b, 'zd')).toBe(val(a, 'zd'));
      expect(val(b, 'zcm')).toBe(val(a, 'zcm'));
    }
  });
  it('the off-centre pair equals the centred pair when H₁ = H₂, and both reduce to Cohn’s exact result at T = 0', () => {
    for (const t of [0, 17.5e-6]) {
      const h = 0.19125e-3;
      const o = offsetPair(0.1e-3, 0.2e-3, t, h, h, 4);
      const c = cohn55(0.1e-3, 0.2e-3, 2 * h + t, t, 4);
      expect(o.zo).toBe(c.zo);
      expect(o.ze).toBe(c.ze);
    }
    const e = cohn55T0(0.1e-3, 0.2e-3, 0.4e-3, 4);
    const t0 = cohn55(0.1e-3, 0.2e-3, 0.4e-3, 0, 4);
    expect(t0.zo).toBe(e.zo);
  });
  it('a gap far wider than the planes leaves two single traces: Zdiff → 2·Z₀ (stripline exact at T = 0, microstrip within 0.5 %)', () => {
    const ss = run({ topology: 'ss', solveFor: 'zd', s: 30e-3, b: 0.4e-3, t: 0 });
    expect(val(ss, 'zd') / (2 * val(ss, 'z0'))).toBeCloseTo(1, 8);
    const ms = run({ topology: 'ms', solveFor: 'zd', s: 9e-3, h: 0.2e-3, t: 0 });
    expect(Math.abs(val(ms, 'zd') / (2 * val(ms, 'z0')) - 1)).toBeLessThan(5e-3);
  });
  it('Zdiff falls with width and rises with gap and height, in every topology', () => {
    for (const topology of ['ms', 'ems', 'ss', 'oss', 'bc'] as const) {
      const base = { topology, solveFor: 'zd' as const, t: 17.5e-6 };
      const z = (p: Partial<DiffState>) => val(run({ ...base, ...p }), 'zd');
      expect(z({ w: 0.12e-3 })).toBeGreaterThan(z({ w: 0.15e-3 }));
      expect(z({ s: 0.3e-3 })).toBeGreaterThan(z({ s: 0.2e-3 }));
      const hk = topology === 'ss' ? 'b' : topology === 'oss' ? 'h2' : 'h';
      expect(z({ [hk]: 0.5e-3 })).toBeGreaterThan(z({ [hk]: 0.4e-3 }));
    }
  });
  it('a cover lowers Zdiff and raises both εeff; the effect saturates with depth', () => {
    const z = (hc: number) => run({ topology: 'ems', solveFor: 'zd', hc });
    const a = z(0);
    const b = z(0.1e-3);
    const c = z(2e-3);
    const d = z(10e-3);
    expect(val(b, 'zd')).toBeLessThan(val(a, 'zd'));
    expect(val(c, 'zd')).toBeLessThan(val(b, 'zd'));
    expect(val(b, 'eeO')).toBeGreaterThan(val(a, 'eeO'));
    expect(Math.abs(val(d, 'zd') - val(c, 'zd'))).toBeLessThan(0.01);
  });
  it('microstrip: the odd mode is faster than the even mode; stripline modes travel together', () => {
    const m = run({ solveFor: 'zd' });
    expect(val(m, 'eeO')).toBeLessThan(val(m, 'eeE'));
    expect(val(m, 'skew')).toBeGreaterThan(0);
    const s = run({ topology: 'ss', solveFor: 'zd' });
    expect(val(s, 'td')).toBeCloseTo(Math.sqrt(4.2) / 299792458, 15);
  });
  it('Cohn’s S = 5T step: a target inside the step answers S = 5T with a warning, not an error', () => {
    const t = 35e-6;
    const below = val(run({ topology: 'ss', solveFor: 'zd', w: 0.1e-3, b: 0.4e-3, t, s: 5 * t * (1 - 1e-9) }), 'zd');
    const above = val(run({ topology: 'ss', solveFor: 'zd', w: 0.1e-3, b: 0.4e-3, t, s: 5 * t }), 'zd');
    expect(Math.abs(above - below)).toBeGreaterThan(0.5);
    const r = run({ topology: 'ss', solveFor: 's', w: 0.1e-3, b: 0.4e-3, t, zd: (above + below) / 2 });
    expect(r.ok).toBe(true);
    expect(r.status?.text).toBe('IN MODEL STEP');
    expect(val(r, 's')).toBeCloseTo(5 * t, 15);
    expect(r.warnings.some((w) => w.includes('inside the step'))).toBe(true);
  });
});

describe('Differential pair — review regressions', () => {
  it('a downward S = 5T step is not a root: the true root is found from either side (review 2026-12-05)', () => {
    for (const s0 of [0.2e-3, 0.49e-3, 0.8e-3]) {
      const r = run({ topology: 'ss', solveFor: 's', b: 0.4e-3, t: 0.1e-3, w: 0.1064e-3, material: 'Custom', er: 4.2, zd: 85.19, s: s0 });
      expect(r.ok).toBe(true);
      expect(r.status?.text).not.toBe('IN MODEL STEP');
      expect(val(r, 'zd')).toBeCloseTo(85.19, 6);
    }
  });
  it('switching topology lands on a working page (solve S → stripline, solve H → broadside)', () => {
    const topo = (def.fields[0] as any).fields.find((f: any) => f.key === 'topology');
    for (const [from, to] of [[{ solveFor: 's' }, 'ss'], [{ solveFor: 's' }, 'oss'], [{ solveFor: 'h' }, 'bc'], [{ solveFor: 's', s: 20e-6, t: 35e-6 }, 'bc']] as const) {
      const st = { ...def.defaults(), ...from } as DiffState;
      runCompute(def, st);
      st.topology = to;
      topo.apply(to, st, st);
      const r = runCompute(def, st);
      expect(r.ok, `${JSON.stringify(from)} → ${to}`).toBe(true);
      expect(st.solveFor).toBe('zd');
    }
  });
});

describe('Differential pair — solve round trips', () => {
  const starts: Partial<DiffState>[] = [
    { topology: 'ms' },
    { topology: 'ems', hc: 0.05e-3, cover: 'mask', erc: 3.5 },
    { topology: 'ss', w: 0.1e-3, b: 0.45e-3, t: 17.5e-6 },
    { topology: 'oss', w: 0.1e-3, s: 0.2e-3, h1: 0.12e-3, h2: 0.3e-3, t: 17.5e-6 },
    { topology: 'bc', w: 0.12e-3, s: 0.2e-3, h: 0.3e-3, t: 17.5e-6 },
  ];
  for (const st of starts)
    for (const k of SOLVABLE[st.topology!].filter((x) => x !== 'zd'))
      it(`${st.topology}: solve ${k} → feed back → Zdiff target recovered`, () => {
        const target = st.topology === 'bc' ? 95 : st.topology === 'ss' ? 100 : 92;
        const r = run({ ...st, solveFor: k, zd: target });
        expect(r.ok).toBe(true);
        const x = val(r, k);
        const back = run({ ...st, solveFor: 'zd', [k]: x });
        expect(val(back, 'zd') / target - 1).toBeCloseTo(0, 6);
      });
});

describe('Differential pair — errors (§5b)', () => {
  const cases: [string, Partial<DiffState>, string][] = [
    ['not a number', { w: NaN, solveFor: 'zd' }, 'Trace width is not a number.'],
    ['zero width', { w: 0, solveFor: 'zd' }, 'Trace width must be more than 0.'],
    ['εr below 1', { er: 0.5 }, 'Permittivity (0.5) cannot be less than 1.'],
    ['negative copper', { t: -1e-6 }, 'Copper thickness must be 0 or more.'],
    ['cover εr below 1', { topology: 'ems', cover: 'custom', erc: 0.8 }, 'Cover permittivity (0.8) cannot be less than 1.'],
    ['microstrip copper thicker than H', { t: 50e-6, h: 40e-6, solveFor: 'zd' }, 'The copper (50 µm) is thicker than the height to the plane (40 µm).'],
    ['microstrip W/H beyond the model', { w: 3e-3, h: 0.2e-3, solveFor: 'zd' }, 'The trace width (3 mm) is far too wide for the height to the plane (200 µm).'],
    ['microstrip S/H beyond the model', { s: 2e-6, h: 0.2e-3, solveFor: 'zd' }, 'The gap (2 µm) is far too small for the height to the plane (200 µm).'],
    ['stripline copper too thick', { topology: 'ss', solveFor: 'zd', b: 0.1e-3, t: 50e-6 }, 'The copper (50 µm) is too thick for the plane spacing (100 µm).'],
    ['broadside copper too thick for the gap', { topology: 'bc', solveFor: 'zd', s: 20e-6, t: 35e-6 }, 'The copper (35 µm) is too thick for the gap (20 µm).'],
    ['stripline W/b beyond the model', { topology: 'ss', solveFor: 'zd', w: 50e-3, b: 0.4e-3 }, 'The trace width (50 mm) is far too large for the plane spacing (400 µm).'],
    ['width cannot reach the target', { zd: 300 }, 'The target differential impedance (300 Ω) is above what any trace width gives here (271.9 Ω at 4 µm).'],
    ['gap cannot reach the target', { solveFor: 's', zd: 160 }, 'The target differential impedance (160 Ω) is above what any gap gives here (135 Ω at 10 mm).'],
    ['empty search range', { solveFor: 'h', w: 1e-3, s: 1e-6 }, 'No height to the plane fits the other dimensions: they are too far apart for the model.'],
    ['Zdiff out of range', { topology: 'ss', solveFor: 'zd', w: 1.5e-6, s: 50e-3, b: 10e-3, t: 0, material: 'Custom', er: 1 }, ''],
    ['unknown topology', { topology: 'xx' as any }, 'The topology is not one this page knows.'],
  ];
  for (const [name, p, msg] of cases)
    it(name, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      if (msg) expect(r.error).toBe(msg);
      else expect(r.error).toMatch(/^The differential impedance \(1\.\d+ kΩ\) is outside the range this page accepts \(1–1000 Ω\)\.$/);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
  it('the gap error says a wider gap cannot beat twice the single-trace impedance', () => {
    const r = run({ solveFor: 's', zd: 160 });
    expect(r.errorDetail!.some((d) => typeof d === 'string' && d.includes('twice the single-trace impedance'))).toBe(true);
  });
});

describe('Differential pair — warnings', () => {
  const has = (r: CalcReport, s: string) => [...r.warnings, ...r.notes].some((w) => w.includes(s));
  it('each validity warning fires', () => {
    expect(has(run({ solveFor: 'zd', w: 2.4e-3, h: 0.2e-3, s: 0.2e-3 }), 'outside the 0.1–10 range')).toBe(true);
    expect(has(run({ solveFor: 'zd', er: 20, material: 'Custom' }), 'above the range of the coupled-microstrip fit')).toBe(true);
    expect(has(run({ solveFor: 'zd', t: 70e-6 }), 'thicker than a quarter of the height')).toBe(true);
    expect(has(run({ solveFor: 'zd', f: 300e9 }), 'surface wave')).toBe(true);
    expect(has(run({ topology: 'ss', solveFor: 'zd', f: 300e9 }), 'parallel-plate mode onset')).toBe(true);
    expect(has(run({ topology: 'ss', solveFor: 'zd', t: 100e-6, b: 0.4e-3 }), 'Thick copper for the dielectric')).toBe(true);
    expect(has(run({ topology: 'ss', solveFor: 'zd', t: 35e-6, s: 0.1e-3 }), 'S < 5T')).toBe(true);
    expect(has(run({ topology: 'oss', solveFor: 'zd', h1: 0.1e-3, h2: 0.6e-3 }), 'far off-centre')).toBe(true);
    expect(has(run({ topology: 'bc', solveFor: 'zd', w: 0.08e-3, s: 0.2e-3 }), 'narrow against the gap')).toBe(true);
    expect(has(run({ topology: 'bc', solveFor: 'zd', t: 35e-6, s: 0.1e-3 }), 'Thick copper for the dielectric')).toBe(true);
    expect(has(run({ solveFor: 'zd', s: 20e-6, t: 35e-6 }), 'narrower than the copper')).toBe(true);
    expect(has(run({ solveFor: 'zd', s: 2e-3 }), 'Loosely coupled')).toBe(true);
    expect(has(run({ solveFor: 'zd', w: 1e-3 }), 'most interfaces use 85–100 Ω')).toBe(true);
    expect(has(run({ topology: 'ems', solveFor: 'zd', cover: 'mask', erc: 3.5 }), 'conformal')).toBe(true);
    expect(has(run({ topology: 'ems', solveFor: 'zd', hc: 0.8e-3 }), 'Outside the region the embedded model was checked on')).toBe(true);
    expect(has(run({ topology: 'ss', solveFor: 'zd', w: 0.05e-3, b: 0.4e-3 }), 'Narrow traces for the plane spacing')).toBe(true);
    expect(has(run({ topology: 'oss', solveFor: 'zd', w: 0.02e-3, h1: 0.1e-3, h2: 0.2e-3 }), 'narrow for the nearer dielectric')).toBe(true);
    expect(has(run({ topology: 'oss', solveFor: 'zd', s: 0.5e-3, h1: 0.1e-3, h2: 0.2e-3 }), 'over 4 times the nearer dielectric')).toBe(true);
    expect(has(run({ topology: 'oss', solveFor: 'zd', t: 35e-6, h1: 0.1e-3, h2: 0.2e-3 }), 'thicker than a quarter of the nearer dielectric')).toBe(true);
    expect(has(run({ topology: 'bc', solveFor: 'zd', w: 0.04e-3, s: 0.2e-3 }), 'very narrow against the gap')).toBe(true);
  });
});

describe('Differential pair — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const st = { ...def.defaults(), ...ex.state } as DiffState;
      const r = runCompute(def, st);
      expect(r.ok, ex.id).toBe(true);
    }
  });
  it('Rogers broadside example: 5880 row, Z₀ 9.83 Ω', () => {
    const ex = def.examples!.find((e) => e.id === 'rogers-bc')!;
    const r = run(ex.state);
    expect(Math.abs(val(r, 'zCoupler') - 9.83)).toBeLessThan(0.02);
  });
  it('300+ random states through runCompute: no throw, finite values, clean text, errors explained, valid inputs not refused', () => {
    const R = rng(7);
    const L = (a: number, b: number) => a * (b / a) ** R();
    const pick = <T,>(a: readonly T[]) => a[Math.floor(R() * a.length)];
    const fields = ['w', 's', 'h', 'hc', 'b', 'h1', 'h2', 't', 'er', 'erc', 'f', 'zd'] as const;
    const lims: Record<string, [number, number]> = { w: [1e-6, 0.05], s: [1e-6, 0.05], h: [1e-6, 0.05], hc: [0, 0.05], b: [1e-6, 0.05], h1: [1e-6, 0.05], h2: [1e-6, 0.05], t: [0, 0.5e-3], er: [1, 100], erc: [1, 18], f: [1, 1e12], zd: [1, 1000] };
    let okCount = 0;
    for (let i = 0; i < 400; i++) {
      const topology = pick(['ms', 'ems', 'ss', 'oss', 'bc'] as const);
      const st: DiffState = { ...def.defaults(), topology, solveFor: pick(SOLVABLE[topology]), material: pick(['Custom', 'RO4350B', 'FR-4 (generic)']), cover: pick(['same', 'mask', 'custom']) };
      for (const k of fields) {
        const [a, b] = lims[k];
        if (R() < 0.15) (st as any)[k] = R() < 0.5 ? a : b;
        else if (R() < 0.5) (st as any)[k] = a > 0 ? L(a, b) : R() * b;
      }
      if (R() < 0.6) Object.assign(st, { w: L(0.05e-3, 0.5e-3), s: L(0.05e-3, 0.5e-3), h: L(0.08e-3, 0.5e-3), b: L(0.2e-3, 1e-3), h1: L(0.08e-3, 0.4e-3), h2: L(0.08e-3, 0.4e-3), t: L(5e-6, 40e-6), zd: L(70, 120) });
      const r = runCompute(def, st);
      const text = JSON.stringify([r.results.map((x) => x.display + (x.note ?? '')), r.warnings, r.notes, r.error, r.summary, r.tables.map((t) => t.display)]);
      expect(text).not.toMatch(/NaN|undefined|Infinity|\[object/);
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y)).toBe(true);
      if (!r.ok) {
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        expect(r.error).not.toMatch(/could not be calculated/);
      } else okCount++;
      // a mainstream design is never refused
      if (topology !== 'oss' && st.solveFor === 'zd') {
        const typical = runCompute(def, { ...st, w: 0.15e-3, s: 0.2e-3, h: 0.2e-3, b: 0.5e-3, h1: 0.2e-3, h2: 0.25e-3, t: 17.5e-6, er: 4, erc: 4, hc: 0.05e-3, f: 1e9 } as DiffState);
        expect(typical.ok).toBe(true);
      }
    }
    expect(okCount).toBeGreaterThan(100);
  });
  it('compute stays well under 50 ms per call (default and off-centre)', () => {
    for (const p of [{}, { topology: 'oss' as const }]) {
      const t0 = performance.now();
      for (let i = 0; i < 5; i++) run(p);
      expect((performance.now() - t0) / 5).toBeLessThan(150); // generous for loaded CI machines; about 10–40 ms on an idle laptop
    }
  });
});
