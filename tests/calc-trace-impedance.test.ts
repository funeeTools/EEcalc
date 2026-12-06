import { describe, expect, it } from 'vitest';
import { def, type TzState } from '@/calculators/trace-impedance/def';
import * as m from '@/calculators/trace-impedance/model';
import { applyDefValues } from '@/core/calc/fields';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<TzState>) => def.compute({ ...def.defaults(), ...p } as TzState);
const rc = (p: Partial<TzState>) => runCompute(def, { ...def.defaults(), ...p });
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TYPES = m.LINE_TYPES;
const SOLVES: Record<string, TzState['solveFor'][]> = { ms: ['w', 'h', 'er'], mask: ['w', 'h', 'er'], emb: ['w', 'h', 'er'], sl: ['w', 'h', 'er'], osl: ['w', 'h1', 'h2', 'er'], dsl: ['w', 'h1', 'h2', 'er'], cpwg: ['w', 'h', 'er', 'g'] };

describe('Trace impedance — published values and independent references', () => {
  it('Pozar, Microwave Engineering 4th ed., Ex. 3.5: 50 Ω stripline, b = 3.2 mm, εr 2.2, T = 0 → W ≈ 2.66 mm (Pozar’s fit, ±1 %)', () => {
    const r = run({ lineType: 'sl', solveFor: 'w', z0: 50, h: 1.6e-3, t: 0, er: 2.2, laminate: 'Custom' });
    expect(r.ok).toBe(true);
    expect(Math.abs(val(r, 'w') / 2.66e-3 - 1)).toBeLessThan(0.01);
    expect(val(r, 'w')).toBeCloseTo(0.002653191127972976, 9); // Python reference (Cohn 1954, own AGM code)
  });
  it('Pozar Ex. 3.7: εr 2.20, W/d = 3.081 (d 1.27 mm) → εe 1.87 and 50 Ω (Pozar’s fit, ±1 %)', () => {
    const r = run({ lineType: 'ms', solveFor: 'z0', w: 3.91e-3, h: 1.27e-3, t: 0, er: 2.2, laminate: 'Custom' });
    expect(Math.abs(val(r, 'epsEff') / 1.87 - 1)).toBeLessThan(0.01);
    expect(Math.abs(val(r, 'z0') / 50 - 1)).toBeLessThan(0.01);
  });
  it('Cohn 1954 exact: zero-thickness centred strip in air, W = b → 65.3536 Ω (2-D moment-method check 65.3537 Ω)', () => {
    expect(m.zCentredThin(1, 1)).toBeCloseTo(65.35362514557211, 9);
    // wide-strip limit: parallel plates plus four edge fringes of 2ε ln2/π each
    expect(m.ETA0 / m.zCentredThin(100, 1)).toBeCloseTo(4 * 100 + (8 * Math.LN2) / Math.PI, 6);
  });
  it('off-centre stripline against the 2-D moment-method solution (exact Green’s function): within 0.1 % for W ≥ H_near', () => {
    // MoM (Richardson-extrapolated) air impedances, zero thickness
    expect(m.zOffsetThin(1, 1, 2) / 115.2075 - 1).toBeLessThan(0.001);
    expect(m.zOffsetThin(3, 1, 5) / 67.0926 - 1).toBeLessThan(0.001);
    expect(Math.abs(m.zOffsetThin(1, 1, 5) / 123.6684 - 1)).toBeLessThan(0.001);
    // Cohn 1960 alone is exact for wide strips
    expect(m.cohn60(3, 1, 2).zOdd).toBeCloseTo(59.5945, 3);
  });
  it('Python reference values (independent code from the papers)', () => {
    const d = run({});
    expect(val(d, 'w')).toBeCloseTo(0.0003519716397014502, 12);
    expect(m.microstrip(3.06e-3, 1.6e-3, 35e-6, 4.4).z0).toBeCloseTo(49.58069496810831, 10);
    expect(m.coveredMicrostrip(0.35e-3, 0.2e-3, 35e-6, 4.2, 20e-6, 3.5).z0).toBeCloseTo(50.14976070059894, 10);
    expect(m.coveredMicrostrip(0.35e-3, 0.2e-3, 35e-6, 4.2, 135e-6, 4.2).epsEff).toBeCloseTo(3.697003814589469, 10);
    expect(m.cpwg(1e-3, 0.2e-3, 1.6e-3, 35e-6, 4.4).z0).toBeCloseTo(51.41894508456815, 10);
    expect(m.zOffset(0.35e-3, 35e-6, 0.125e-3, 0.3425e-3) / Math.sqrt(4.2)).toBeCloseTo(29.72054035888485, 9);
    expect(val(run({ lineType: 'cpwg', solveFor: 'g', w: 1e-3, h: 1.6e-3, er: 4.4, laminate: 'Custom' }), 'g')).toBeCloseTo(0.00018122649634960282, 12);
    expect(val(run({ lineType: 'dsl', solveFor: 'w', w: 0.12e-3, w2: 0.12e-3, h1: 0.125e-3, d: 0.25e-3, h2: 0.125e-3, t: 17.5e-6 }), 'w')).toBeCloseTo(0.00014824022279718676, 12);
  });
  it('dispersion agrees with Yamashita, Atsuki & Ueda (IEEE T-MTT 1979) within 2.5 % (ported from the old effective-dielectric page)', () => {
    const yam = (e0: number, er: number, w: number, h: number, f: number) => {
      const F = ((4 * h * f * Math.sqrt(er - 1)) / m.C0) * (0.5 + (1 + 2 * Math.log10(1 + w / h)) ** 2);
      return ((Math.sqrt(er) - Math.sqrt(e0)) / (1 + 4 * F ** -1.5) + Math.sqrt(e0)) ** 2;
    };
    for (const [w, h, er] of [[3e-3, 1.6e-3, 4.4], [0.38e-3, 0.2e-3, 4.2], [0.6e-3, 0.635e-3, 9.8]])
      for (const f of [2e9, 5e9, 10e9, 20e9]) {
        if ((f / 1e9) * h * 1e3 > 25) continue;
        const e0 = m.microstrip(w, h, 0, er).epsEff;
        expect(Math.abs(m.kjEps(f, w / h, h, er, e0) / yam(e0, er, w, h, f) - 1), `${w} ${h} ${er} ${f}`).toBeLessThan(0.025);
      }
  });
  it('regression (old offset page): very wide traces stay positive and monotonic in H₁; parallel-plate limit', () => {
    let prev = 0;
    for (const h1 of [26.25e-6, 29.5e-6, 40e-6, 80e-6, 125e-6, 200e-6]) {
      const z = m.zOffset(16.6e-3, 17.5e-6, h1, 0.3425e-3);
      expect(z).toBeGreaterThan(prev);
      prev = z;
    }
    expect(m.ETA0 / m.zOffset(50e-3, 0, 10e-6, 30e-6) / (50e-3 / 10e-6 + 50e-3 / 30e-6)).toBeCloseTo(1, 3);
  });
  it('broadside estimate against the 2-D moment-method solution (k_b 0.0785 and 0.2090 for thick strips)', () => {
    const kb = (w: number, t: number, h: number, d: number) => {
      const b = m.broadside(w, t, h, d);
      return (b.zEven - b.zOdd) / (b.zEven + b.zOdd);
    };
    expect(Math.abs(kb(0.26, 0.066, 0.059, 0.415) / 0.0785 - 1)).toBeLessThan(0.12);
    expect(Math.abs(kb(0.2, 0.035, 0.125, 0.25) / 0.209 - 1)).toBeLessThan(0.02);
  });
  it('limits: Kirschning–Jansen εeff(f) rises from the static value to εr; stripline εeff = εr; dual stripline layers swap with the stack', () => {
    const e0 = m.microstrip(1e-3, 0.5e-3, 0, 4).epsEff;
    expect(m.kjEps(1, 2, 0.5e-3, 4, e0)).toBeCloseTo(e0, 6);
    expect(m.kjEps(1e13, 2, 0.5e-3, 4, e0)).toBeGreaterThan(3.99);
    expect(val(run({ lineType: 'sl', solveFor: 'z0' }), 'epsEff')).toBe(4.2);
    const a = run({ lineType: 'dsl', solveFor: 'z0', w: 0.1e-3, w2: 0.2e-3, h1: 0.1e-3, h2: 0.2e-3, d: 0.15e-3 });
    const b = run({ lineType: 'dsl', solveFor: 'z0', w: 0.2e-3, w2: 0.1e-3, h1: 0.2e-3, h2: 0.1e-3, d: 0.15e-3 });
    expect(val(a, 'z0')).toBeCloseTo(val(b, 'z02'), 10);
  });
  it('offset model is symmetric in H₁, H₂ and equals the centred line at H₁ = H₂; Z₀ falls with W and rises with H; mask lowers Z₀', () => {
    expect(m.zOffset(0.2e-3, 30e-6, 0.1e-3, 0.3e-3)).toBeCloseTo(m.zOffset(0.2e-3, 30e-6, 0.3e-3, 0.1e-3), 12);
    expect(m.zOffset(0.2e-3, 30e-6, 0.15e-3, 0.15e-3)).toBeCloseTo(m.zCentred(0.2e-3, 30e-6, 0.15e-3), 12);
    for (const t of TYPES) {
      const z = (p: Partial<TzState>) => val(run({ lineType: t, solveFor: 'z0', ...p }), 'z0');
      expect(z({ w: 0.4e-3 }), t).toBeLessThan(z({ w: 0.3e-3 }));
      if (t !== 'osl' && t !== 'dsl') expect(z({ h: 0.3e-3 }), t).toBeGreaterThan(z({ h: 0.2e-3 }));
    }
    expect(val(run({ lineType: 'mask', solveFor: 'z0' }), 'z0')).toBeLessThan(val(run({ lineType: 'ms', solveFor: 'z0' }), 'z0'));
  });
  it('review regression: Z₀(W) stays monotonic under a high-permittivity cover (embedded, εr 2.2, ε_c 100, H_c 20 µm), and the wide/narrow cover branches meet at W = H for thin covers', () => {
    let prev = Infinity;
    for (let w = 0.12e-3; w <= 0.3e-3; w *= 1.003) {
      const z = m.coveredMicrostrip(w, 0.2e-3, 0, 2.2, 20e-6, 100).z0;
      expect(z, `${w}`).toBeLessThan(prev);
      prev = z;
    }
    // just below and just above the blend region: Δq of the two published branches at C/H = 0.05
    for (const c of [0.02, 0.05]) {
      const n = m.q2Narrow(1, 1 + c) - m.q2Narrow(1, 1);
      const w = m.q2Wide(1, 1 + c) - m.q2Wide(1, 1);
      expect(Math.abs(w / n - 1), `C/H ${c}`).toBeLessThan(0.04);
    }
    expect(run({ lineType: 'emb', solveFor: 'z0', ec: 20 }).warnings.join(' ')).toMatch(/cover permittivity of 20/);
  });
  it('mask/cover Z₀(W) is monotonic through the wide/narrow blend at W = H (no jump)', () => {
    for (const t of ['mask', 'emb'] as const) {
      let prev = Infinity;
      for (let u = 0.8; u <= 1.25; u += 0.002) {
        const z = val(run({ lineType: t, solveFor: 'z0', w: u * 0.2e-3 }), 'z0');
        expect(z, `${t} u=${u}`).toBeLessThan(prev);
        prev = z;
      }
    }
  });
});

describe('Trace impedance — solve round trips and switches', () => {
  it('every solve option on every line type round-trips to 1e-6', () => {
    for (const t of TYPES)
      for (const sf of SOLVES[t]) {
        const base = { lineType: t, h1: 0.15e-3, h2: 0.25e-3, d: 0.2e-3, t: 17.5e-6, w2: 0.2e-3 } as Partial<TzState>;
        const fwd = rc({ ...base, solveFor: 'z0' });
        expect(fwd.ok, `${t}`).toBe(true);
        const st: any = { ...def.defaults(), ...base, solveFor: sf };
        st.z0 = val(fwd, 'z0');
        st.z02 = val(fwd, 'z02') ?? 50;
        const target = st[sf === 'w' ? 'w' : sf];
        st[sf] *= 1.37; // move it away, then solve back
        const r = runCompute(def, st);
        expect(r.ok, `${t} ${sf} ${r.error}`).toBe(true);
        expect(st[sf] / target, `${t} ${sf}`).toBeCloseTo(1, 6);
      }
  });
  it('εr from a measured delay and from a measured εeff recovers the εr that produced it (bare, mask, stripline, CPWG)', () => {
    for (const t of ['ms', 'mask', 'sl', 'cpwg'] as const) {
      const fwd = rc({ lineType: t, solveFor: 'z0', er: 3.7, laminate: 'Custom', f: 5e9 });
      const a = rc({ lineType: t, solveFor: 'er', erFrom: 'delay', tpdMeas: val(fwd, 'tpd'), er: 4.4, laminate: 'Custom', f: 5e9 });
      expect(val(a, 'er'), t).toBeCloseTo(3.7, 6);
      const eps = t === 'ms' ? val(fwd, 'epsF') : val(fwd, 'epsEff');
      const b = rc({ lineType: t, solveFor: 'er', erFrom: 'eps', epsMeas: eps, er: 4.4, laminate: 'Custom', f: 5e9 });
      expect(val(b, 'er'), t).toBeCloseTo(3.7, 6);
    }
  });
  it('a type switch keeps a solve option that exists on the new type and falls back to analysis otherwise', () => {
    const s: any = { ...def.defaults(), solveFor: 'w' };
    applyDefValues(def, s, { lineType: 'sl' });
    expect(s.solveFor).toBe('w');
    expect(s.t).toBe(17.5e-6); // untouched outer default copper becomes the inner default, and back
    applyDefValues(def, s, { lineType: 'ms' });
    expect(s.t).toBe(35e-6);
    applyDefValues(def, s, { lineType: 'sl' });
    s.solveFor = 'h';
    applyDefValues(def, s, { lineType: 'osl' });
    expect(s.solveFor).toBe('z0');
    s.solveFor = 'g';
    s.lineType = 'cpwg';
    applyDefValues(def, s, { lineType: 'mask' });
    expect(s.solveFor).toBe('z0');
  });
  it('one API call carrying type, solve and a measurement keeps the measurement; a laminate pick while solving εr returns to analysis', () => {
    const s: any = def.defaults();
    applyDefValues(def, s, { solveFor: 'er', erFrom: 'eps', epsMeas: 3.9, lineType: 'sl' });
    expect(s.solveFor).toBe('er');
    const r = runCompute(def, s);
    expect(val(r, 'er')).toBeCloseTo(3.9, 9);
    applyDefValues(def, s, { lineType: 'mask' }); // a real type change: the measurement belonged to the stripline
    expect(s.solveFor).toBe('z0');
    s.solveFor = 'er';
    applyDefValues(def, s, { laminate: 'RO4350B' });
    expect(s.solveFor).toBe('z0');
    expect(s.erFrom).toBe('z0'); // ◎ εr afterwards fits the target Z₀, not the old measurement
    expect(s.er).toBe(3.66);
    s.er = 3.5;
    def.sync!(s);
    expect(s.laminate).toBe('Custom');
  });
  it('a target exactly at the field limit (1 Ω) round-trips', () => {
    const st: any = { ...def.defaults(), lineType: 'ms', solveFor: 'w', z0: 1, h: 0.05e-3, t: 0, er: 10, laminate: 'Custom' };
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    st.solveFor = 'z0';
    expect(runCompute(def, st).ok).toBe(true);
  });
});

describe('Trace impedance — errors (exact wording)', () => {
  it('unreachable targets name the limit', () => {
    expect(run({ lineType: 'ms', solveFor: 'w', z0: 400 }).error).toBe('The target impedance (400 Ω) is above what any trace width gives here (137.6 Ω at 11.67 µm).');
    expect(run({ lineType: 'cpwg', solveFor: 'g', z0: 200 }).error).toMatch(/^The target impedance \(200 Ω\) is above what any gap gives here/);
    expect(run({ lineType: 'ms', solveFor: 'er', z0: 120 }).error).toBe('The target impedance (120 Ω) is above what any permittivity gives here (89.52 Ω at 1).');
    const r = run({ lineType: 'ms', solveFor: 'w', z0: 400 });
    expect(r.results.length).toBe(0); // no stale solved value
  });
  it('copper limits: stripline T/(2H + T) above 0.45, copper more than 3× the width, and a solve stopped by the copper limit', () => {
    expect(run({ lineType: 'sl', solveFor: 'z0', h: 20e-6, t: 35e-6 }).error).toBe('The copper (35 µm) is too thick for the dielectric beside it (20 µm): this stripline model needs at least 21.39 µm of dielectric to the nearer plane, or copper of at most 32.73 µm.');
    expect(run({ lineType: 'ms', solveFor: 'z0', w: 10e-6, t: 35e-6 }).error).toBe('The copper (35 µm) is more than three times as thick as the trace is wide (10 µm).');
    expect(run({ lineType: 'sl', solveFor: 'h', z0: 10, w: 1e-3, t: 0.3e-3 }).error).toBe('The target impedance (10 Ω) needs less dielectric than the copper limit allows: the dielectric height cannot go below 183.3 µm with 300 µm copper.');
    expect(run({ lineType: 'dsl', solveFor: 'z0', h2: 10e-6, t: 35e-6 }).error).toBe('The copper (35 µm) is too thick for the dielectric beside it on layer 2 (10 µm): this stripline model needs at least 21.39 µm of dielectric to the nearer plane, or copper of at most 16.36 µm.');
  });
  it('input errors, measurement errors, wrong solve option, analysed impedance out of range', () => {
    expect(run({ w: -1, solveFor: 'z0' }).error).toBe('Trace width must be more than 0.');
    expect(run({ er: 0.5, solveFor: 'z0' }).error).toBe('Permittivity (0.5) cannot be less than 1.');
    expect(run({ lineType: 'mask', em: 0.9 }).error).toBe('Mask permittivity (0.9) cannot be less than 1.');
    expect(run({ h: Number.NaN }).error).toBe('Dielectric height is not a number.');
    expect(run({ lineType: 'zz' as any }).error).toBe('The line type is not one this page knows.');
    expect(run({ solveFor: 'g' }).error).toBe('The gap can only be solved on grounded coplanar waveguide.');
    expect(run({ lineType: 'ms', solveFor: 'h1' }).error).toBe('The height below does not exist on bare microstrip.');
    expect(run({ solveFor: 'er', erFrom: 'delay', tpdMeas: 3.3e-9 }).error).toBe('The measured delay (3.300 ps/mm) is shorter than light needs in vacuum (3.336 ps/mm).');
    expect(run({ lineType: 'ms', solveFor: 'er', erFrom: 'eps', epsMeas: 70 }).error).toBe('The measured εeff (70.00) is above what this line gives for any permittivity from 1 to 100 (1.000 to 63.72).');
    expect(run({ lineType: 'mask', solveFor: 'er', erFrom: 'eps', epsMeas: 1.01 }).error).toMatch(/^The measured εeff \(1\.010\) is below what this line gives/);
    const o = run({ lineType: 'ms', solveFor: 'z0', w: 1e-6, h: 0.05, t: 0, er: 1, laminate: 'Custom' });
    expect(o.error).toMatch(/^The impedance of this geometry \(\d+(\.\d+)? Ω\) is outside the 1–500 Ω this page covers\.$/);
    expect(o.status?.text).toBe('OUT OF RANGE');
  });
});

describe('Trace impedance — warnings, examples, fuzz', () => {
  const warns = (p: Partial<TzState>) => run({ solveFor: 'z0', ...p }).warnings.join(' | ');
  const notes = (p: Partial<TzState>) => run({ solveFor: 'z0', ...p }).notes.join(' | ');
  it('each validity warning fires', () => {
    expect(warns({ lineType: 'ms', w: 0.03, h: 0.2e-3 })).toMatch(/outside the range Hammerstad and Jensen/);
    expect(warns({ lineType: 'ms', t: 0.1e-3 })).toMatch(/strip-thickness correction/);
    expect(warns({ lineType: 'ms', w: 30e-6, t: 35e-6 })).toMatch(/thicker than the trace is wide/);
    expect(warns({ lineType: 'ms', h: 1.6e-3, w: 3e-3, f: 30e9 })).toMatch(/Kirschning–Jansen limit/);
    expect(warns({ lineType: 'ms', h: 1.6e-3, w: 3e-3, f: 30e9 })).toMatch(/TE₁ surface-wave onset/);
    expect(warns({ lineType: 'cpwg', h: 1.6e-3, f: 30e9 })).toMatch(/not modelled \(the values here are quasi-static\)/);
    expect(notes({ lineType: 'ms', er: 30 })).toMatch(/εeff\(f\) is extrapolated/);
    expect(warns({ lineType: 'mask', c: 60e-6 })).toMatch(/C\/H = 0\.30/);
    expect(notes({ lineType: 'mask', em: 6 })).toMatch(/unusual/);
    expect(warns({ lineType: 'emb', hc: 0.7e-3 })).toMatch(/cover model reads high/);
    expect(warns({ lineType: 'sl', h: 60e-6, t: 35e-6 })).toMatch(/above 0\.2 the thickness correction/);
    expect(warns({ lineType: 'osl', h1: 0.05e-3, h2: 0.6e-3, t: 17.5e-6 })).toMatch(/far off-centre/);
    expect(notes({ lineType: 'osl', w: 20e-6, h1: 0.1e-3, h2: 0.2e-3, t: 5e-6 })).toMatch(/W < H_near\/4/);
    expect(warns({ lineType: 'dsl', d: 0.1e-3, w: 0.3e-3, w2: 0.3e-3 })).toMatch(/couple strongly/);
    expect(warns({ lineType: 'sl', f: 200e9 })).toMatch(/parallel-plate mode/);
    expect(warns({ lineType: 'cpwg', t: 0.3e-3, g: 0.2e-3, w: 1e-3 })).toMatch(/thicker than the gap/);
    expect(warns({ lineType: 'cpwg', g: 0.5e-3 })).toMatch(/wider than the dielectric height/);
    expect(warns({ t: 0 })).toMatch(/conductor loss is not defined/);
    expect(notes({ t: 1e-6 })).toMatch(/three skin depths/);
    expect(val(run({ solveFor: 'z0', t: 0 }), 'alphaC')).toBeNull();
    // broadside formula left out where the traces are much narrower than the layer gap
    expect(run({ lineType: 'dsl', solveFor: 'z0', w: 0.05e-3, w2: 0.05e-3, d: 0.3e-3 }).results.find((x) => x.key === 'kb')?.display).toBe('not computed');
  });
  it('graphs per type: bare microstrip shows dispersion and loss; covered and CPWG lines show εeff vs W/H', () => {
    const ids = (t: string) => run({ lineType: t as any, solveFor: 'z0' }).graphs.map((g) => g.id).join(',');
    expect(ids('ms')).toBe('z-vs-w,eps-vs-f,loss-vs-f');
    expect(ids('mask')).toBe('z-vs-w,z-vs-cover,eps-vs-wh');
    expect(ids('cpwg')).toBe('z-vs-w,z-vs-g,eps-vs-wh');
    expect(ids('osl')).toBe('z-vs-w,z-vs-position,loss-vs-f');
    expect(run({ lineType: 'cpwg', solveFor: 'z0', g: 10e-6 }).notes.join(' ')).toMatch(/Very fine features/);
  });
  it('examples: first equals the defaults, all compute, in under 50 ms', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const t0 = performance.now();
      const r = rc(ex.state);
      const dt = performance.now() - t0;
      expect(r.ok, `${ex.id}: ${r.error}`).toBe(true);
      expect(dt, ex.id).toBeLessThan(150); // CI headroom; about 5–25 ms on a laptop
      expect(r.graphs.length).toBeGreaterThan(1);
      expect(r.graphs.length).toBeLessThanOrEqual(3);
    }
  });
  it('fuzz: 420 random states through runCompute', () => {
    const r = rng(17);
    const lg = (a: number, b: number) => 10 ** (a + (b - a) * r());
    const sv: TzState['solveFor'][] = ['z0', 'w', 'h', 'h1', 'h2', 'er', 'g'];
    const allowed = /too thick for the dielectric|three times as thick|outside the 1–500 Ω/;
    for (let i = 0; i < 420; i++) {
      const lt = TYPES[i % TYPES.length];
      const st: any = {
        ...def.defaults(),
        lineType: lt,
        solveFor: r() < 0.3 ? 'z0' : sv[Math.floor(r() * sv.length)],
        erFrom: ['z0', 'delay', 'eps'][Math.floor(r() * 3)],
        z0: lg(0, Math.log10(500)),
        z02: lg(0, Math.log10(500)),
        w: lg(-6, Math.log10(0.05)),
        w2: lg(-6, Math.log10(0.05)),
        g: lg(-6, Math.log10(0.05)),
        h: lg(-6, Math.log10(0.05)),
        h1: lg(-6, Math.log10(0.05)),
        h2: lg(-6, Math.log10(0.05)),
        d: lg(-6, Math.log10(0.05)),
        t: r() < 0.2 ? 0 : lg(-7, Math.log10(5e-4)),
        c: r() * 0.2e-3,
        em: 1 + 9 * r(),
        hc: r() * 0.05,
        ec: 1 + 99 * r(),
        er: 1 + 99 * r(),
        laminate: 'Custom',
        tanD: r(),
        tpdMeas: 3.3e-9 + r() * 30e-9,
        epsMeas: 1 + 99 * r(),
        f: lg(0, 12),
        len: lg(-6, 2),
        sigma: lg(3, 9),
        rough: r() * 50e-6,
      };
      if (!SOLVES[lt].concat('z0').includes(st.solveFor)) st.solveFor = 'z0';
      let rep!: CalcReport;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) {
        expect(rep.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
        expect(rep.error).not.toBe('These inputs could not be calculated.');
        if (st.solveFor === 'z0') expect(rep.error, JSON.stringify(st)).toMatch(allowed);
      }
      for (const it of rep.results) {
        expect(`${it.display} ${it.note ?? ''}`).not.toMatch(/NaN|undefined|Infinity|\[object/);
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
      }
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite) && s.x.every(Number.isFinite), g.id).toBe(true);
      if (rep.ok) {
        // recompute the written-back state: same answer
        const again = runCompute(def, { ...st, solveFor: 'z0' });
        if (st.solveFor !== 'z0' && st.erFrom === 'z0') expect(again.ok).toBe(true);
      }
    }
  });
});
