import { describe, expect, it } from 'vitest';
import { type DbState, def } from '@/calculators/db-converter/def';
import { LEVEL_FORMS, RATIO_FORMS, coherentSumDbm, levelsFrom, powerDiffDbm, powerSumDbm, ratioFrom } from '@/calculators/db-converter/model';
import { runCompute } from '@/core/calc/page';

type R = ReturnType<typeof def.compute>;
const val = (r: R, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<DbState>) => def.compute({ ...def.defaults(), ...p } as DbState);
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

describe('dB converter', () => {
  it('definitions (IEC 60027-3): 0 dBm = 1 mW = 223.6 mV = 107 dBµV in 50 Ω; 0 dBm = 0.7746 V (0 dBu) in 600 Ω; 0 dBmV = −48.75 dBm in 75 Ω', () => {
    const a = levelsFrom('dbm', 0, 50);
    expect(a.p).toBeCloseTo(1e-3, 15);
    expect(a.v).toBeCloseTo(0.2236068, 7);
    expect(a.dbuv).toBeCloseTo(106.9897, 4);
    expect(a.dbw).toBe(-30);
    expect(levelsFrom('dbm', 0, 600).v).toBeCloseTo(0.774597, 6);
    expect(val(run({ givenLevel: 'dbm', dbm: 0, z0: 600, zPreset: '600' }), 'dbu')).toBeCloseTo(0, 9);
    expect(levelsFrom('dbmv', 0, 75).dbm).toBeCloseTo(-48.7506, 4);
    // 3 dB ≈ ×2 power, ×√2 amplitude; 1 Np = 8.686 dB
    expect(ratioFrom('db', 3).pr).toBeCloseTo(1.99526, 5);
    expect(ratioFrom('vr', Math.E).db).toBeCloseTo(8.68589, 5);
    expect(ratioFrom('vr', Math.E).np).toBeCloseTo(1, 12);
  });

  it('matches the independent Python reference (db_ref.py)', () => {
    // 2.5e-12 W in 0.37 Ω and others, from the Python script written from the definitions
    const r = run({ givenLevel: 'v', v: 1e-3, z0: 75, zPreset: '75' });
    expect(val(r, 'dbm')).toBeCloseTo(-48.750612633917, 10);
    expect(val(r, 'dbua')).toBeCloseTo(22.498774732166, 10);
    expect(val(run({ givenLevel: 'dbua', dbua: 40, z0: 50 }), 'dbuv')).toBeCloseTo(73.979400086720, 10);
    expect(powerSumDbm([-90, -93])).toBeCloseTo(-88.235651375635, 10);
    expect(coherentSumDbm([-10, -10])).toBeCloseTo(-3.979400086720, 10);
    expect(powerDiffDbm(-10, -13)).toBeCloseTo(-13.020624399283, 10);
  });

  it('every form fed back reproduces the level (round trip), and every ratio form the ratio', () => {
    for (const z0 of [50, 75, 600, 0.01, 1e5]) {
      for (const dbm of [-174, -30, 0, 13, 60]) {
        const base = run({ givenLevel: 'dbm', dbm, z0, zPreset: 'custom' });
        for (const f of LEVEL_FORMS) {
          const back = run({ givenLevel: f, [f]: val(base, f), z0, zPreset: 'custom' });
          expect(val(back, 'dbm') - dbm, `${f} at ${dbm} dBm in ${z0} Ω`).toBeCloseTo(0, 9);
        }
      }
    }
    for (const db of [-120, -3, 0, 0.5, 47]) {
      const base = run({ givenRatio: 'db', db });
      for (const f of RATIO_FORMS) expect(val(run({ givenRatio: f, [f]: val(base, f) }), 'db') - db).toBeCloseTo(0, 9);
    }
  });

  it('sanity: P = V²/R, dBµV − dBm is fixed by Z₀, sums ≥ the largest level, coherent ≥ incoherent', () => {
    const L = levelsFrom('dbm', 17, 50);
    expect(L.v ** 2 / 50).toBeCloseTo(L.p, 12);
    expect(L.i ** 2 * 50).toBeCloseTo(L.p, 12);
    for (const z0 of [50, 75]) expect(levelsFrom('dbm', -40, z0).dbuv - -40).toBeCloseTo(90 + 10 * Math.log10(z0), 9);
    const lv = [-20, -27, -31];
    expect(powerSumDbm(lv)).toBeGreaterThan(-20);
    expect(coherentSumDbm(lv)).toBeGreaterThan(powerSumDbm(lv));
    expect(powerSumDbm([5])).toBe(5);
    expect(powerDiffDbm(-13, -10)).toBeNull();
    expect(run({ levels: [{ l: -13 }, { l: -10 }] }).results.find((x) => x.key === 'powerDiff')!.display).toMatch(/not below/);
  });

  it('warnings and notes at the limits', () => {
    expect(run({ givenLevel: 'dbm', dbm: 100 }).warnings.join(' ')).toMatch(/broadcast/);
    expect(run({}).warnings).toEqual([]);
    expect(run({ givenRatio: 'db', db: 250 }).notes.join(' ')).toMatch(/±200 dB/);
  });

  it('error paths', () => {
    const err = (p: Partial<DbState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    };
    err({ z0: 0 }, 'Impedance must be more than 0.');
    err({ z0: NaN }, 'Impedance is not a number.');
    err({ givenLevel: 'p', p: 0 }, 'Power must be more than 0.');
    err({ givenLevel: 'v', v: -1 }, 'Voltage must be more than 0.');
    err({ givenLevel: 'v', v: 1e14, z0: 1e-3 }, 'The power (1.000e+31 W) is outside the range this converter covers (10⁻³⁰ W to 10²⁰ W).');
    err({ givenRatio: 'pr', pr: 0 }, 'Power ratio must be more than 0.');
    err({ givenRatio: 'db', db: Infinity }, 'Ratio in dB is not a number.');
    err({ givenLevel: 'x' as never }, 'Unknown level form "x".');
    err({ givenRatio: 'y' as never }, 'Unknown ratio form "y".');
    err({ levels: [{ l: NaN }] }, 'Level 1 is not a number.');
  });

  it('examples: the first equals the defaults, all compute; the noise example adds to −88.24 dBm', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) }).ok, ex.id).toBe(true);
    expect(val(run(def.examples!.find((e) => e.id === 'noise-sum')!.state), 'sumDbm')).toBeCloseTo(-88.2357, 4);
    // defaults are consistent: computing them changes no input
    const st: any = def.defaults();
    runCompute(def, st);
    for (const k of LEVEL_FORMS) expect(st[k] / (def.defaults() as any)[k] || 1).toBeCloseTo(1, 12);
  });

  it('review: dBu is a given form (0 dBu = 0.7746 V)', () => {
    const r = run({ givenLevel: 'dbu', dbu: 0, z0: 600, zPreset: '600' });
    expect(val(r, 'v')).toBeCloseTo(0.7745966692, 9);
    expect(val(r, 'dbm')).toBeCloseTo(0, 9);
    expect(val(run({ givenLevel: 'dbu', dbu: 4 }), 'dbv')).toBeCloseTo(4 - 2.2184874962, 9);
  });

  it('impedance preset switches to Custom when the impedance is typed', () => {
    const st: any = { ...def.defaults(), z0: 51 };
    runCompute(def, st);
    expect(st.zPreset).toBe('custom');
  });

  it('fuzz: 400 random states through runCompute', () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const givenLevel = LEVEL_FORMS[i % LEVEL_FORMS.length];
      const givenRatio = RATIO_FORMS[i % 3];
      const st: any = { ...def.defaults(), givenLevel, givenRatio, zPreset: 'custom', z0: 10 ** (r() * 9 - 3) };
      const pick = (k: string) => {
        const [lo, hi] = RANGES[k];
        return lo > 0 ? lo * (hi / lo) ** r() : lo + (hi - lo) * r();
      };
      st[givenLevel] = pick(givenLevel);
      st[givenRatio] = pick(givenRatio);
      st.levels = Array.from({ length: 1 + Math.floor(r() * 4) }, () => ({ l: pick('dbm') }));
      let rep!: R;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) {
        expect(rep.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
        expect(rep.error).toMatch(/power .* is outside/);
        continue;
      }
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
        if (x.solved && RANGES[x.key]) expect(x.value as number).toBeGreaterThanOrEqual(RANGES[x.key][0] * (1 - 1e-9));
      }
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
      const again = def.compute(st);
      expect(val(again, 'dbm')).toBeCloseTo(val(rep, 'dbm'), 8);
    }
  });
});
