import { describe, expect, it } from 'vitest';
import { type RleState, def } from '@/calculators/return-loss-error/def';
import { band, firstOrder, lin, terms } from '@/calculators/return-loss-error/model';
import { runCompute } from '@/core/calc/page';

type R = ReturnType<typeof def.compute>;
const val = (r: R, k: string) => r.results.find((x) => x.key === k)?.value as number;
const det = (r: R) => r.details as Record<string, number>;
const run = (p: Partial<RleState>) => def.compute({ ...def.defaults(), ...p } as RleState);
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('return-loss measurement error', () => {
  it('AN 1287-3 first-order bound ρ ± d: RL 20 dB on a 40 dB coupler reads 19.17 … 20.92 dB (exact = first order with an ideal source match)', () => {
    const r = run({ rlTrue: 20, dir: 40, srcRl: null, adRl: null, cableDb: 0 });
    expect(det(r).rlLo).toBeCloseTo(19.172146296835496, 10);
    expect(det(r).rlHi).toBeCloseTo(20.915149811213503, 10);
    const fo = firstOrder({ rho: 0.1, d: 0.01, s: 0 });
    expect(det(r).gMax).toBeCloseTo(fo.gMax, 15);
    expect(det(r).gMin).toBeCloseTo(fo.gMin, 15);
    // with a source match the exact bound differs from ρ + d + sρ² only at second order
    const u = { rho: 0.3, d: 0.01, s: 0.05 };
    expect(band(u).gMax - firstOrder(u).gMax).toBeGreaterThan(0);
    expect(band(u).gMax - firstOrder(u).gMax).toBeCloseTo((u.s ** 2 * u.rho ** 3) / (1 - u.s * u.rho), 15);
  });

  it('matches the independent Python reference (rle_ref.py, E_S and Γ phases brute-forced)', () => {
    const d = run({});
    expect(det(d).rlLo).toBeCloseTo(18.555000206209836, 10);
    expect(det(d).rlHi).toBeCloseTo(21.7341125110353, 10);
    const c = run(def.examples!.find((e) => e.id === 'antenna-cable')!.state);
    expect(det(c).rlLo).toBeCloseTo(12.79825969690062, 10);
    expect(det(c).rlHi).toBeCloseTo(15.394098233119802, 10);
    const a = run(def.examples!.find((e) => e.id === 'adapter')!.state);
    expect(det(a).rlLo).toBeCloseTo(15.883875884131555, 10);
    expect(det(a).rlHi).toBeCloseTo(28.093914789455418, 10);
    const n = run(def.examples!.find((e) => e.id === 'low-dir')!.state);
    expect(det(n).rlLo).toBeCloseTo(23.979400086720375, 10);
    expect(det(n).rlHi).toBe(Infinity);
  });

  it('a very loose target is met just above the null; no exception at the field limit', () => {
    const r = run({ solveFor: 'dir', errMax: 1e4 });
    expect(r.ok).toBe(true);
    expect(val(r, 'dir')).toBeGreaterThan(19);
    expect(val(r, 'dir')).toBeLessThan(21);
  });

  it('review: a target looser than any reachable error gives the RL just below the null', () => {
    const r = run({ solveFor: 'rlTrue', errMax: 1e4 });
    expect(r.ok).toBe(true);
    expect(val(r, 'rlTrue')).toBeGreaterThan(34.9);
    expect(val(r, 'rlTrue')).toBeLessThan(35.1);
  });

  it('solves stay on the meaningful branch (leakage below the device reflection)', () => {
    // directivity 3.5 dB on a 20 dB load is leakage-dominated: the directivity solve returns the branch above it
    const base = run({ dir: 3.5 });
    const d = run({ solveFor: 'dir', errMax: det(base).worst });
    expect(d.ok).toBe(true);
    expect(val(d, 'dir')).toBeGreaterThan(20);
    // the adapter example: the largest RL for its own error is its own RL, not a value beyond the null
    const a = def.examples!.find((e) => e.id === 'adapter')!.state;
    const m = run({ ...a, solveFor: 'rlTrue', errMax: det(run(a)).worst });
    expect(val(m, 'rlTrue')).toBeCloseTo(20, 6);
  });

  it('solve round trips: directivity and largest RL for the error the analysis gives', () => {
    for (const [rl, dir, src, ad, cab] of [[20, 35, 30, null, 0], [14, 40, 25, 30, 1.5], [30, 55, null, null, 0], [6, 25, 20, null, 0.5]] as const) {
      const base = run({ solveFor: 'errMax', rlTrue: rl, dir, srcRl: src, adRl: ad, cableDb: cab });
      const e = det(base).worst;
      const d = run({ solveFor: 'dir', rlTrue: rl, errMax: e, srcRl: src, adRl: ad, cableDb: cab });
      expect(d.ok).toBe(true);
      expect(val(d, 'dir')).toBeCloseTo(dir, 6);
      const m = run({ solveFor: 'rlTrue', dir, errMax: e, srcRl: src, adRl: ad, cableDb: cab });
      expect(m.ok).toBe(true);
      // the largest RL with this error: the given RL, or a larger one when the error first falls with RL (source-match regime)
      expect(val(m, 'rlTrue')).toBeGreaterThanOrEqual(rl - 1e-6);
      expect(det(m).worst).toBeCloseTo(e, 6);
    }
  });

  it('sanity: error grows as directivity falls and as RL rises; the band contains the truth; cable and adapter', () => {
    let prev = 0;
    for (const D of [60, 50, 40, 30, 25]) {
      const w = band({ rho: lin(20), ...terms(D, null, null, 0) }).worst;
      expect(w).toBeGreaterThan(prev);
      prev = w;
    }
    for (const rl of [0, 6, 14, 20, 26]) {
      const b = band({ rho: lin(rl), ...terms(35, 30, null, 0) });
      expect(b.rlLo).toBeLessThanOrEqual(rl);
      expect(b.rlHi).toBeGreaterThanOrEqual(rl);
    }
    expect(terms(40, 20, null, 1).d).toBeCloseTo(lin(38), 14);
    expect(terms(40, 20, null, 1).s).toBeCloseTo(lin(22), 14);
    expect(terms(40, null, 30, 0).d).toBeCloseTo(lin(40) + lin(30), 14);
    // infinite directivity and ideal port: no error
    expect(band({ rho: 0.2, d: 0, s: 0 }).worst).toBeCloseTo(0, 12);
  });

  it('warnings', () => {
    expect(run({ rlTrue: 30, dir: 34 }).warnings.join(' ')).toMatch(/within 6 dB/);
    expect(run({ cableDb: 6 }).warnings.join(' ')).toMatch(/test cable costs/);
    expect(run({ rlTrue: 10, dir: 45, srcRl: 35 }).warnings).toEqual([]);
  });

  it('error paths', () => {
    const err = (p: Partial<RleState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    };
    err({ solveFor: 'dir', errMax: 0.01, srcRl: 20 }, 'Even a perfect coupler leaves an error of 0.09 dB at this return loss, more than the target (0.01 dB).');
    err({ solveFor: 'rlTrue', errMax: 0.01, srcRl: 20, dir: 35 }, 'No return loss can be measured within 0.01 dB with this setup (the smallest error is 0.75 dB, at 7.1 dB).');
    err({ solveFor: 'rlTrue', errMax: 1, srcRl: null, dir: 2, cableDb: 10 }, 'The leakage (directivity 2 dB) is as large as a full reflection: no return loss can be measured.');
    err({ solveFor: 'dir', errMax: 1, rlTrue: 30, adRl: 25, srcRl: null }, 'The adapter (25 dB) reflects at least as much as the device (30 dB): no coupler can measure this return loss.');
    err({ dir: -3 }, 'Directivity cannot be negative.');
    err({ solveFor: 'dir', errMax: 0 }, 'Worst-case error must be more than 0 as a target.');
    err({ srcRl: 0, adRl: null }, 'The source match reflects all of the power back to the device.');
    err({ solveFor: 'dir', rlTrue: 190, errMax: 0.1, srcRl: null }, 'The directivity would have to be more than 200 dB, the most this calculator accepts.');
    err({ solveFor: 'dir', rlTrue: 185, cableDb: 10, errMax: 10 }, 'The directivity would have to be more than 200 dB, the most this calculator accepts.');
    err({ srcRl: 0, adRl: 0 }, 'The source match and the adapter together reflect more than all of the power.');
    err({ solveFor: 'dir', errMax: Infinity }, 'Enter a finite worst-case error as the target.');
    err({ rlTrue: NaN }, 'True return loss is not a number.');
  });

  it('examples: the first equals the defaults, all compute; an infinite error is written to its box', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(ex.state) }).ok, ex.id).toBe(true);
    const st: any = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'low-dir')!.state };
    runCompute(def, st);
    expect(st.errMax).toBe(Infinity);
    // ◎ on directivity from there starts from a finite target
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'dir');
    f.onSolve(st, st);
    expect(st.solveFor).toBe('dir');
    expect(st.errMax).toBe(1);
    expect(runCompute(def, st).ok).toBe(true);
  });

  it('fuzz: 360 random states through runCompute', () => {
    const r = rng(23);
    const modes = ['errMax', 'dir', 'rlTrue'] as const;
    for (let i = 0; i < 360; i++) {
      const st: any = {
        ...def.defaults(),
        solveFor: modes[i % 3],
        rlTrue: r() * 80,
        dir: r() * 90,
        errMax: 10 ** (r() * 3 - 2),
        srcRl: r() < 0.3 ? null : 1 + r() * 59,
        adRl: r() < 0.6 ? null : 5 + r() * 50,
        cableDb: r() < 0.5 ? 0 : r() * 20,
      };
      let rep!: R;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) {
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        expect(rep.error, JSON.stringify(st)).toMatch(/perfect coupler|No return loss|reflect more than|as large as a full reflection|at least as much as the device|more than 200 dB|reflects all of the power/);
        continue;
      }
      for (const x of rep.results) {
        if (typeof x.value === 'number' && x.key !== 'errOut' && x.key !== 'dirError') expect(Number.isFinite(x.value), `${x.key} ${JSON.stringify(st)}`).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), g.id).toBe(true);
      if (st.solveFor !== 'errMax') {
        // the solved setup meets the target
        expect(det(rep).worst).toBeLessThanOrEqual(st.errMax * (1 + 1e-6) + 1e-9);
      }
    }
  });
});
