import { describe, expect, it } from 'vitest';
import { CABLES, FITS, fitTable, logInterp } from '@/calculators/coax-loss/cables';
import { type CoaxLossState, def } from '@/calculators/coax-loss/def';
import { matchedLossFor, totalLossDb } from '@/calculators/coax-loss/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<CoaxLossState>) => def.compute({ ...def.defaults(), ...p } as CoaxLossState);
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Coax loss — data-sheet fits', () => {
  it('ANDREW LDF4-50A data sheet: 10.666 dB/100 m at 2000 MHz, 25.244 at 8800 MHz (fit within 0.2 %)', () => {
    const r = run({ cable: '½″ HELIAX LDF4-50A', f: 2e9 });
    expect(val(r, 'atten') / 10.666).toBeCloseTo(1, 2);
    expect(Math.abs(val(run({ cable: '½″ HELIAX LDF4-50A', f: 8.8e9 }), 'atten') / 25.244 - 1)).toBeLessThan(0.002);
  });
  it('Times LMR-400 data sheet: 3.9 dB/100 ft at 900 MHz, 6.8 dB/100 ft at 2.5 GHz (fit within 3 %)', () => {
    expect(Math.abs((val(run({ f: 900e6 }), 'atten') * 0.3048) / 3.9 - 1)).toBeLessThan(0.03);
    expect(Math.abs((val(run({ f: 2.5e9 }), 'atten') * 0.3048) / 6.8 - 1)).toBeLessThan(0.03);
  });
  it('Belden 8240 (RG-58) data sheet: 13.7 dB/100 ft at 900 MHz (fit within 3 %)', () => {
    expect(Math.abs((val(run({ cable: 'RG-58/U (Belden 8240)', f: 900e6 }), 'atten') * 0.3048) / 13.7 - 1)).toBeLessThan(0.03);
  });
  it('Python reference fits (independent least squares): RG-58 1.09501/0.013449, LMR-400 0.40293/0.000823, LDF4 0.21060/0.000624', () => {
    expect(FITS['RG-58/U (Belden 8240)'].k1).toBeCloseTo(1.09501, 4);
    expect(FITS['RG-58/U (Belden 8240)'].k2).toBeCloseTo(0.013449, 6);
    expect(FITS['LMR-400 (Times)'].k1).toBeCloseTo(0.40293, 4);
    expect(FITS['LMR-400 (Times)'].k2).toBeCloseTo(0.000823, 6);
    expect(FITS['½″ HELIAX LDF4-50A'].k1).toBeCloseTo(0.2106, 4);
  });
  it('every fit stays within 7.5 % of its data over the fitted range, k₂ ≥ 0', () => {
    for (const [k, f] of Object.entries(FITS)) {
      expect(Math.abs(f.maxErr), k).toBeLessThan(0.075);
      expect(f.k2, k).toBeGreaterThanOrEqual(0);
    }
    // a pure √f table is fitted exactly
    const fit = fitTable([[1, 1], [4, 2], [100, 10]], 1);
    expect(fit.k1).toBeCloseTo(1, 12);
    expect(fit.k2).toBeCloseTo(0, 12);
  });
  it('log interpolation hits the table points', () => {
    const t = CABLES['LMR-400 (Times)'].atten;
    expect(logInterp(t, 900)).toBeCloseTo(t[4][1], 12);
  });
});

describe('Coax loss — mismatched load (Pozar §2.7)', () => {
  it('matched load: total = matched loss; Python reference for VSWR 2 on 4.557 dB: 5.0102 dB', () => {
    expect(totalLossDb(3, 0)).toBeCloseTo(3, 12);
    const r = run(def.examples!.find((e) => e.id === 'rg58-vhf')!.state);
    expect(val(r, 'matched')).toBeCloseTo(0.30 * (1.09501 * Math.sqrt(146) + 0.013449 * 146), 3);
    // Python: 10·log10((x − g²/x)/(1 − g²)), x = 10^(A/10), g = 1/3
    const A = val(r, 'matched');
    const x = 10 ** (A / 10);
    expect(val(r, 'loss')).toBeCloseTo(10 * Math.log10((x - 1 / 9 / x) / (1 - 1 / 9)), 12);
    expect(val(r, 'loss')).toBeCloseTo(5.010, 2);
  });
  it('zero length loses nothing at any VSWR; the inverse is exact', () => {
    expect(totalLossDb(0, 0.8)).toBeCloseTo(0, 12);
    for (const g of [0, 0.2, 0.6, 0.95]) for (const L of [0.01, 1, 7.3, 40]) expect(totalLossDb(matchedLossFor(L, g), g)).toBeCloseTo(L, 10);
  });
  it('input VSWR is better than the load VSWR: |Γin| = |ΓL|·e^(−2αℓ)', () => {
    const r = run({ vswr: 3 });
    expect(val(r, 'vswrIn')).toBeLessThan(3);
    const gIn = (r.details as any).gammaIn;
    expect(gIn).toBeCloseTo(0.5 * 10 ** (-val(r, 'matched') / 10), 12);
  });
});

describe('Coax loss — solve round trips', () => {
  const cases: Partial<CoaxLossState>[] = [
    { source: 'cable', cable: 'LMR-240 (Times)', vswr: 1.5 },
    { source: 'custom', k1: 1.2, k2: 0.004, vswr: 1 },
    { source: 'geom', D: 2.95e-3, d: 0.81e-3, er: 2.25, tanD: 0.0004, sigma: 5.8e7, vswr: 2 },
  ];
  for (const c of cases)
    for (const sv of ['len', 'f'] as const)
      it(`${c.source}: solve ${sv} for 4 dB, then analysis gives 4 dB`, () => {
        const st: any = { ...def.defaults(), ...c, solveFor: sv, loss: 4, len: sv === 'f' ? 12 : 1, f: sv === 'len' ? 900e6 : 1e6 };
        const r = runCompute(def, st);
        expect(r.ok, r.error).toBe(true);
        expect(val(run({ ...st, solveFor: 'loss' }), 'loss')).toBeCloseTo(4, 9);
      });
});

describe('Coax loss — review regressions', () => {
  const powerWarn = (r: CalcReport) => r.warnings.some((w) => w.includes('maximum CW input power'));
  it('Belden 8216 (RG-174) at 100 MHz with 1 kW (limit 161 W) and 8267 (RG-213) at 1 GHz with 2 kW (limit 194 W) warn', () => {
    expect(powerWarn(run({ cable: 'RG-174/U (Belden 8216)', f: 100e6, pIn: 60 }))).toBe(true);
    expect(val(run({ cable: 'RG-174/U (Belden 8216)', f: 100e6 }), 'pMax')).toBeCloseTo(161, 6);
    expect(powerWarn(run({ cable: 'RG-213/U (Belden 8267)', f: 1e9, pIn: 63.01 }))).toBe(true);
    expect(val(run({ cable: 'RG-213/U (Belden 8267)', f: 4e9 }), 'pMax')).toBeCloseTo(110, 6);
  });
  it('the power check uses the forward power with a mismatched load', () => {
    const base = { cable: 'LMR-400 (Times)', f: 2.4e9, len: 1, pIn: 10 * Math.log10(300e3) };
    expect(powerWarn(run({ ...base, vswr: 1 }))).toBe(false);
    const r = run({ ...base, vswr: 3 });
    expect(powerWarn(r)).toBe(true);
    const gIn = (r.details as any).gammaIn;
    expect(val(r, 'pFwd')).toBeCloseTo(300 / (1 - gIn * gIn), 9);
  });
  it('RG-316 has a stated range (3 GHz), RG-58 is nominal 52 Ω', () => {
    expect(run({ cable: 'RG-316/U (Belden 83284)', f: 3.5e9 }).warnings.some((w) => w.includes('above the frequency range'))).toBe(true);
    expect(CABLES['RG-58/U (Belden 8240)'].z0).toBe(52);
  });
  it('delivered share is the power ratio, no voltage claim', () => {
    const r = run({ vswr: 2 });
    expect(val(r, 'delivered')).toBeCloseTo(10 ** (-val(r, 'loss') / 10), 14);
    expect(r.results.some((x) => x.key === 'vRatio')).toBe(false);
  });
});

describe('Coax loss — errors, warnings, examples, fuzz', () => {
  it('error messages', () => {
    expect(run({ solveFor: 'len', loss: 0 }).error).toBe('The loss limit must be more than 0 dB to find a length or frequency.');
    expect(run({ solveFor: 'f', loss: 0.01, len: 1e5 }).error).toBe('This 100 km cable already loses more than the limit (0.01 dB) at 1 kHz.');
    expect(run({ solveFor: 'f', loss: 900, len: 0.01 }).error).toBe('The loss stays below the limit (900 dB) up to 100 GHz, the highest frequency this page covers.');
    expect(run({ solveFor: 'len', loss: 1000, f: 1e3 }).error).toBe('The loss limit allows more than 1000 km of cable at 1 kHz.');
    expect(run({ source: 'custom', k1: 0, k2: 0 }).error).toBe('The conductor and dielectric terms cannot both be 0.');
    expect(run({ source: 'geom', D: 1e-3, d: 2e-3 }).error).toBe('The dielectric OD (1 mm) must be larger than the centre conductor OD (2 mm).');
    expect(run({ cable: 'RG-9999' }).error).toBe('Unknown cable “RG-9999”.');
    expect(run({ vswr: 0.5 }).error).toBe('Load VSWR (0.5) cannot be below 1.');
    expect(run({ source: 'custom', k1: 100, k2: 10, len: 1e5 }).error).toMatch(/^This run would lose more than 1000 dB \(/);
  });
  it('warnings: below the fitted range, above the rated frequency, over the power rating, above TE₁₁', () => {
    expect(run(def.examples!.find((e) => e.id === 'rg174-low')!.state).warnings[0]).toMatch(/below the fitted range/);
    expect(run({ f: 7e9 }).warnings.some((w) => w.includes('above the frequency range the data sheet gives'))).toBe(true);
    expect(run({ pIn: 60 }).warnings.some((w) => w.includes('maximum CW input power'))).toBe(true);
    expect(run({ source: 'geom', f: 30e9 }).warnings.some((w) => w.includes('TE₁₁ cutoff'))).toBe(true);
  });
  it('every example computes; the first equals the defaults; only the low-frequency one warns', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      expect(r.warnings.length > 0, e.id).toBe(e.id === 'rg174-low');
    }
  });
  it('fuzz: 360 random states through runCompute', () => {
    const r = rng(21);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * r());
    const names = Object.keys(CABLES);
    const sv: CoaxLossState['solveFor'][] = ['loss', 'len', 'f'];
    const src: CoaxLossState['source'][] = ['cable', 'custom', 'geom'];
    for (let i = 0; i < 360; i++) {
      const st: any = {
        ...def.defaults(),
        source: src[i % 3],
        solveFor: sv[Math.floor(i / 3) % 3],
        cable: names[Math.floor(r() * names.length)],
        k1: r() * 100,
        k2: r() * 10,
        d: lg(-6, -2),
        D: lg(-4.5, -1),
        er: 1 + r() * 19,
        tanD: r() * 0.1,
        sigma: lg(5, 9),
        f: lg(3, 11),
        len: lg(-3, 6),
        loss: r() * 1000,
        pIn: -200 + r() * 300,
        vswr: 1 + lg(-3, 2) * (r() < 0.3 ? 0 : 1),
      };
      if (st.vswr > 100) st.vswr = 100;
      let rep!: CalcReport;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) expect(rep.errorDetail?.length).toBeGreaterThan(0);
      for (const it of rep.results) {
        expect(it.display).not.toMatch(/NaN|undefined|Infinity/);
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
      }
      for (const t of rep.tables) for (const row of t.display ?? []) for (const c of Object.values(row)) expect(c).not.toMatch(/NaN|undefined|\de[-+]\d\d/);
      for (const it of rep.results) expect(`${it.display} ${it.note ?? ''}`).not.toMatch(/\de[-+]\d\d/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});
