import { describe, expect, it } from 'vitest';
import { def, type RadioPathState } from '@/calculators/radio-path/def';
import { bulge, effRadius, fresnelCS, fresnelRadius, h1ForRay, horizonArc, horizonSlant, knifeEdgeApprox, knifeEdgeLoss, path, radioHorizon, rayHeight } from '@/calculators/radio-path/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<RadioPathState>) => def.compute({ ...def.defaults(), ...p });
const runC = (p: Partial<RadioPathState>) => runCompute(def, { ...def.defaults(), ...p } as any);

describe('radio path — model against published values', () => {
  it('Fresnel integrals: A&S Table 7.7 values C(1), S(1), C(2), S(2), C(5)', () => {
    expect(fresnelCS(1).c).toBeCloseTo(0.7798934, 7);
    expect(fresnelCS(1).s).toBeCloseTo(0.4382591, 7);
    expect(fresnelCS(2).c).toBeCloseTo(0.4882534, 7);
    expect(fresnelCS(2).s).toBeCloseTo(0.3434157, 7);
    expect(fresnelCS(5).c).toBeCloseTo(0.5636312, 7);
    expect(fresnelCS(-1).c).toBeCloseTo(-0.7798934, 7);
    // series and continued fraction meet at x = 1.5
    expect(Math.abs(fresnelCS(1.5 - 1e-9).c - fresnelCS(1.5 + 1e-9).c)).toBeLessThan(1e-8);
  });
  it('knife edge: J(0) = 6.02 dB (half the field), J → 0 dB far below the ray, 13 + 20 log v deep in the shadow', () => {
    expect(knifeEdgeLoss(0)).toBeCloseTo(20 * Math.log10(2), 10);
    expect(Math.abs(knifeEdgeLoss(-200))).toBeLessThan(0.05);
    expect(knifeEdgeLoss(1e4) - 80).toBeCloseTo(20 * Math.log10(Math.PI * Math.SQRT2), 4);
    expect(knifeEdgeApprox(-0.78)).toBe(0);
  });
  it('knife edge: independent Python values (Simpson integration of eq. 30)', () => {
    expect(knifeEdgeLoss(-1)).toBeCloseTo(-1.001046037915215, 7);
    expect(knifeEdgeLoss(1)).toBeCloseTo(13.864105413629122, 7);
    expect(knifeEdgeLoss(2.739)).toBeCloseTo(21.742099760753582, 7);
    expect(knifeEdgeLoss(5)).toBeCloseTo(26.936197939084767, 7);
  });
  it('knife edge: the P.526 eq. 31 approximation stays within 0.15 dB of the exact loss for v > −0.7', () => {
    for (let v = -0.7; v < 20; v += 0.01) expect(Math.abs(knifeEdgeLoss(v) - knifeEdgeApprox(v))).toBeLessThan(0.15);
  });
  it('Rappaport ex. 4.8 (2nd ed.): λ = 1/3 m, edge 25 m above a 1 km + 1 km path → v = 2.74, about 22 dB', () => {
    const r = run({ f: 3 * 299792458, d: 2e3, atm: 'custom', k: 100, h1: 50, h2: 50, x: 1e3, ho: 75 });
    expect(r.ok).toBe(true);
    expect(val(r, 'v')).toBeCloseTo(2.74, 2);
    expect(val(r, 'loss')).toBeGreaterThan(21.5);
    expect(val(r, 'loss')).toBeLessThan(22.5);
    expect(r.status?.text).toBe('OBSTRUCTED');
  });
  it('P.526-16 eq. 3 practical form 550√(d₁d₂/(d f)) (km, MHz) matches eq. 2 within its 0.45 % rounding', () => {
    const r = fresnelRadius(1, 299792458 / 5.8e9, 4e3, 6e3);
    const prac = 550 * Math.sqrt((4 * 6) / (10 * 5800));
    expect(r / prac - 1).toBeCloseTo(Math.sqrt(299792458 / 1e3) / 550 - 1, 10);
  });
  it('radio horizon: Freeman’s 4.12√h km (k = 4/3) and 3.57√h km (k = 1) rules for h = 100 m', () => {
    expect(radioHorizon(100) / 1e3).toBeCloseTo(4.12 * 10, 0);
    expect(radioHorizon(100, 1) / 1e3).toBeCloseTo(3.57 * 10, 0);
    // tangent length vs ground distance: 0.8 % apart at 100 km height
    const ae = effRadius(4 / 3);
    expect(horizonSlant(100e3, ae) / horizonArc(100e3, ae) - 1).toBeCloseTo(0.0077, 3);
  });
  it('exact ray geometry tends to the parabolic P.530 profile: bulge x(d−x)/(2aₑ), ray straight between the tops', () => {
    const ae = effRadius(4 / 3);
    const P = path(25e3, 40, 15, ae);
    expect(bulge(P, 10e3)).toBeCloseTo((10e3 * 15e3) / (2 * ae), 5);
    expect(rayHeight(P, 10e3)).toBeCloseTo(40 - 25 * 0.4 - (10e3 * 15e3) / (2 * ae), 4);
    const Q = path(300e3, 10, 10e3, ae);
    expect(bulge(Q, 150e3) / ((150e3 * 150e3) / (2 * ae)) - 1).toBeLessThan(1e-4);
  });
  it('h1ForRay inverts rayHeight exactly', () => {
    const P = path(30e3, 123, 45, effRadius(0.8));
    const H = rayHeight(P, 12e3);
    expect(h1ForRay(P, 12e3, H)).toBeCloseTo(123, 8);
  });
});

describe('radio path — page values', () => {
  it('defaults: Python reference (Cartesian geometry, Simpson Fresnel integrals)', () => {
    const r = run({});
    expect(r.ok).toBe(true);
    expect(val(r, 'clr')).toBeCloseTo(77.10044092791573, 6);
    expect(val(r, 'dlos')).toBeCloseTo(43185.0945541378, 5);
    expect(val(r, 'loss')).toBeCloseTo(-1.238732232849891, 7);
    expect(val(r, 'rayH')).toBeCloseTo(26.587343538179994, 8);
    expect(r.status?.text).toBe('CLEAR');
    expect(r.warnings).toEqual([]);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = runC(ex.state);
      expect(r.ok, ex.id + ' ' + r.error).toBe(true);
    }
  });
  it('examples give their teaching result', () => {
    const st = (id: string) => def.examples!.find((e) => e.id === id)!.state;
    expect(val(run(st('p530')), 'clr')).toBeCloseTo(100, 8);
    const los = run(st('los50'));
    expect(val(los, 'dlos')).toBeCloseTo(50e3, 6);
    expect(los.status?.text).toBe('PARTLY CLEAR');
    expect(run(st('lora')).status?.text).toBe('OBSTRUCTED');
    expect(run(st('adsb')).warnings.some((w) => w.includes('above 3 km'))).toBe(true);
    expect(run(st('lowk')).status?.text).toBe('CLEAR'); // judged at its own 30 % rule
  });
  it('round trip: every solve recovers the analysed value to 1e-6', () => {
    const base = runC({ d: 30e3, x: 12e3, h1: 45, h2: 70, ho: 20, atm: 'custom', k: 0.9, f: 2.4e9 });
    const c0 = val(base, 'clr');
    const dl0 = val(base, 'dlos');
    for (const [sf, key, ref] of [['h1', 'h1', 45], ['h2', 'h2', 70], ['ho', 'ho', 20], ['h1los', 'h1', 45], ['h2los', 'h2', 70]] as const) {
      const st: any = { ...def.defaults(), d: 30e3, x: 12e3, h1: 45, h2: 70, ho: 20, atm: 'custom', k: 0.9, f: 2.4e9, clr: c0, p: c0, dlos: dl0, solveFor: sf };
      st[key] = 999;
      const r = runCompute(def, st);
      expect(r.ok, sf).toBe(true);
      expect(st[key] / ref - 1, sf).toBeLessThan(1e-9);
      expect(Math.abs(val(r, 'clr') - c0)).toBeLessThan(1e-6);
    }
  });
  it('a solved height at 0 m (grazing target) is not refused by rounding', () => {
    const base = run({ h1: 0, solveFor: 'clr' });
    const r = runC({ solveFor: 'h1', clr: val(base, 'clr'), h1: 10 });
    expect(r.ok).toBe(true);
    expect(val(r, 'h1')).toBeGreaterThanOrEqual(0);
    expect(val(r, 'h1')).toBeLessThan(1e-6);
    const b2 = run({ h2: 0 });
    const r2 = runC({ solveFor: 'h2los', dlos: val(b2, 'dlos') });
    expect(r2.ok).toBe(true);
    expect(val(r2, 'h2')).toBeLessThan(1e-6);
  });
});

describe('radio path — physics sanity and warnings', () => {
  it('clearance rises with either antenna and falls with the obstacle and with lower k', () => {
    const c = (p: Partial<RadioPathState>) => val(run(p), 'clr');
    expect(c({ h1: 40 })).toBeGreaterThan(c({ h1: 30 }));
    expect(c({ h2: 40 })).toBeGreaterThan(c({ h2: 25 }));
    expect(c({ ho: 20 })).toBeLessThan(c({ ho: 18 }));
    expect(c({ atm: 'sub', k: 2 / 3 })).toBeLessThan(c({}));
    expect(c({ atm: 'custom', k: 100 })).toBeGreaterThan(c({}));
  });
  it('the knife-edge loss falls as the clearance grows (until the first ripple)', () => {
    let last = Infinity;
    for (let ho = 40; ho >= 18; ho -= 1) {
      const j = val(run({ ho }), 'loss');
      expect(j).toBeLessThan(last);
      last = j;
    }
  });
  it('line of sight: the status turns to BEYOND HORIZON exactly past d_LOS', () => {
    const dl = val(run({ ho: 0 }), 'dlos');
    expect(run({ ho: 0, d: dl * 0.999, x: dl / 2 }).status?.text).not.toBe('BEYOND HORIZON');
    const r = run({ ho: 0, d: dl * 1.001, x: dl / 2 });
    expect(r.status?.text).toBe('BEYOND HORIZON');
    expect(r.warnings.some((w) => w.includes('beyond the line-of-sight distance'))).toBe(true);
    expect(val(r, 'worstEarth')).toBeLessThan(0);
  });
  it('warnings: partly clear, obstructed with angle, zone radius, steep ray, high antenna, low frequency, earth bulge', () => {
    const w = (p: Partial<RadioPathState>) => run(p).warnings.join(' | ');
    expect(w({ ho: 22 })).toContain('Only');
    expect(w({ ho: 22 })).toContain('100 % at k = 4/3');
    expect(w({ ho: 40 })).toContain('above the ray');
    expect(w({ f: 1e9, d: 100, x: 1, h1: 10, h2: 10, ho: 9 })).toContain('more than 10 %');
    expect(w({ d: 2e3, x: 1e3, h1: 10, h2: 10, ho: 300 })).toContain('more than about 12°');
    expect(w({ d: 1e3, x: 500, h1: 10, h2: 200, ho: 0 })).toContain('climbs');
    expect(w({ d: 300e3, x: 150e3, h1: 10, h2: 10e3, ho: 0 })).toContain('above 3 km');
    expect(w({ f: 10e6, fUnit: 'MHz', ho: 0 })).toContain('Below 30 MHz');
    expect(w({ d: 40e3, x: 5e3, h1: 30, h2: 30, ho: 0 })).toContain('earth bulge enters the Fresnel zone');
    expect(run({ ho: 0 }).warnings).toEqual([]);
  });
  it('zone n radius scales as √n; the atmosphere preset follows k (old-page tests ported)', () => {
    expect(val(run({ n: 4 }), 'rn') / val(run({ n: 1 }), 'rn')).toBeCloseTo(2, 12);
    const st: any = { ...def.defaults(), k: 1.5 };
    def.sync!(st);
    expect(st.atm).toBe('custom');
    expect(val(run({}), 'hMax')).toBeCloseTo(val(run({ solveFor: 'ho', p: 60 }), 'ho'), 9);
  });
  it('the required clearance sets the verdict: 77 % is CLEAR for 60 %, PARTLY CLEAR for the P.530 100 %', () => {
    expect(run({}).status?.text).toBe('CLEAR');
    const r = run({ p: 100 });
    expect(r.status?.text).toBe('PARTLY CLEAR');
    expect(r.warnings.join(' ')).toContain('less than the required 100 %');
    expect(r.results.find((x) => x.key === 'hMax')?.label).toBe('Highest obstacle for 100 % F₁');
  });
  it('60 % clearance reads CLEAR when solved exactly', () => {
    const r = run({ solveFor: 'ho', p: 60 });
    expect(r.status?.text).toBe('CLEAR');
  });
});

describe('radio path — errors', () => {
  const err = (p: Partial<RadioPathState>) => run(p).error;
  it('obstacle outside the path', () => {
    expect(err({ x: 12e3 })).toBe('The obstacle distance (12 km) must be less than the path length (10 km).');
    expect(err({ x: 10e3 })).toBe('The obstacle distance (10 km) must be less than the path length (10 km).');
  });
  it('path longer than half the effective earth', () => {
    expect(err({ atm: 'custom', k: 0.3, d: 7000e3, x: 3000e3 })).toBe('The path length (7000 km) is more than half way round the effective earth (6005 km at k = 0.3).');
  });
  it('bad numbers through the API', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ k: 0 })).toBe('Earth-radius factor must be more than 0.');
    expect(err({ f: -1 })).toBe('Frequency must be more than 0.');
    expect(err({ d: 0 })).toBe('Path length must be more than 0.');
    expect(err({ h1: -1 })).toBe('Antenna 1 height cannot be negative.');
    expect(err({ n: 1.5 })).toBe('Zone number must be a whole number of at least 1.');
    expect(err({ solveFor: 'zz' as any })).toBe('Unknown solve-for choice "zz".');
  });
  it('antenna height for a clearance: already over-clear at 0 m, or above 100 km', () => {
    expect(err({ solveFor: 'h1', x: 9e3, clr: -60 })).toBe('Even with antenna 1 at 0 m the clearance (58.2 % of F₁) is more than the target (−60 %).');
    expect(err({ solveFor: 'h2', clr: 1e6 })).toBe('Antenna 2 would have to be higher than 100 km to give a clearance of 1000000 %.');
  });
  it('highest obstacle: flat ground already too little, or above 100 km', () => {
    expect(err({ solveFor: 'ho', p: 300 })).toBe('Even flat ground (obstacle height 0 m) leaves less clearance (239 % of F₁) than the target (300 %).');
    expect(err({ p: -1 })).toBe('Required clearance cannot be negative.');
  });
  it('antenna height for a line-of-sight distance: other antenna already enough, or above 100 km', () => {
    expect(err({ solveFor: 'h1los', dlos: 10e3 })).toBe('Antenna 2 alone already sees farther (20.61 km) than the line-of-sight distance asked for (10 km).');
    expect(err({ solveFor: 'h2los', dlos: 3000e3 })).toBe('Antenna 2 would have to be higher than 100 km to see 3000 km far.');
  });
});

describe('radio path — fuzz through runCompute', () => {
  it('300+ random states: no throw, finite or null values, clean text, errors explained, valid inputs answered', () => {
    let seed = 99;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const sfs = ['clr', 'h1', 'h2', 'ho', 'h1los', 'h2los'] as const;
    const atms = ['std', 'none', 'sub', 'custom'] as const;
    let ok = 0;
    for (let i = 0; i < 420; i++) {
      const d = lu(1, 10e6);
      const st: any = {
        ...def.defaults(),
        solveFor: sfs[i % 6],
        atm: atms[Math.floor(rnd() * 4)],
        f: lu(1e6, 1e12),
        d,
        k: lu(0.1, 100),
        x: rnd() < 0.05 ? lu(1e-3, 10e6) : d * (0.001 + 0.998 * rnd()),
        h1: rnd() < 0.1 ? 0 : lu(1e-3, 100e3),
        h2: rnd() < 0.1 ? 0 : lu(1e-3, 100e3),
        ho: rnd() < 0.2 ? 0 : lu(1e-3, 100e3),
        clr: rnd() < 0.5 ? -200 + 500 * rnd() : (rnd() < 0.5 ? -1 : 1) * lu(1e-3, 1e13),
        dlos: rnd() * 25e6,
        p: rnd() * 200,
        n: 1 + Math.floor(rnd() * 20),
      };
      if (st.atm !== 'custom') st.k = { std: 4 / 3, none: 1, sub: 2 / 3 }[st.atm as 'std'];
      const r = runCompute(def, st);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
      }
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of [...s.x, ...s.y]) if (!Number.isFinite(y)) expect.fail(`${g.id}/${s.label} ${JSON.stringify(st)}`);
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
      if (!r.ok) {
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toMatch(/could not be calculated/);
      } else ok++;
      // valid analysis inputs are always answered
      const valid = st.x > 0 && st.x < st.d && st.d / (st.k * 6371e3) < Math.PI;
      if (st.solveFor === 'clr' && valid) expect(r.ok, JSON.stringify(st) + r.error).toBe(true);
      if (!valid) expect(r.ok).toBe(false);
      // recomputing gives the same answer
      if (r.ok) expect(runCompute(def, { ...st }).results.map((x) => x.display)).toEqual(r.results.map((x) => x.display));
    }
    expect(ok).toBeGreaterThan(120);
  });
});
