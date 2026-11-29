import { describe, expect, it } from 'vitest';
import { analyse as ciAnalyse } from '@/calculators/controlled-impedance/model';
import { type CpwState, def } from '@/calculators/coplanar-waveguide/def';
import { analyse } from '@/calculators/coplanar-waveguide/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<CpwState>) => def.compute({ ...def.defaults(), ...p } as CpwState);
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ETA0 = 1.25663706212e-6 * 299792458;

describe('Coplanar waveguide — exact limits and reference values', () => {
  it('Wen 1969: CPW in air with k = 1/√2 has K(k′)/K(k) = 1, so Z₀ = 30π Ω exactly; on a thick substrate εeff → (εr + 1)/2', () => {
    // W/(W + 2G) = 1/√2 → G = W(√2 − 1)/2
    const w = 1e-3;
    const g = (w * (Math.SQRT2 - 1)) / 2;
    const air = analyse({ kind: 'cpw', w, g, h: 1, t: 0, er: 1, hc: null });
    expect(air.z0).toBeCloseTo(ETA0 / 4, 9); // 30π with η₀ = 120π → η₀/4
    const thick = analyse({ kind: 'cpw', w, g, h: 10, t: 0, er: 9, hc: null });
    expect(thick.epsEff).toBeCloseTo(5, 6);
    expect(thick.z0).toBeCloseTo(ETA0 / 4 / Math.sqrt(5), 6);
  });
  it('grounded CPW agrees exactly with the controlled-impedance page’s CPWG model (with copper)', () => {
    for (const [w, g, h, t, er] of [
      [1e-3, 0.2e-3, 1.6e-3, 35e-6, 4.4],
      [0.3e-3, 0.15e-3, 0.2e-3, 18e-6, 3.66],
      [2e-3, 1e-3, 0.5e-3, 0, 10.2],
    ]) {
      const a = analyse({ kind: 'cpwg', w, g, h, t, er, hc: null });
      const b = ciAnalyse({ structure: 'cpwg', w, g, h, t, er } as any);
      expect(a.z0 / b.z0).toBeCloseTo(1, 14);
      expect(a.epsEff / b.epsEff).toBeCloseTo(1, 14);
    }
  });
  it('Python reference (own AGM code): defaults 49.7016 Ω / εeff 2.54657; alumina CPW W = 220.9 µm → 49.9989 Ω; lid at 0.5 mm 43.2426 Ω', () => {
    const d = run({});
    expect(val(d, 'z0')).toBeCloseTo(49.70163355845547, 9);
    expect(val(d, 'epsEff')).toBeCloseTo(2.546572980383631, 11);
    const a = analyse({ kind: 'cpw', w: 220.9e-6, g: 0.1e-3, h: 0.635e-3, t: 3e-6, er: 9.9, hc: null });
    expect(a.z0).toBeCloseTo(49.998884833016945, 9);
    expect(a.epsEff).toBeCloseTo(5.285364185280481, 11);
    expect(val(run({ cover: true, hc: 0.5e-3 }), 'z0')).toBeCloseTo(43.24256794776186, 8);
  });
  it('a distant cover changes nothing; a thick substrate under grounded CPW tends to plain CPW', () => {
    const base = { kind: 'cpwg' as const, w: 0.5e-3, g: 0.2e-3, h: 0.5e-3, t: 0, er: 3.5 };
    expect(analyse({ ...base, hc: 0.5 }).z0 / analyse({ ...base, hc: null }).z0).toBeCloseTo(1, 6);
    expect(analyse({ ...base, h: 0.05, hc: null }).z0 / analyse({ ...base, kind: 'cpw', h: 0.05, hc: null }).z0).toBeCloseTo(1, 3);
  });
  it('monotonic: Z₀ rises with G and falls with W', () => {
    const z = (p: Partial<CpwState>) => val(run(p), 'z0');
    expect(z({ g: 0.4e-3 })).toBeGreaterThan(z({ g: 0.3e-3 }));
    expect(z({ w: 1.2e-3 })).toBeLessThan(z({ w: 0.9e-3 }));
  });
});

describe('Coplanar waveguide — review: thickness model', () => {
  it('air CPW W 20 µm, G 10 µm, t 2 µm: C(t)/C(0) = 1.128 (field solve 1.147, Gupta 1.227)', () => {
    const g = { kind: 'cpw' as const, w: 20e-6, g: 10e-6, h: 1, er: 1, hc: null };
    const r = analyse({ ...g, t: 0 }).z0 / analyse({ ...g, t: 2e-6 }).z0; // C ∝ 1/Z₀ in air
    expect(r).toBeCloseTo(1.128, 3);
    expect(Math.abs(r - 1.147)).toBeLessThan(Math.abs(1.227 - 1.147));
  });
});

describe('Coplanar waveguide — solve round trips', () => {
  for (const sv of ['w', 'g', 'h'] as const)
    for (const kind of ['cpw', 'cpwg'] as const)
      it(`${kind}: solve ${sv} for 50 Ω then analyse gives 50 Ω`, () => {
        const st: any = { ...def.defaults(), kind, solveFor: sv, z0: 50, ...(kind === 'cpw' ? { er: 9.9, h: 0.635e-3, w: 0.2e-3, g: 0.1e-3 } : {}) };
        const r = runCompute(def, st);
        expect(r.ok, r.error).toBe(true);
        const back = run({ ...st, solveFor: 'z0' });
        expect(val(back, 'z0')).toBeCloseTo(50, 8);
      });
});

describe('Coplanar waveguide — errors, warnings, examples, fuzz', () => {
  it('unreachable target names the limit', () => {
    const r = run({ solveFor: 'g', z0: 400 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The target impedance (400 Ω) is above what any gap gives here (66.17 Ω at 50 mm).');
    const w = run({ solveFor: 'w', z0: 1 });
    expect(w.error).toMatch(/^The target impedance \(1 Ω\) is below what any strip width gives here/);
  });
  it('bad API inputs', () => {
    expect(run({ er: 0.5 }).error).toBe('Relative permittivity (0.5) cannot be less than 1.');
    expect(run({ g: 0 }).error).toBe('Gap must be more than 0.');
    expect(run({ t: Number.NaN }).error).toBe('Copper thickness is not a number.');
    expect(run({ kind: 'cpw', er: 1, solveFor: 'h' }).error).toBe('With a relative permittivity of 1 the substrate is air, so its height does not change the impedance of plain CPW.');
    expect(run({ er: 1 }).results.some((x) => x.key === 'fTE1')).toBe(false);
    // review: the cover does not make h matter for plain CPW with εr = 1
    expect(run({ kind: 'cpw', er: 1, cover: true, hc: 1e-3, solveFor: 'h' }).error).toBe('With a relative permittivity of 1 the substrate is air, so its height does not change the impedance of plain CPW.');
  });
  it('validity warnings: wide gap, thick copper, TE₁ cutoff', () => {
    expect(run({ g: 1e-3 }).warnings.some((w) => w.includes('more than 1.5× the substrate height'))).toBe(true);
    expect(run({ t: 0.2e-3, g: 0.3e-3 }).warnings.some((w) => w.includes('thick compared with the gap'))).toBe(true);
    expect(run({ f: 100e9 }).warnings.some((w) => w.includes('TE₁ surface-wave cutoff'))).toBe(true);
  });
  it('every example computes without warnings; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, e.id).toBe(true);
      expect(r.warnings, e.id).toEqual([]);
    }
  });
  it('fuzz: 360 random states through runCompute', () => {
    const r = rng(9);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * r());
    const sv: CpwState['solveFor'][] = ['z0', 'w', 'g', 'h'];
    for (let i = 0; i < 360; i++) {
      const st: any = {
        ...def.defaults(),
        kind: r() < 0.5 ? 'cpw' : 'cpwg',
        solveFor: sv[i % 4],
        z0: lg(0, 3),
        w: lg(-6, Math.log10(0.05)),
        g: lg(-6, Math.log10(0.05)),
        h: lg(-6, Math.log10(0.05)),
        t: r() < 0.3 ? 0 : lg(-7, -3),
        er: 1 + r() * 99,
        tanD: r() * 0.5,
        cover: r() < 0.3,
        hc: lg(-6, 0),
        f: lg(0, 12),
      };
      let rep!: CalcReport;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) expect(rep.errorDetail?.length).toBeGreaterThan(0);
      // analysis only fails when Z₀ itself leaves the 1–1000 Ω field range (core range guard)
      if (st.solveFor === 'z0' && !rep.ok) expect(rep.status?.text, JSON.stringify(st)).toBe('OUT OF RANGE');
      for (const it of rep.results) {
        expect(it.display).not.toMatch(/NaN|undefined|Infinity/);
        if (typeof it.value === 'number' && it.key !== 'fTE1') expect(Number.isFinite(it.value), it.key).toBe(true);
      }
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});
