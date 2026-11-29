import { describe, expect, it } from 'vitest';
import { type PaState, def } from '@/calculators/power-amplifier-efficiency/def';
import { classMaxEff, conduction, rayleighAvgEff } from '@/calculators/power-amplifier-efficiency/model';
import { runCompute } from '@/core/calc/page';

type Rep = ReturnType<typeof def.compute>;
const res = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<PaState>) => def.compute({ ...def.defaults(), ...p } as PaState);
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const deg = (d: number) => (d * Math.PI) / 180;

describe('power amplifier efficiency', () => {
  it('Cripps ch. 3: class A 50 %, class B π/4, class C → 100 %, class F3 (π/4)(2/√3)', () => {
    expect(classMaxEff('A', 0)).toBeCloseTo(0.5, 14);
    expect(classMaxEff('B', 0)).toBeCloseTo(Math.PI / 4, 14);
    expect(conduction(deg(1)).eta).toBeGreaterThan(0.99999);
    expect(classMaxEff('F3', 0)).toBeCloseTo(0.9068996821171089, 12);
    // class B fundamental equals class A at the same I_max; DC current I_max/π
    expect(conduction(Math.PI).i1).toBeCloseTo(0.5, 14);
    expect(conduction(Math.PI).idc).toBeCloseTo(1 / Math.PI, 14);
  });

  it('matches the independent Python reference (Fourier integrals, numerical expectation)', () => {
    // Python: quadrature of the truncated cosine (pa_ref.py / ref_all.py)
    expect(conduction(deg(240)).eta).toBeCloseTo(0.6605105269371164, 12);
    expect(conduction(deg(150)).eta).toBeCloseTo(0.84431675795918, 12);
    expect(conduction(deg(30)).i1).toBeCloseTo(0.11022605622805473, 12);
    expect(conduction(deg(5)).eta).toBeCloseTo(0.9998096339614604, 12);
    expect(rayleighAvgEff(8).b).toBeCloseTo(0.35230610975336135, 12);
    expect(rayleighAvgEff(10).a).toBeCloseTo(0.04999773000351177, 12);
    const d = run({});
    expect(res(d, 'pae')).toBeCloseTo(46.11320111420554, 10);
    expect(res(d, 'pdiss')).toBeCloseTo(11.316227766016837, 12);
  });

  it('series branch matches an exact rational Taylor sum (review 2026-11-29: the α⁴ term of I_DC is 1/4480)', () => {
    // Python: 12-term Fraction series of 2 sin(α/2) − α cos(α/2) and α − sin α at α = 0.04 → coefficients
    // α³/12 · (1 − α²/40 + α⁴/4480); 1/5376 would be off by 9e-11 here
    const c = conduction(0.04);
    expect(c.idc / 0.004244103521167561).toBeCloseTo(1, 12);
    expect(c.i1 / 0.00848786752149067).toBeCloseTo(1, 12);
    expect(c.eta).toBeCloseTo(0.999960000876185, 12);
  });

  it('error text formats a long typed PAE (review 2026-11-29)', () => {
    expect(run({ solveFor: 'gain', pae: 49.77245330810547 }).error).toBe('The target PAE (49.77 %) is at or above the drain efficiency (47.6 %), which no finite gain can reach.');
    const r = run({ solveFor: 'idc', pae: 49.77245330810547 });
    expect(r.results.find((x) => x.key === 'idc')!.note).toMatch(/for PAE 49.77 %/);
  });

  it('series branch joins the closed form smoothly near 3°', () => {
    const a = conduction(0.0499999);
    const b = conduction(0.0500001);
    expect(Math.abs(a.eta - b.eta)).toBeLessThan(1e-9);
    expect(Math.abs(a.idc / b.idc - 1)).toBeLessThan(1e-5);
  });

  it('solve round trips for every unknown', () => {
    for (const base of [{}, { cls: 'C' as const, theta: 120, pout: 50, gain: 10, vdc: 50, idc: 3 }, { pout: 20, gain: 25, vdc: 3.4, idc: 0.06 }]) {
      const fwd = run({ ...base, solveFor: 'pae' });
      const pae = res(fwd, 'pae');
      const st = { ...def.defaults(), ...base } as PaState;
      expect(res(run({ ...st, solveFor: 'idc', pae }), 'idc') / st.idc).toBeCloseTo(1, 10);
      expect(res(run({ ...st, solveFor: 'pout', pae }), 'pout') - st.pout).toBeCloseTo(0, 10);
      expect(res(run({ ...st, solveFor: 'gain', pae }), 'gain') - st.gain).toBeCloseTo(0, 8);
    }
  });

  it('every error path reports its message', () => {
    const cases: [Partial<PaState>, string][] = [
      [{ vdc: 0 }, 'Supply voltage must be more than 0.'],
      [{ cls: 'AB', theta: 120 }, 'A class AB conduction angle must be between 180° and 360° (not 120°).'],
      [{ cls: 'C', theta: 200 }, 'A class C conduction angle must be 180° or less (not 200°).'],
      [{ solveFor: 'idc', pae: 0 }, 'The target power-added efficiency must be more than 0 %.'],
      [{ solveFor: 'idc', gain: -3, pae: 50 }, 'With a gain of -3 dB the amplifier adds no power, so no supply current gives a positive PAE.'],
      [{ solveFor: 'pout', gain: 0, pae: 50 }, 'With a gain of 0 dB the amplifier adds no power, so no output power gives a positive PAE.'],
      [{ solveFor: 'gain', pae: 50 }, 'The target PAE (50 %) is at or above the drain efficiency (47.6 %), which no finite gain can reach.'],
      [{ idc: 0.1 }, 'The output power (10 W) is more than the DC power (2.8 W) plus the drive power (316.2 mW) put together.'],
      [{ driver: true, gd: 20, pdcd: 0 }, 'The driver would have to deliver 316.2 mW from only 0 W of DC power and 3.162 mW of drive.'],
      [{ driver: true, pdcd: -1 }, 'Driver DC power cannot be negative.'],
      [{ solveFor: 'x' as any }, 'Unknown solve-for choice "x".'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('warnings: above class maximum, low gain, clipped PAPR', () => {
    expect(run({ cls: 'A', idc: 0.6 }).warnings.join(' ')).toMatch(/above the ideal maximum of class A/);
    expect(run({ gain: 3 }).warnings.join(' ')).toMatch(/Gain below 6 dB/);
    expect(run({ gain: -2 }).warnings.join(' ')).toMatch(/adds no power/);
    expect(run({ papr: 3 }).warnings.join(' ')).toMatch(/heavily clipped/);
    expect(run({}).warnings).toEqual([]);
  });

  it('physics: PAE < η_D for finite gain, back-off curves fall, line-up below the PA alone', () => {
    const d = run({ driver: true, gd: 15, pdcd: 2 });
    expect(res(d, 'paeAt') ?? res(d, 'pae')).toBeLessThan(res(d, 'etaD'));
    expect(res(d, 'etaAll')).toBeLessThan(res(d, 'etaTot'));
    expect(res(run({ obo: 10 }), 'etaBbo')).toBeLessThan(res(run({ obo: 3 }), 'etaBbo'));
    // average class-B efficiency beats a constant back-off equal to the PAPR (≈ 2/√π for large PAPR)
    expect(res(run({ papr: 14 }), 'etaBavg') / (100 * (Math.PI / 4) * 10 ** (-14 / 20))).toBeCloseTo(2 / Math.sqrt(Math.PI), 3);
    // η_max rises monotonically as the conduction angle shrinks
    let prev = 0;
    for (let a = 360; a >= 2; a -= 2) {
      const e = conduction(deg(a)).eta;
      expect(e).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = e;
    }
  });

  it('examples compute, the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      // every example is a full state (review 2026-11-29): compute it without merging defaults
      const r = def.compute(ex.state as PaState);
      expect(r.ok, ex.id).toBe(true);
      expect(r.warnings, ex.id).toEqual([]);
    }
  });

  it('fuzz: 400 random states through runCompute stay finite and recompute stably', () => {
    const r = rng(7);
    const U = (a: number, b: number) => a + (b - a) * r();
    const L = (a: number, b: number) => a * (b / a) ** r();
    const cls = ['A', 'AB', 'B', 'C', 'E', 'F', 'F3'] as const;
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const c = cls[i % 7];
      const st: PaState = {
        ...def.defaults(),
        solveFor: (['pae', 'idc', 'pout', 'gain'] as const)[i % 4],
        cls: c,
        theta: c === 'AB' ? U(181, 359) : c === 'C' ? U(1, 179) : U(1, 360),
        pout: U(-30, 90),
        gain: U(-30, 60),
        vdc: L(0.01, 1e4),
        idc: L(1e-6, 1e4),
        pae: U(-50, 100),
        driver: r() < 0.3,
        gd: U(0, 60),
        pdcd: L(1e-3, 1e5),
        obo: U(0, 40),
        papr: U(0, 20),
      };
      const rep = runCompute(def as any, st);
      if (!rep.ok) {
        expect(rep.error).toBeTruthy();
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite) && s.x.every(Number.isFinite), g.id).toBe(true);
      const rep2 = def.compute({ ...st });
      expect(rep2.ok).toBe(true);
      expect(res(rep2, 'etaD') / res(rep, 'etaD')).toBeCloseTo(1, 9);
    }
    expect(ok).toBeGreaterThan(120);
  });
});
