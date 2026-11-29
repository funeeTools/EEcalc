import { describe, expect, it } from 'vitest';
import { type VswrState, def } from '@/calculators/vswr-return-loss/def';
import { FORMS, matchOf, rhoOf, uncertainty } from '@/calculators/vswr-return-loss/model';
import { runCompute } from '@/core/calc/page';

type R = ReturnType<typeof def.compute>;
const val = (r: R, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<VswrState>) => def.compute({ ...def.defaults(), ...p } as VswrState);
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** the value each form takes in the state after runCompute (sync writes the computed ones) */
const stateOf = (p: Partial<VswrState>) => {
  const st: any = { ...def.defaults(), ...p };
  runCompute(def, st);
  return st as VswrState;
};

describe('VSWR / return loss', () => {
  it('Pozar §2.3: a 100 Ω load on a 50 Ω line has |Γ| = 1/3, SWR 2, RL 9.54 dB, 11.1 % reflected', () => {
    const r = run({ given: 'rLoad', rLoad: 100, z0: 50 });
    expect(val(r, 'gammaOut')).toBeCloseTo(1 / 3, 14);
    expect(val(r, 'vswrOut')).toBeCloseTo(2, 13);
    expect(val(r, 'rlOut')).toBeCloseTo(9.542425094393, 10);
    expect(val(r, 'pReflOut')).toBeCloseTo(100 / 9, 12);
    expect(val(r, 'rLow')).toBeCloseTo(25, 12);
  });

  it('matches the independent Python reference (vswr_ref.py, phases brute-forced)', () => {
    const r = run({ given: 'vswr', vswr: 1.5, vswrS: 1.3 });
    expect(val(r, 'rlOut')).toBeCloseTo(13.979400086720375, 12);
    expect(val(r, 'mlOut')).toBeCloseTo(0.17728766960431602, 12);
    expect(val(r, 'muUp')).toBeCloseTo(0.22959635366860087, 9);
    expect(val(r, 'muDown')).toBeCloseTo(-0.22368333905027465, 9);
    expect(val(r, 'mlMin')).toBeCloseTo(0.022214599939581643, 9);
    expect(val(r, 'mlMax')).toBeCloseTo(0.47549429265845733, 9);
    const p = run({ given: 'vswr', vswr: 1.15, vswrS: 2 });
    expect(val(p, 'muUp')).toBeCloseTo(0.20438330363372187, 9);
    expect(val(p, 'muDown')).toBeCloseTo(-0.19968441813201848, 9);
    const q = run({ given: 'rl', rl: 14 });
    expect(val(q, 'vswrOut')).toBeCloseTo(1.4985203496924142, 12);
    expect(val(q, 'pReflOut')).toBeCloseTo(3.981071705534973, 12);
  });

  it('round trip: every form fed back gives the same |Γ|', () => {
    for (const rho of [1e-6, 0.01, 0.2, 1 / 3, 0.75, 0.999]) {
      const st = stateOf({ given: 'gMag', gMag: rho, z0: 75 });
      for (const k of FORMS) {
        // 100 − 10⁻¹⁰ % cannot carry |Γ| = 10⁻⁶ in a double: the transmitted share only resolves |Γ| above ~10⁻⁴
        if (k === 'pTrans' && rho < 1e-3) continue;
        const back = run({ given: k, [k]: st[k], z0: 75 });
        expect(val(back, 'gammaOut') / rho, `${k} at ${rho}`).toBeCloseTo(1, 8);
      }
    }
    // the low resistance gives the same |Γ| as the high one
    const r = run({ given: 'rLoad', rLoad: 75, z0: 50 });
    expect(val(run({ given: 'rLoad', rLoad: val(r, 'rLow'), z0: 50 }), 'gammaOut')).toBeCloseTo(0.2, 13);
  });

  it('sanity: limits, monotonicity, uncertainty vanishes with a matched source', () => {
    const m0 = matchOf(0, 50);
    expect(m0.vswr).toBe(1);
    expect(m0.rl).toBe(Infinity);
    expect(m0.ml).toBe(0);
    const m1 = matchOf(1, 50);
    expect(m1.vswr).toBe(Infinity);
    expect(m1.rl).toBe(0);
    expect(m1.pTrans).toBe(0);
    let prev = 0;
    for (const v of [1.01, 1.2, 2, 5, 50]) {
      const ml = matchOf(rhoOf('vswr', v, 50), 50).ml;
      expect(ml).toBeGreaterThan(prev);
      prev = ml;
    }
    const u = uncertainty(0, 0.5);
    expect(Math.abs(u.up)).toBe(0);
    expect(Math.abs(u.down)).toBe(0);
    // with a matched source the mismatch loss range collapses to the plain mismatch loss
    expect(uncertainty(0, 0.2).mlMin).toBeCloseTo(matchOf(0.2, 50).ml, 13);
    // ML = −10 log(1 − |Γ|²) keeps its digits for a tiny mismatch
    expect(rhoOf('ml', 4.342944819032518e-10, 50) / 1e-5).toBeCloseTo(1, 9);
    expect(matchOf(1e-5, 50).ml / 4.342944819032518e-10).toBeCloseTo(1, 9);
  });

  it('infinite values: a perfect match shows RL ∞, a total reflection VSWR ∞, in the state too', () => {
    const a = stateOf({ given: 'gMag', gMag: 0 });
    expect(a.rl).toBe(Infinity);
    expect(a.vswr).toBe(1);
    const b = stateOf({ given: 'rl', rl: 0 });
    expect(b.vswr).toBe(Infinity);
    expect(b.rLoad).toBe(Infinity);
    expect(b.ml).toBe(Infinity);
    expect(run({ given: 'rl', rl: 0 }).results.find((x) => x.key === 'vswrOut')!.display).toBe('∞ : 1');
    // ◎ on a box showing ∞ makes it the input at its largest finite value
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'vswr');
    const root: any = { ...b };
    f.onUnsolve(root, root);
    expect(root.given).toBe('vswr');
    expect(root.vswr).toBe(1e11);
    expect(run(root).ok).toBe(true);
    // ◎ on the input |Γ| = 1 (total reflection) hands over to a form with a finite value, not to VSWR = ∞
    const g = (def.fields[0] as any).fields.find((x: any) => x.key === 'gMag');
    const st = stateOf({ given: 'gMag', gMag: 1 });
    g.onSolve(st, st);
    expect(st.given).toBe('rl');
    expect(runCompute(def, st as any).ok).toBe(true);
  });

  it('review: float-resolution limits, ∞ input via the API, uncertainty with an open load, textbook form', () => {
    // a typed VSWR at the limit stays finite; a typed ML up to its limit stays finite
    expect(stateOf({ given: 'vswr', vswr: 1e11 }).rl).toBeGreaterThan(0);
    expect(Number.isFinite(stateOf({ given: 'ml', ml: 100 }).vswr)).toBe(true);
    const st = stateOf({ given: 'gMag', gMag: 0.999999999999 });
    expect(st.vswr === Infinity || st.vswr <= 1e11).toBe(true);
    // API: given VSWR while it is ∞ falls back to a finite form instead of "not a number"
    const open = stateOf({ given: 'gMag', gMag: 1 });
    const api: any = { ...open, given: 'vswr' };
    expect(runCompute(def, api).ok).toBe(true);
    expect(api.given).toBe('rl');
    // open load: no power reaches it, so the uncertainty is not given
    const o = run({ given: 'gMag', gMag: 1, vswrS: 1e6 });
    expect(o.results.find((x) => x.key === 'muUp')!.value).toBeNull();
    expect(o.results.find((x) => x.key === 'muUp')!.display).toMatch(/no power/);
    // the note gives the textbook 20·log(1 ± ρsρL) next to the signed power change
    expect(run({}).results.find((x) => x.key === 'muUp')!.note).toMatch(/20·log\(1 ± ρsρL\) = \+0\.224 \/ −0\.230 dB/);
  });

  it('warnings', () => {
    expect(run({ given: 'vswr', vswr: 4 }).warnings.join(' ')).toMatch(/fold back/);
    expect(run({ given: 'gMag', gMag: 1 }).warnings.join(' ')).toMatch(/Total reflection/);
    expect(run({}).warnings).toEqual([]);
  });

  it('error paths', () => {
    const err = (p: Partial<VswrState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    };
    err({ given: 'vswr', vswr: 0.5 }, 'VSWR (0.5) cannot be less than 1.');
    err({ given: 'vswr', vswr: 1e14 }, 'VSWR (100000000000000) is more than this page accepts (10¹¹).');
    err({ given: 'gMag', gMag: 1.2 }, 'Reflection coefficient (1.2) must be between 0 and 1.');
    err({ given: 'rl', rl: -3 }, 'Return loss (−3 dB) cannot be negative.');
    err({ given: 'ml', ml: -1 }, 'Mismatch loss (−1 dB) cannot be negative.');
    err({ given: 'pRefl', pRefl: 120 }, 'Reflected power (120 %) must be between 0 % and 100 %.');
    err({ given: 'pTrans', pTrans: -5 }, 'Transmitted power (−5 %) must be between 0 % and 100 %.');
    err({ given: 'rLoad', rLoad: -10 }, 'Load resistance (−10 Ω) cannot be negative.');
    err({ z0: 0 }, 'Reference impedance must be more than 0.');
    err({ vswrS: 0.9 }, 'Source VSWR (0.9) cannot be less than 1.');
    err({ given: 'vswr', vswr: NaN }, 'VSWR is not a number.');
    err({ given: 'zz' as never }, 'Unknown input form "zz".');
  });

  it('examples: first equals the defaults, all compute, defaults are self-consistent', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) }).ok, ex.id).toBe(true);
    const st = stateOf({});
    for (const k of FORMS) expect((st as any)[k] / (def.defaults() as any)[k]).toBeCloseTo(1, 12);
  });

  it('fuzz: 420 random states through runCompute', () => {
    const r = rng(19);
    const LIM: Record<string, [number, number]> = Object.fromEntries((def.fields[0] as any).fields.filter((f: any) => f.kind === 'number').map((f: any) => [f.key, [f.min, f.max]]));
    for (let i = 0; i < 420; i++) {
      const given = FORMS[i % FORMS.length];
      const [lo, hi] = LIM[given];
      const x = i % 23 === 0 ? (r() < 0.5 ? lo : hi) : given === 'vswr' || given === 'rLoad' ? Math.max(lo, 1) * (hi / Math.max(lo, 1)) ** (r() ** 3) : lo + (hi - lo) * r();
      const st: any = { ...def.defaults(), given, [given]: x, z0: 10 ** (r() * 9 - 3), vswrS: 1 + 10 ** (r() * 6 - 3) };
      let rep!: R;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      expect(rep.ok, JSON.stringify(st)).toBe(true);
      for (const it of rep.results) expect(it.display).not.toMatch(/NaN|undefined|Infinity/);
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
      // every computed box holds a number (∞ allowed) inside its range, and the given one is untouched
      expect(st[given]).toBe(x);
      for (const k of FORMS) {
        if (k === given || !Number.isFinite(st[k])) continue;
        expect(st[k], `${k} from ${given}`).toBeGreaterThanOrEqual(LIM[k][0] - 1e-9);
        expect(st[k], `${k} from ${given}`).toBeLessThanOrEqual(LIM[k][1] * (1 + 1e-9));
      }
    }
  });
});
