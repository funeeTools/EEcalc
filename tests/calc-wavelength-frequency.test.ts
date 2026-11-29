import { describe, expect, it } from 'vitest';
import { type WaveState, def } from '@/calculators/wavelength-frequency/def';
import { C0 } from '@/calculators/wavelength-frequency/model';
import { runCompute } from '@/core/calc/page';

type R = ReturnType<typeof def.compute>;
const val = (r: R, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<WaveState>) => def.compute({ ...def.defaults(), ...p } as WaveState);
const FREQ = ['f', 'period', 'lambda', 'lambda0'] as const;
const LEN = ['len', 'deg', 'turns', 'delay'] as const;
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function ranges(fields: any[], out: Record<string, [number, number]> = {}) {
  for (const f of fields) {
    if (f.kind === 'number') out[f.key] = [f.min, f.max];
    else if (f.fields && f.kind !== 'list') ranges(f.fields, out);
  }
  return out;
}
const RANGES = ranges(def.fields as any[]);

describe('wavelength / frequency', () => {
  it('SI definition of the metre (c = 299 792 458 m/s exactly): 1 GHz → λ₀ = 299.792458 mm; 100 MHz → 2.99792458 m', () => {
    expect(val(run({ givenF: 'f', f: 1e9 }), 'lambda0')).toBe(0.299792458);
    expect(val(run({ givenF: 'f', f: 100e6 }), 'lambda0')).toBeCloseTo(2.99792458, 12);
    expect(C0).toBe(299792458);
  });

  it('matches the independent Python reference (wave_ref.py)', () => {
    // GPS L1 1575.42 MHz in εr 2.1: λ₀ 190.294 mm, λ 131.315 mm, λ/4 32.829 mm
    const g = run(def.examples!.find((e) => e.id === 'gps-stub')!.state);
    expect(val(g, 'lambda0')).toBeCloseTo(0.19029367279836487, 14);
    expect(val(g, 'lambda')).toBeCloseTo(0.13131510975891458, 14);
    expect(val(g, 'len')).toBeCloseTo(0.032828777439728646, 14);
    // defaults: 2.45 GHz in PTFE, 100 mm → 424.306°, 481.07 ps
    const d = run({});
    expect(val(d, 'deg')).toBeCloseTo(424.306367968635, 9);
    expect(val(d, 'delay')).toBeCloseTo(4.810729795562755e-10, 20);
    // 1 ns in VF 0.66 = 197.86 mm
    expect(val(run(def.examples!.find((e) => e.id === 'coax-delay')!.state), 'len')).toBeCloseTo(0.19786302228, 12);
    // FR-4 εr 4.3 at 5 GHz: k = 217.30 rad/m
    expect(val(run({ givenF: 'f', f: 5e9, preset: 'Custom', er: 4.3, mur: 1 }), 'k')).toBeCloseTo(217.30183691682447, 9);
  });

  it('round trip: every frequency form and every length form fed back reproduces the state', () => {
    for (const [er, mur] of [[1, 1], [2.08, 1], [9.8, 1], [4, 3]]) {
      for (const f of [1, 13.56e6, 2.45e9, 77e9, 9e12]) {
        const base = run({ givenF: 'f', f, preset: 'Custom', mediumBy: 'eps', er, mur, givenLen: 'len', len: 0.0371 });
        for (const k of FREQ) expect(val(run({ givenF: k, [k]: val(base, k), preset: 'Custom', er, mur, givenLen: 'len', len: 0.0371 }), 'f') / f).toBeCloseTo(1, 12);
        for (const k of LEN) expect(val(run({ givenF: 'f', f, preset: 'Custom', er, mur, givenLen: k, [k]: val(base, k) }), 'len') / 0.0371).toBeCloseTo(1, 12);
      }
    }
    // velocity-factor input equals εr = 1/VF²
    const a = run({ mediumBy: 'vf', vf: 0.66, preset: 'Custom' });
    const b = run({ mediumBy: 'eps', er: 1 / 0.66 ** 2, mur: 1, preset: 'Custom' });
    expect(val(a, 'lambda') / val(b, 'lambda')).toBeCloseTo(1, 14);
  });

  it('sanity: λ ≤ λ₀, λ·f = v, k·λ = 2π, θ grows linearly with f, half/quarter waves', () => {
    const r = run({ givenF: 'f', f: 915e6, preset: 'Custom', er: 3.38, mur: 1 });
    expect(val(r, 'lambda')).toBeLessThan(val(r, 'lambda0'));
    expect(val(r, 'lambda') * 915e6).toBeCloseTo(val(r, 'v'), 4);
    expect(val(r, 'k') * val(r, 'lambda')).toBeCloseTo(2 * Math.PI, 12);
    expect(val(r, 'half')).toBeCloseTo(val(r, 'lambda') / 2, 15);
    const t1 = val(run({ givenF: 'f', f: 1e9 }), 'deg');
    const t2 = val(run({ givenF: 'f', f: 2e9 }), 'deg');
    expect(t2 / t1).toBeCloseTo(2, 12);
    expect(val(run({ givenF: 'f', f: 1e9, preset: 'Vacuum (εr = 1)', er: 1 }), 'lambda')).toBe(val(run({ givenF: 'f', f: 1e9, preset: 'Vacuum (εr = 1)', er: 1 }), 'lambda0'));
    expect(val(run({ givenLen: 'deg', deg: 725 }), 'degWrapped')).toBeCloseTo(5, 9);
  });

  it('warnings and notes', () => {
    expect(run({ givenF: 'f', f: 5e11 }).warnings.join(' ')).toMatch(/dispersive/);
    expect(run({}).warnings).toEqual([]);
    expect(run({ preset: 'Custom', er: 2, mur: 2 }).notes.join(' ')).toMatch(/wave impedance/);
  });

  it('error paths', () => {
    const err = (p: Partial<WaveState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    };
    err({ givenF: 'f', f: 0 }, 'Frequency must be more than 0.');
    err({ givenF: 'lambda', lambda: 1e-10, er: 1 }, 'The frequency (2.998e+18 Hz) is outside the range this page covers (1 Hz to 10 THz).');
    err({ preset: 'Custom', er: 0.5 }, 'Relative permittivity (0.5) cannot be less than 1.');
    err({ preset: 'Custom', mur: 0.9 }, 'Relative permeability (0.9) cannot be less than 1.');
    err({ mediumBy: 'vf', vf: 1.2 }, 'Velocity factor (1.2) must be more than 0 and at most 1.');
    err({ givenLen: 'deg', deg: -1 }, 'Electrical length cannot be negative.');
    err({ givenLen: 'deg', deg: 1e25, f: 1e13, fUnit: 'THz' }, 'The line would be 5.774×10¹⁷ m long, more than this page accepts (100 000 km).');
    err({ givenF: 'q' as never }, 'Unknown frequency form "q".');
    err({ givenLen: 'q' as never }, 'Unknown length form "q".');
    err({ f: NaN }, 'Frequency is not a number.');
  });

  it('examples: the first equals the defaults, all compute; presets switch to Custom on edits', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) }).ok, ex.id).toBe(true);
    const st: any = { ...def.defaults(), er: 2.2 };
    runCompute(def, st);
    expect(st.preset).toBe('Custom');
    const st2: any = { ...def.defaults() };
    runCompute(def, st2);
    expect(st2.preset).toBe('PTFE (VF 0.69)');
    for (const k of [...FREQ, ...LEN]) expect(st2[k] / (def.defaults() as any)[k]).toBeCloseTo(1, 12);
  });

  it('review: switching "Given as" leaves εr and µr as typed; a typed VF stays inside the εr and µr limits', () => {
    const st: any = { ...def.defaults(), preset: 'Custom', er: 4, mur: 2 };
    runCompute(def, st);
    st.mediumBy = 'vf';
    runCompute(def, st);
    st.mediumBy = 'eps';
    runCompute(def, st);
    expect([st.er, st.mur]).toEqual([4, 2]);
    const big: any = { ...def.defaults(), preset: 'Custom', er: 1e4, mur: 1e4 };
    runCompute(def, big);
    expect(big.vf).toBeCloseTo(1e-4, 18);
    big.mediumBy = 'vf';
    big.vf = 2e-4;
    expect(runCompute(def, big).ok).toBe(true);
    expect(big.er).toBe(1e4);
    expect(big.mur).toBeCloseTo(2500, 9);
    // a preset survives the switch to VF and back
    const ptfe: any = def.defaults();
    runCompute(def, ptfe);
    ptfe.mediumBy = 'vf';
    runCompute(def, ptfe);
    ptfe.mediumBy = 'eps';
    runCompute(def, ptfe);
    expect(ptfe.preset).toBe('PTFE (VF 0.69)');
  });

  it('fuzz: 400 random states through runCompute', () => {
    const r = rng(11);
    const pick = (k: string) => {
      const [lo, hi] = RANGES[k];
      return lo > 0 ? lo * (hi / lo) ** r() : lo + (hi - lo) * r();
    };
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: any = { ...def.defaults(), givenF: FREQ[i % 4], givenLen: LEN[(i >> 2) % 4], preset: 'Custom', mediumBy: r() < 0.3 ? 'vf' : 'eps', er: 10 ** (r() * 4), mur: r() < 0.2 ? 10 ** (r() * 2) : 1, vf: 1e-4 + (1 - 1e-4) * r() };
      st[st.givenF] = pick(st.givenF);
      st[st.givenLen] = st.givenLen === 'deg' ? 10 ** (r() * 8) : st.givenLen === 'turns' ? 10 ** (r() * 6 - 3) : pick(st.givenLen) * 10 ** (-r() * 6);
      let rep!: R;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) {
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        expect(rep.error, JSON.stringify(st)).toMatch(/outside the range|more than this page accepts/);
        continue;
      }
      ok++;
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
        if (x.solved && RANGES[x.key]) {
          expect(x.value as number).toBeGreaterThanOrEqual(RANGES[x.key][0] * (1 - 1e-9));
          expect(x.value as number).toBeLessThanOrEqual(RANGES[x.key][1] * (1 + 1e-9));
        }
      }
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
    }
    expect(ok).toBeGreaterThan(250);
  });
});
