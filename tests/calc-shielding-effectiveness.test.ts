import { describe, expect, it } from 'vitest';
import { def, METALS, type SeState } from '@/calculators/shielding-effectiveness/def';
import { apertureSE, ottReflection, sheetSE, waveImpedance, wbcAtten } from '@/calculators/shielding-effectiveness/model';
import { C_LIGHT } from '@/physics/constants';
import { checkReport, fuzz, res } from './fuzz-gen3';

const run = (p: Partial<SeState>) => def.compute({ ...def.defaults(), ...p });
const SIGMA_CU = 5.8e7;

describe('Shielding effectiveness — published equations and worked values', () => {
  it('thin film: 1 µm copper at 10 MHz → 20·log(1 + η₀σt/2) = 80.8 dB (Ott, Paul thin-film limit)', () => {
    const r = run(def.examples!.find((e) => e.id === 'cu-film-thin')!.state);
    const eta0 = 4e-7 * Math.PI * C_LIGHT;
    expect(res(r, 'se')).toBeCloseTo(20 * Math.log10(1 + (eta0 * SIGMA_CU * 1e-6) / 2), 2);
    expect(res(r, 'b')).toBeLessThan(-15);
  });
  it('Ott: 0.02 in copper at 1 MHz absorbs 3.34·t·√(f μr σr) (t in inches) = 66.8 dB; plane-wave R = 168 − 10·log(f) = 108 dB', () => {
    const s = sheetSE(1e6, 0.02 * 0.0254, SIGMA_CU, 1, waveImpedance('plane', 1e6, 1));
    expect(s.a).toBeCloseTo(3.34 * 0.02 * Math.sqrt(1e6), 0);
    expect(s.r).toBeCloseTo(108, 0);
    expect(Math.abs(s.r - ottReflection('plane', 1e6, 1, SIGMA_CU, 1))).toBeLessThan(0.15);
  });
  it('Ott near-field shortcuts match the exact model while |Z_w| ≫ |Z_s| (kr ≪ 1), within Ott’s rounded constants', () => {
    for (const [kind, f, r] of [['electric', 1e5, 0.1], ['magnetic', 1e6, 0.05]] as const) {
      const s = sheetSE(f, 1e-3, SIGMA_CU, 1, waveImpedance(kind, f, r));
      expect(Math.abs(s.r - ottReflection(kind, f, r, SIGMA_CU, 1)), kind).toBeLessThan(0.4);
    }
  });
  it('Ott waveguide below cutoff: 27.3·d/L (rectangular) and 32·d/D (round) for f ≪ fc', () => {
    expect(wbcAtten(1e6, 'rect', 0.01, 0.03)).toBeCloseTo(27.29 * 3, 1);
    expect(wbcAtten(1e6, 'round', 0.01, 0.03)).toBeCloseTo(31.98 * 3, 1);
    expect(wbcAtten(20e9, 'rect', 0.01, 0.03)).toBe(0);
  });
  it('apertures: 20·log(λ/2L), λ/2 slot gives 0 dB, n apertures −20·log√n; 1.5 mm slot gives 40 dB at 1 GHz', () => {
    expect(apertureSE(1e9, C_LIGHT / 1e9 / 2, 1, false, 'rect', 0).total).toBe(0);
    expect(apertureSE(1e8, 0.01, 1, false, 'rect', 0).slot).toBeCloseTo(20 * Math.log10(C_LIGHT / 1e8 / 0.02), 10);
    expect(apertureSE(1e8, 0.01, 100, false, 'rect', 0).multi).toBeCloseTo(20, 10);
    const r = run(def.examples!.find((e) => e.id === 'slot-40db-1ghz')!.state);
    expect(res(r, 'len')).toBeCloseTo(C_LIGHT / 1e9 / 2 / 100, 7);
  });
  it('Python reference (independent, Paul’s A·R·B product form + Balanis dipole fields) — 3 points', () => {
    const a = run({ solveFor: 'se', source: 'plane', f: 81756.94979, r: 0.003691309981, metal: 'Custom', sigma: 4131240.953, mur: 1486.838898, t: 3.737825608e-5, apType: 'slot', shape: 'round', len: 0.01860427145, n: 100, depth: 0.0325035487 });
    expect(res(a, 'se')).toBeCloseTo(77.65013965, 6);
    expect(res(a, 'a')).toBeCloseTo(14.45598772, 6);
    expect(res(a, 'r')).toBeCloseTo(75.81893049, 6);
    expect(res(a, 'b')).toBeCloseTo(0.3007739794, 6);
    expect(res(a, 'seAp')).toBeCloseTo(79.87306719, 6);
    const b = run({ solveFor: 't', source: 'electric', f: 3335532202.0, r: 2.675789995, metal: 'Custom', sigma: 22062471.72, mur: 1, apType: 'none', se: 119.9816465 });
    expect(res(b, 't') / 1.095123173e-5 - 1).toBeLessThan(1e-7);
    const c = run({ solveFor: 'len', source: 'electric', f: 12267.17364, r: 0.06498788734, metal: 'Custom', sigma: 75405672.49, mur: 1, t: 2.801737691e-5, apType: 'slot', shape: 'rect', n: 2, se: 123.5812827 });
    expect(Math.abs(res(c, 'len') / 0.005720572884 - 1)).toBeLessThan(1e-7);
  });
  it('presets follow Ott’s relative conductivity and permeability table', () => {
    expect(METALS.Aluminium).toEqual({ sr: 0.61, mur: 1 });
    expect(METALS['Mu-metal']).toEqual({ sr: 0.03, mur: 20000 });
  });
});

describe('Shielding effectiveness — physics sanity', () => {
  it('near-field wave impedance tends to 377 Ω far away and to 1/(ωε₀r), ωμ₀r close in', () => {
    const f = 1e6;
    const k = (2 * Math.PI * f) / C_LIGHT;
    const far = waveImpedance('electric', f, 1000 / k);
    expect(Math.hypot(far.re, far.im)).toBeCloseTo(376.73, 0);
    const e = waveImpedance('electric', f, 1e-3 / k);
    expect(Math.hypot(e.re, e.im) / (1 / (2 * Math.PI * f * 8.854187817e-12 * (1e-3 / k)))).toBeCloseTo(1, 5);
    const h = waveImpedance('magnetic', f, 1e-3 / k);
    expect(Math.hypot(h.re, h.im) / (2 * Math.PI * f * 4e-7 * Math.PI * (1e-3 / k))).toBeCloseTo(1, 5);
  });
  it('SE rises with thickness; A is 8.686 dB per skin depth; B → 0 for thick sheets', () => {
    let last = -1;
    for (const t of [1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3]) {
      const s = sheetSE(1e7, t, SIGMA_CU, 1, waveImpedance('plane', 1e7, 1));
      expect(s.total).toBeGreaterThan(last);
      last = s.total;
    }
    const thick = sheetSE(1e7, 1e-3, SIGMA_CU, 1, waveImpedance('plane', 1e7, 1));
    expect(Math.abs(thick.b)).toBeLessThan(1e-6);
    expect(thick.a / (1e-3 / thick.delta)).toBeCloseTo(8.6859, 4);
  });
  it('magnetic fields are reflected far less than electric ones', () => {
    const e = run({ source: 'electric', r: 0.05, apType: 'none', f: 1e5 });
    const m = run({ source: 'magnetic', r: 0.05, apType: 'none', f: 1e5 });
    expect(res(e, 'r')).toBeGreaterThan(res(m, 'r') + 100);
  });
  it('the total never exceeds either leakage path', () => {
    const r = run({});
    expect(res(r, 'se')).toBeLessThanOrEqual(Math.min(res(r, 'seSheet'), res(r, 'seAp')) + 1e-9);
  });
});

describe('Shielding effectiveness — solve round trips', () => {
  it('t → SE → t', () => {
    const r = run({ solveFor: 't', apType: 'none', source: 'magnetic', r: 0.05, f: 1e4, se: 40 });
    expect(r.ok).toBe(true);
    const back = run({ solveFor: 'se', apType: 'none', source: 'magnetic', r: 0.05, f: 1e4, t: res(r, 't') });
    expect(res(back, 'se')).toBeCloseTo(40, 6);
  });
  it('L → SE → L', () => {
    const r = run({ solveFor: 'len', f: 3e8, n: 9, se: 30 });
    const back = run({ solveFor: 'se', f: 3e8, n: 9, len: res(r, 'len') });
    expect(res(back, 'se')).toBeCloseTo(30, 6);
  });
  it('waveguide-below-cutoff length solve', () => {
    const r = run({ solveFor: 'len', f: 2e9, apType: 'wbc', shape: 'round', n: 50, depth: 0.01, se: 60 });
    const back = run({ solveFor: 'se', f: 2e9, apType: 'wbc', shape: 'round', n: 50, depth: 0.01, len: res(r, 'len') });
    expect(res(back, 'se')).toBeCloseTo(60, 6);
  });
});

describe('Shielding effectiveness — review regressions', () => {
  it('any thickness works (plane wave, 1 MHz Cu, 10 dB): the thinnest accepted sheet is returned with a note, not an error', () => {
    for (const p of [{ source: 'plane' as const, f: 1e6 }, { source: 'electric' as const, r: 0.01, f: 1e3 }]) {
      const r = run({ ...p, solveFor: 't', metal: 'Copper', sigma: SIGMA_CU, mur: 1, apType: 'none', se: 10 });
      expect(r.ok).toBe(true);
      expect(res(r, 't')).toBe(1e-9);
      expect(r.notes.some((n) => /Any sheet meets the target/.test(n) && !/electric/.test(n))).toBe(true);
    }
  });
  it('the aperture-limit explanation includes the waveguide term', () => {
    const r = run({ solveFor: 't', apType: 'wbc', len: 0.01, depth: 0.01, f: 1e9, se: 80 });
    expect(JSON.stringify(r.errorDetail)).toMatch(/\+ A_wg = 23\.5 dB − 0\.0 dB \+ 27\.2 dB = 50\.7 dB/);
  });
});

describe('Shielding effectiveness — errors (§5b)', () => {
  const cases: [Partial<SeState>, string][] = [
    [{ f: NaN }, 'Frequency is not a number.'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ sigma: 0 }, 'Conductivity must be more than 0.'],
    [{ mur: 0.5 }, 'Relative permeability (0.5) must be at least 1.'],
    [{ source: 'electric', r: 0 }, 'Source distance must be more than 0.'],
    [{ len: 0 }, 'Longest dimension must be more than 0.'],
    [{ n: 0 }, 'Number of apertures must be a whole number of at least 1.'],
    [{ apType: 'wbc', depth: -1 }, 'Aperture depth cannot be negative.'],
    [{ t: 0 }, 'Sheet thickness must be more than 0.'],
    [{ solveFor: 't', se: 0 }, 'Shielding effectiveness must be more than 0 to solve for a size.'],
    [{ solveFor: 't', se: 60 }, 'The apertures alone let through too much: they limit the shielding to 43.5 dB, less than the 60.0 dB required.'],
    [{ solveFor: 't', source: 'magnetic', r: 0.01, f: 60, metal: 'Copper', sigma: SIGMA_CU, mur: 1, apType: 'none', se: 200 }, 'Even a 100 mm sheet gives only 101.1 dB, less than the required 200.0 dB.'],
    [{ solveFor: 'len', apType: 'none' }, 'Choose an aperture type to solve for the aperture length.'],
    [{ solveFor: 'len', t: 1e-9, se: 100 }, 'The solid sheet alone gives only 17.7 dB, less than the required 100.0 dB, even with no apertures.'],
    [{ solveFor: 'len', f: 1e9, n: 1e6, se: 50 }, 'With 1,000,000 apertures even 1 µm ones leak too much: together they give 43.5 dB, less than the required 50.0 dB.'],
    [{ solveFor: 'len', f: 1e9, n: 1, se: 135 }, 'Even a 1 µm aperture leaks too much at 1 GHz: it gives 103.5 dB, less than the required 135.0 dB.'],
    [{ solveFor: 't', se: 43.5196 }, 'The apertures alone let through too much: they limit the shielding to 43.516 dB, less than the 43.520 dB required.'],
    [{ solveFor: 'len', f: 1e3, se: 40 }, 'Apertures of any length up to 10 m meet the requirement (83.5 dB at 10 m).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('Shielding effectiveness — warnings and notes', () => {
  const has = (r: ReturnType<typeof run>, re: RegExp) => [...r.warnings, ...r.notes].some((w) => re.test(w));
  it('each validity warning fires', () => {
    expect(has(run({ source: 'electric', r: 100 }), /beyond λ\/2π/)).toBe(true);
    expect(has(run({ metal: 'Steel (SAE 1045)', sigma: 5.8e6, mur: 1000 }), /permeability of steel/)).toBe(true);
    expect(has(run({ source: 'magnetic', r: 0.01, f: 60, apType: 'none' }), /barely reflected/)).toBe(true);
    expect(has(run({ t: 1e-7 }), /thinner than one skin depth/)).toBe(true);
    expect(has(def.compute({ ...def.defaults(), sigma: 100, f: 1e11 }), /not a good conductor/)).toBe(true);
    expect(has(run({ len: 2 }), /resonate and give no shielding/)).toBe(true);
    expect(has(run({ apType: 'wbc', len: 0.01, f: 1e10 }), /more than half the waveguide cutoff/)).toBe(true);
    expect(has(run({ n: 1e6 }), /less than 0 dB/)).toBe(true);
    expect(has(run({ source: 'magnetic', r: 0.1 }), /far-field \(plane-wave\) estimate/)).toBe(true);
    expect(has(run({}), /apertures set the shielding/)).toBe(true);
    expect(has(run({ apType: 'none' }), /theoretical/)).toBe(true);
  });
  it('defaults raise no warnings', () => expect(run({}).warnings).toEqual([]));
});

describe('Shielding effectiveness — examples, sync and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      checkReport(r);
    }
  });
  it('defaults: 10 mm slot at 100 MHz → 43.5 dB', () => expect(res(run({}), 'se')).toBeCloseTo(20 * Math.log10(C_LIGHT / 1e8 / 0.02), 3));
  it('preset sync falls back to Custom; len solve leaves with no aperture', () => {
    const s = { ...def.defaults(), sigma: 3e7 };
    def.sync!(s);
    expect(s.metal).toBe('Custom');
    const t = { ...def.defaults(), solveFor: 'len' as const, apType: 'none' as const };
    def.sync!(t);
    expect(t.solveFor).toBe('se');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 4242, (st, rnd) => {
      if (rnd() < 0.6) st.se = 1 + 150 * rnd();
    });
    expect(ok).toBeGreaterThan(150);
  });
});
