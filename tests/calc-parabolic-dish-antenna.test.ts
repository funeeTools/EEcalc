import { describe, expect, it } from 'vitest';
import { def, type DishState } from '@/calculators/parabolic-dish-antenna/def';
import { C0, U3_UNIFORM, beamParams, besselJ0, feedEfficiency, ruze, theta0 } from '@/calculators/parabolic-dish-antenna/model';
import { runCompute } from '@/core/calc/page';

const D = def.defaults();
const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (st: Partial<DishState>) => def.compute({ ...D, ...st } as DishState);

/** Independent Python re-implementation (scratch): efficiencies by direct aperture integration over ρ (not the
 *  cot² formula), J₀ by its power series, −3 dB point by bisection. 60 random designs agree to 1e-8. */
const PY: [number, number, { taper: number; spill: number; ap: number; u3: number }][] = [
  [2, 0.4, { taper: 0.903039, spill: 0.915856, ap: 0.827054, u3: 1.80413 }],
  [4, 0.35, { taper: 0.665794, spill: 0.996412, ap: 0.663404, u3: 2.100627 }],
  [0, 10, { taper: 1.0, spill: 0.001249, ap: 0.001249, u3: 1.616429 }],
];

describe('dish: against the Python reference', () => {
  it('illumination, spillover, aperture efficiency, half-power u', () => {
    for (const [n, fd, ref] of PY) {
      const e = feedEfficiency(n, fd);
      expect(e.taper).toBeCloseTo(ref.taper, 5);
      expect(e.spill).toBeCloseTo(ref.spill, 5);
      expect(e.ap).toBeCloseTo(ref.ap, 5);
      expect(beamParams(n, fd).u3).toBeCloseTo(ref.u3, 5);
    }
  });
  it('defaults: 1.2 m at 11.7 GHz, f/D 0.4, −10 dB feed taper, 0.5 mm rms, 0.5 dB → 41.7038 dBi, 1.45253°', () => {
    const r = run({});
    expect(res(r, 'gain')).toBeCloseTo(41.703758, 4);
    expect(res(r, 'hpbw')).toBeCloseTo(1.452533, 4);
  });
});

describe('dish: published values', () => {
  it('Balanis §15.4.1: a cos² feed peaks at η_ap ≈ 0.83 near θ₀ = 66°, cos⁴ at ≈ 0.82 near 54°', () => {
    const best = (n: number) => {
      let b = [0, 0];
      for (let th = 30; th < 89; th += 0.25) {
        const e = feedEfficiency(n, 1 / (4 * Math.tan((th * Math.PI) / 360))).ap;
        if (e > b[0]) b = [e, th];
      }
      return b;
    };
    const [e2, t2] = best(2);
    expect(e2).toBeCloseTo(0.829, 3);
    expect(Math.abs(t2 - 66)).toBeLessThan(1);
    const [e4, t4] = best(4);
    expect(e4).toBeCloseTo(0.82, 2);
    expect(Math.abs(t4 - 54)).toBeLessThan(1);
  });
  it('uniform circular aperture: u₃ = 1.6163, first null 3.8317, first sidelobe −17.57 dB', () => {
    const b = beamParams(0, 1e4);
    expect(b.u3).toBeCloseTo(U3_UNIFORM, 3);
    expect(b.uNull!).toBeCloseTo(3.8317, 3);
    expect(b.slDb!).toBeCloseTo(-17.57, 1);
    expect(besselJ0(2.404825557695773)).toBeCloseTo(0, 10);
  });
  it('Ruze: ε = λ/16 costs 2.68 dB', () => {
    expect(10 * Math.log10(ruze(1 / 16, 1))).toBeCloseTo(-10 * Math.log10(Math.E) * (Math.PI / 4) ** 2, 10);
    expect(10 * Math.log10(ruze(1 / 16, 1))).toBeCloseTo(-2.68, 2);
  });
  it('geometry: f/D 0.25 puts the rim at 90°; depth D²/16F', () => {
    expect((theta0(0.25) * 180) / Math.PI).toBeCloseTo(90, 10);
    expect(res(run({}), 'depth')).toBeCloseTo((1.2 * 1.2) / (16 * 0.48), 12);
  });
});

describe('dish: solve round trips', () => {
  it('diameter for a target gain and for a target beamwidth, in both efficiency modes', () => {
    for (const effMode of ['feed', 'entered'] as const) {
      const st: any = { ...D, effMode, solveFor: 'gain', diam: 2.345 };
      runCompute(def, st);
      const { gain, hpbw } = st;
      for (const k of ['diam', 'diamBw'] as const) {
        const s2: any = { ...st, solveFor: k, diam: 1 };
        expect(runCompute(def, s2).ok).toBe(true);
        expect(s2.diam).toBeCloseTo(2.345, 9);
        expect(s2.gain).toBeCloseTo(gain, 9);
        expect(s2.hpbw).toBeCloseTo(hpbw, 9);
      }
    }
  });
  it('switching how the feed is given keeps the same feed', () => {
    const fld = def.fields.flatMap((s: any) => s.fields ?? []).find((f: any) => f.key === 'feedSpec') as any;
    const st: any = { ...D };
    const g = run(st).results.find((x) => x.key === 'gain')!.value as number;
    fld.apply('n', st);
    st.feedSpec = 'n';
    expect(res(run(st), 'gain')).toBeCloseTo(g, 4);
    fld.apply('taper', st);
    st.feedSpec = 'taper';
    expect(st.feedTaper).toBeCloseTo(-10, 4);
  });
});

describe('dish: physics sanity', () => {
  it('gain rises 6 dB per doubling of D; surface error and losses lower it', () => {
    expect(res(run({ diam: 2.4 }), 'gain') - res(run({}), 'gain')).toBeCloseTo(20 * Math.log10(2), 9);
    expect(res(run({ eps: 2e-3 }), 'gain')).toBeLessThan(res(run({}), 'gain'));
    expect(res(run({ lossDb: 1.5 }), 'gain')).toBeCloseTo(res(run({}), 'gain') - 1, 9);
  });
  it('a heavier taper widens the beam and lowers the sidelobes', () => {
    const a = run({ feedTaper: -6 });
    const b = run({ feedTaper: -16 });
    expect(res(b, 'hpbw')).toBeGreaterThan(res(a, 'hpbw'));
    expect(res(b, 'sidelobe')).toBeLessThan(res(a, 'sidelobe'));
    expect(res(b, 'etaSpill')).toBeGreaterThan(res(a, 'etaSpill'));
    expect(res(b, 'etaIll')).toBeLessThan(res(a, 'etaIll'));
  });
});

describe('dish: examples and warnings', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(D);
    for (const ex of def.examples!) expect(runCompute(def, { ...D, ...ex.state }).ok).toBe(true);
  });
  it('validity warnings trigger', () => {
    const w = (st: Partial<DishState>) => run(st).warnings.join(' ');
    expect(w({})).toBe('');
    expect(w({ diam: 0.15 })).toMatch(/aperture theory is rough/);
    expect(w({ feedTaper: -2 })).toMatch(/spill/);
    expect(w({ feedTaper: -25 })).toMatch(/hardly used/);
    expect(w({ eps: 2e-3 })).toMatch(/more than λ\/16/);
    expect(w({ effMode: 'entered', eff: 90 })).toMatch(/above what a tapered/);
  });
});

describe('dish: error messages (style guide §5b)', () => {
  const err = (st: Partial<DishState>) => {
    const r = runCompute(def, { ...D, ...st });
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ diam: 0 })).toBe('Diameter must be more than 0.');
    expect(err({ fd: 0.2 })).toBe('Focal ratio must be at least 0.25.');
    expect(err({ eps: -1 })).toBe('RMS surface error cannot be negative.');
    expect(err({ lossDb: -1 })).toBe('Other losses cannot be negative.');
    expect(err({ effMode: 'entered', eff: 0 })).toBe('Aperture efficiency must be more than 0 % and at most 100 %.');
    expect(err({ effMode: 'entered', kbw: 0 })).toBe('Taper constant must be more than 0.');
    expect(err({ fd: 3, feedTaper: -60 })).toBe('The feed taper (−60 dB) needs an extremely narrow feed beam on this shallow dish: cos^995.');
    expect(err({ eps: 10e-3 })).toBe('The surface error (10 mm) is a quarter wavelength (6.41 mm) or more at this frequency: the dish no longer focuses.');
    expect(err({ diam: 0.02 })).toBe('The diameter (20 mm) is smaller than one wavelength (25.6 mm).');
    expect(err({ solveFor: 'diam', gain: 0 })).toBe('The target gain (0 dBi) needs a dish of 9.86 mm, smaller than one wavelength (25.6 mm).');
    expect(err({ solveFor: 'diamBw', hpbw: 150 })).toMatch(/^The target beamwidth \(150°\) needs a dish of /);
  });
});

describe('dish: fuzz through runCompute', () => {
  it('300+ random states: no throw, finite values, clean text, errors explained', () => {
    let seed = 2024;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    let ok = 0;
    for (let i = 0; i < 300; i++) {
      const f = lu(1e8, 1e12);
      const lam = C0 / f;
      const st: any = {
        ...D,
        solveFor: pick(['gain', 'diam', 'diamBw'] as const),
        gain: -50 + 170 * rnd(),
        hpbw: lu(1e-5, 180),
        f,
        diam: rnd() < 0.7 ? Math.min(lam * lu(2, 3000), 1e4) : lu(1e-4, 1e4),
        fd: 0.25 + 2.75 * rnd(),
        effMode: pick(['feed', 'entered'] as const),
        feedSpec: pick(['taper', 'n'] as const),
        feedTaper: -lu(0.01, 60),
        n: 200 * rnd() ** 2,
        eff: 0.1 + 99.9 * rnd(),
        kbw: 50 + 70 * rnd(),
        eps: rnd() < 0.5 ? 0 : lu(1e-6, 1),
        lossDb: 30 * rnd() ** 2,
      };
      if (rnd() < 0.5) {
        st.gain = 20 + 40 * rnd();
        st.hpbw = lu(0.05, 20);
      }
      const r = runCompute(def, st);
      const text = [r.error ?? '', r.summary ?? '', ...r.results.map((x) => x.display + (x.note ?? '')), ...r.warnings, ...r.notes].join(' ');
      expect(text).not.toMatch(/NaN|undefined|Infinity|\[object/);
      if (!r.ok) {
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y)).toBe(true);
    }
    expect(ok).toBeGreaterThan(100);
  });
});

describe('dish: review fixes 2026-11-30', () => {
  it('#4 feed given as n, f/D 0.25, then switched to a rim taper: no error, n is kept and a warning explains', () => {
    const fld = def.fields.flatMap((s: any) => s.fields ?? []).find((f: any) => f.key === 'feedSpec') as any;
    const st: any = { ...D, feedSpec: 'n', n: 3, fd: 0.25 };
    const g = runCompute(def, { ...st }).results.find((x) => x.key === 'gain')!.value;
    fld.apply('taper', st);
    st.feedSpec = 'taper';
    const r = runCompute(def, st);
    expect(r.ok).toBe(true);
    expect(r.results.find((x) => x.key === 'gain')!.value).toBeCloseTo(g as number, 9);
    expect(r.warnings.join(' ')).toMatch(/rim taper cannot describe the feed/);
  });
  it('#5 the surface-error and taper explanations read cleanly', () => {
    const r = runCompute(def, { ...D, eps: 10e-3 });
    expect(String(r.errorDetail![2])).toMatch(/use the dish at a lower frequency: below 1\.87 GHz the error is under λ\/16 and costs at most 2\.7 dB\.$/);
    const t = runCompute(def, { ...D, fd: 3, feedTaper: -60 });
    expect(String(t.errorDetail![0])).toMatch(/reaching −60 dB at the rim/);
  });
});
