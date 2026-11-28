import { describe, expect, it } from 'vitest';
import { def, type CsState } from '@/calculators/cable-shield-effectiveness/def';
import { braidParams, diffusion, ellipKE, transferImpedance, wireInductance } from '@/calculators/cable-shield-effectiveness/model';
import { checkReport, fuzz, res } from './fuzz-gen3';

const run = (p: Partial<CsState>) => def.compute({ ...def.defaults(), ...p });
const MU0 = 4e-7 * Math.PI;
const rad = (deg: number) => (deg * Math.PI) / 180;

describe('Cable shield — published values', () => {
  it('RG-58 (Démoulin, quoted by Verpoorte et al. 2018): Z_T ≈ 10 mΩ/m + jω·0.5 nH/m — the RG-58-style default is within 2×', () => {
    const p = braidParams({ d0: 2.95e-3, d: 0.127e-3, n: 7, c: 16, alpha: rad(30) }, 5.8e7);
    expect(p.r0 / 10e-3).toBeGreaterThan(0.5);
    expect(p.r0 / 10e-3).toBeLessThan(2);
    expect(p.lh / 0.5e-9).toBeGreaterThan(0.5);
    expect(p.lh / 0.5e-9).toBeLessThan(2);
    expect(p.coverage).toBeCloseTo(0.966, 3);
  });
  it('Schelkunoff tube: |γt/sinh γt| = 0.9784 at t = δ, and → 2√2·(t/δ)·e^(−t/δ) for thick walls', () => {
    const z = diffusion(1, 1);
    expect(Math.hypot(z.re, z.im)).toBeCloseTo(0.97843, 4);
    const thick = diffusion(12, 1);
    expect(Math.hypot(thick.re, thick.im) / (2 * Math.SQRT2 * 12 * Math.exp(-12))).toBeCloseTo(1, 8);
  });
  it('elliptic integrals: K(0) = E(0) = π/2, K(1/√2) = 1.854075, E(1/√2) = 1.350644 (Abramowitz & Stegun table 17.1)', () => {
    expect(ellipKE(0).K).toBeCloseTo(Math.PI / 2, 14);
    expect(ellipKE(0).E).toBeCloseTo(Math.PI / 2, 14);
    expect(ellipKE(Math.SQRT1_2).K).toBeCloseTo(1.8540747, 6);
    expect(ellipKE(Math.SQRT1_2).E).toBeCloseTo(1.3506439, 6);
  });
  it('Vance hole inductance is continuous at 45° and equals (πμ₀/6C)(1 − K)^{3/2}·4/π there', () => {
    const g = { d0: 3e-3, d: 0.127e-3, n: 6, c: 16 };
    const at = braidParams({ ...g, alpha: rad(45) }, 5.8e7);
    expect(at.lh).toBeCloseTo(((Math.PI * MU0) / (6 * 16)) * (1 - at.coverage) ** 1.5 * (4 / Math.PI), 20);
    const lo = braidParams({ ...g, alpha: rad(45 - 1e-6) }, 5.8e7).lh;
    const hi = braidParams({ ...g, alpha: rad(45 + 1e-6) }, 5.8e7).lh;
    expect(lo / at.lh).toBeCloseTo(1, 5);
    expect(hi / at.lh).toBeCloseTo(1, 5);
  });
  it('Python reference (polarizability route, Simpson elliptic integrals) — 3 points', () => {
    const a = run({ solveFor: 'v', shield: 'braid', metal: 'Custom', sigma: 19650047.44, d0: 0.01916136285, d: 0.000279159193, n: 10, c: 16, alpha: 20.80721785, len: 1.349630341, f: 1943583.398, iS: 0.01026355897, term: '360' });
    expect(res(a, 'v') / 0.001731673164 - 1).toBeLessThan(1e-9);
    expect(res(a, 'ztIm') / 0.1250029467 - 1).toBeLessThan(1e-9);
    const b = run({ solveFor: 'len', shield: 'braid', metal: 'Custom', sigma: 14528862.48, d0: 0.003316153456, d: 9.575191757e-5, n: 5, c: 16, alpha: 26.54058259, f: 13055544.39, iS: 0.001677583993, term: '360', v: 0.0001152911861 });
    expect(Math.abs(res(b, 'len') / 0.08686015778 - 1)).toBeLessThan(1e-9);
    const c = run({ solveFor: 'lPig', shield: 'foil', metal: 'Custom', sigma: 37776565.69, d0: 0.00939545466, tw: 0.0003051222958, len: 0.2459664948, f: 2047.007916, iS: 0.0004240384997, term: 'pig1', dPig: 0.0004789330049, v: 3.954950386e-7 });
    expect(Math.abs(res(c, 'lPig') / 0.04840300894 - 1)).toBeLessThan(1e-9);
  });
  it('pigtail: straight-wire partial inductance (μ₀ℓ/2π)(ln(2ℓ/r) − 1), 25 mm × 1 mm ≈ 18 nH', () => {
    expect(wireInductance(25e-3, 1e-3)).toBeCloseTo(2e-7 * 25e-3 * (Math.log(100) - 1), 20);
    expect(wireInductance(25e-3, 1e-3)).toBeCloseTo(18.03e-9, 11);
    expect(wireInductance(0.5e-3, 1e-3)).toBe(0);
  });
});

describe('Cable shield — physics sanity', () => {
  it('a tube gets better with frequency, a braid gets worse', () => {
    const tube = { kind: 'tube' as const, sigma: 5.8e7, d0: 3e-3, d: 0, n: 0, c: 0, alpha: 0, tw: 0.3e-3 };
    const braid = { kind: 'braid' as const, sigma: 5.8e7, d0: 2.95e-3, d: 0.127e-3, n: 7, c: 16, alpha: rad(30), tw: 0 };
    const mag = (s: typeof tube | typeof braid, f: number) => Math.hypot(transferImpedance(s, f).zt.re, transferImpedance(s, f).zt.im);
    expect(mag(tube, 1e8)).toBeLessThan(mag(tube, 1e5));
    expect(mag(braid, 1e8)).toBeGreaterThan(mag(braid, 1e5));
    expect(mag(braid, 1)).toBeCloseTo(transferImpedance(braid, 1).rdc, 6);
  });
  it('higher coverage leaks less: (1 − K)^{3/2}', () => {
    const a = braidParams({ d0: 3e-3, d: 0.127e-3, n: 5, c: 16, alpha: rad(30) }, 5.8e7);
    const b = braidParams({ d0: 3e-3, d: 0.127e-3, n: 7, c: 16, alpha: rad(30) }, 5.8e7);
    expect(b.coverage).toBeGreaterThan(a.coverage);
    expect(b.lh).toBeLessThan(a.lh);
  });
  it('pigtails raise the coupling; 360° bonds give V = |Z_T|·ℓ·I_s', () => {
    const r360 = run({ term: '360' });
    expect(res(r360, 'v')).toBeCloseTo(res(r360, 'zt') * 1 * 10e-3, 15);
    expect(res(run({}), 'v')).toBeGreaterThan(res(r360, 'v') * 10);
    expect(res(run({ term: 'pig2' }), 'v')).toBeGreaterThan(res(run({}), 'v'));
  });
});

describe('Cable shield — solve round trips', () => {
  for (const [mode, key, extra] of [
    ['len', 'len', { term: '360', v: 1e-4 }],
    ['lPig', 'lPig', { v: 2e-3 }],
    ['iS', 'iS', { v: 1e-3 }],
  ] as const) {
    it(`${mode} → V → ${mode}`, () => {
      const r = run({ ...extra, solveFor: mode });
      expect(r.ok, r.error).toBe(true);
      const back = run({ ...extra, solveFor: 'v', [key]: res(r, key) });
      expect(res(back, 'v') / extra.v).toBeCloseTo(1, 6);
    });
  }
});

describe('Cable shield — review regressions', () => {
  it('longest cable: a foil that alone exceeds the limit is blamed, not the small pigtail', () => {
    const r = run({ solveFor: 'len', shield: 'foil', tw: 5e-6, d0: 1e-3, f: 1e3, lPig: 3e-3, iS: 1, v: 100e-6 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('Even a 1 mm cable couples 1.092 mV, more than the allowed 100 µV.');
    expect(JSON.stringify(r.errorDetail)).toMatch(/pigtail alone would couple only/);
  });
});

describe('Cable shield — mode-switch regressions', () => {
  it('foil + pigtail, ◎ on the length from the analysis keeps 1 m (V is not monotonic in ℓ there)', () => {
    const a = run({ shield: 'foil' });
    const r = run({ shield: 'foil', solveFor: 'len', v: res(a, 'v') });
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'len')).toBe(1);
  });
  it('longest cable is the upper end of the range that meets the limit', () => {
    const r = run({ shield: 'foil', solveFor: 'len', v: 11.2e-3 });
    expect(r.ok, r.error).toBe(true);
    const v = (len: number) => res(run({ shield: 'foil', len }), 'v');
    expect(v(res(r, 'len'))).toBeCloseTo(11.2e-3, 12);
    expect(v(res(r, 'len') * 1.01)).toBeGreaterThan(11.2e-3);
  });
});

describe('Cable shield — errors (§5b)', () => {
  const cases: [Partial<CsState>, string][] = [
    [{ f: NaN }, 'Frequency is not a number.'],
    [{ sigma: 0 }, 'Conductivity must be more than 0.'],
    [{ d0: 0 }, 'Diameter under shield must be more than 0.'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ zc: 0 }, 'Circuit impedance must be more than 0.'],
    [{ vf: 0 }, 'Velocity factor must be more than 0.'],
    [{ d: 0 }, 'Braid wire diameter must be more than 0.'],
    [{ shield: 'foil', tw: 0 }, 'Wall thickness must be more than 0.'],
    [{ n: 0 }, 'Wires per carrier must be a whole number of at least 1.'],
    [{ c: 1 }, 'Carriers must be a whole number of at least 2.'],
    [{ alpha: 90 }, 'Weave angle (90°) must be between 0° and 90°.'],
    [{ c: 32, n: 12 }, 'The braid carriers overlap: 32 carriers of 12 wires (1.52 mm wide) need more room than the shield circumference allows.'],
    [{ solveFor: 'len', v: 0 }, 'Coupled voltage must be more than 0 to solve.'],
    [{ solveFor: 'len', v: 1e-3 }, 'The pigtails alone couple 11.33 mV, more than the allowed 1 mV, whatever the cable length.'],
    [{ solveFor: 'len', term: '360', v: 1e-9 }, 'Even a 1 mm cable couples 188.5 nV, more than the allowed 1 nV.'],
    [{ solveFor: 'len', term: '360', v: 100 }, 'A cable of any length up to 10 km stays below the allowed 100 V.'],
    [{ solveFor: 'lPig', term: '360' }, 'Choose a pigtail termination to solve for the pigtail length.'],
    [{ solveFor: 'lPig', v: 1e-6 }, 'The cable shield alone couples 188.5 µV, more than the allowed 1 µV, even with no pigtail.'],
    [{ solveFor: 'lPig', v: 10 }, 'A pigtail of any length up to 1 m keeps the coupled voltage below 10 V.'],
    [{ solveFor: 'lPig', shield: 'tube', tw: 1e-3, f: 1e10, iS: 1, dPig: 1e-5, v: 1 }, 'Even the shortest pigtail couples more than the allowed 1 V.'],
    [{ solveFor: 'iS', shield: 'tube', tw: 1e-3, f: 1e9, term: '360', v: 1e-3 }, 'Any shield current up to 10 kA keeps the coupled voltage below 1 mV.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('Cable shield — warnings and notes', () => {
  const has = (r: ReturnType<typeof run>, re: RegExp) => [...r.warnings, ...r.notes].some((w) => re.test(w));
  it('each warning fires', () => {
    expect(has(run({ f: 100e6 }), /electrically long/)).toBe(true);
    expect(has(run({ zc: 0.1, len: 100, f: 1e5 }), /weak-coupling assumption/)).toBe(true);
    expect(has(run({ n: 2 }), /Optical coverage is only/)).toBe(true);
    expect(has(run({ f: 30e6, len: 0.5 }), /braid Z_T is likely LOW/)).toBe(true);
    expect(has(run({ lPig: 1e-3, dPig: 10e-3 }), /L_p shown as 0 H/)).toBe(true);
    expect(has(run({ shield: 'foil' }), /overlap seam/)).toBe(true);
    expect(has(run({ shield: 'tube', tw: 1e-3 }), /thin-wall formula is approximate/)).toBe(true);
    expect(has(run({ lPig: 2e-3 }), /pigtail is short/)).toBe(true);
    expect(has(run({}), /raises the coupling by/)).toBe(true);
    expect(has(run({ shield: 'tube', tw: 1e-3, f: 1e9, term: '360' }), /skin depths thick: the diffusion leakage/)).toBe(true);
  });
  it('defaults raise no warnings', () => expect(run({}).warnings).toEqual([]));
});

describe('Cable shield — examples, sync and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      checkReport(r);
    }
  });
  it('sync: metal → Custom on edit; pigtail solve leaves with a 360° bond', () => {
    const s = { ...def.defaults(), sigma: 4e7 };
    def.sync!(s);
    expect(s.metal).toBe('Custom');
    const t = { ...def.defaults(), solveFor: 'lPig' as const, term: '360' as const };
    def.sync!(t);
    expect(t.solveFor).toBe('v');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 777, (st, rnd) => {
      st.n = 1 + Math.floor(rnd() * 10);
      st.c = 8 + 2 * Math.floor(rnd() * 12);
      if (rnd() < 0.6) st.v = 10 ** (-6 + 4 * rnd());
    });
    expect(ok).toBeGreaterThan(150);
  });
});
