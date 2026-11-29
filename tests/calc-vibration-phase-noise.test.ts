import { describe, expect, it } from 'vitest';
import { type VibState, def } from '@/calculators/vibration-phase-noise/def';
import { besselJ, psdMoment, randomL } from '@/calculators/vibration-phase-noise/model';
import { runCompute } from '@/core/calc/page';

type Rep = ReturnType<typeof def.compute>;
const res = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<VibState>) => def.compute({ ...def.defaults(), ...p } as VibState);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('vibration-induced phase noise', () => {
  it('CTS “Vibration Induced Phase Noise in Quartz Oscillators”: 200 MHz, 1 ppb/g, 1 g at 100 Hz → −60 dBc', () => {
    expect(res(run(ex('cts-sine')), 'spur')).toBeCloseTo(-60, 10);
  });

  it('CTS paper random table: 10 MHz, 1 ppb/g, 0.1 g²/Hz → −53, −73, −93, −113, −133 dBc/Hz at 1 Hz … 10 kHz', () => {
    const table: [number, number][] = [[1, -53], [10, -73], [100, -93], [1e3, -113], [1e4, -133]];
    for (const [f, l] of table) expect(Math.round(randomL(1e-9, 10e6, 0.1, f)), String(f)).toBe(l);
    expect(Math.round(res(run(ex('cts-random')), 'pn'))).toBe(-73);
  });

  it('CTS paper mount resonance: 100 MHz, 2 ppb/g × Q 10 at 500 Hz, 1 g → −54 dBc (−74 dBc without)', () => {
    const base = { ...ex('cts-sine'), f0: 100e6, fv: 500, amp: 1 };
    expect(Math.round(res(run({ ...base, gamma: 20e-9 }), 'spur'))).toBe(-54);
    expect(Math.round(res(run({ ...base, gamma: 2e-9 }), 'spur'))).toBe(-74);
  });

  it('matches the independent Python reference (numerical integrals, Bessel integral form)', () => {
    const d = run({});
    expect(res(d, 'pn')).toBeCloseTo(-76.98970004336019, 10);
    expect(res(d, 'gRms')).toBeCloseTo(8.899438184514796, 12);
    expect(res(d, 'jitter') / 7.08194788903147e-12).toBeCloseTo(1, 9);
    expect(besselJ(1, 0.5)).toBeCloseTo(0.24226845767487412, 14);
    expect(besselJ(1, 2)).toBeCloseTo(0.5767248077568736, 14);
    expect(Math.abs(besselJ(0, 2.404826))).toBeLessThan(1e-6);
  });

  it('multiplication adds 20·log₁₀ N and keeps the time jitter', () => {
    const a = run({ ...ex('cts-sine'), mult: 1 });
    const b = run({ ...ex('cts-sine'), mult: 50 });
    expect(res(b, 'spur') - res(a, 'spur')).toBeCloseTo(20 * Math.log10(50), 10);
    expect(res(b, 'jitter') / res(a, 'jitter')).toBeCloseTo(1, 12);
  });

  it('profile moments: flat band ∫G = G·(f₂ − f₁), ∫G/f² = G·(1/f₁ − 1/f₂)', () => {
    const p = [{ f: 20, g: 0.04 }, { f: 2000, g: 0.04 }];
    expect(psdMoment(p, 0)).toBeCloseTo(0.04 * 1980, 12);
    expect(psdMoment(p, -2)).toBeCloseTo(0.04 * (1 / 20 - 1 / 2000), 14);
  });

  it('solve round trips for every unknown', () => {
    const sine = { ...ex('cts-sine'), amp: 0.7, ampForm: 'rms' as const };
    const spur = res(run({ ...sine, solveFor: 'spur' }), 'spur');
    expect(res(run({ ...sine, solveFor: 'gamma', spur, gamma: 5e-9 }), 'gamma') / 1e-9).toBeCloseTo(1, 10);
    expect(res(run({ ...sine, solveFor: 'amp', spur, amp: 3 }), 'amp') / 0.7).toBeCloseTo(1, 10);
    for (const psdMode of ['flat', 'points'] as const) {
      const st = { ...def.defaults(), psdMode, fm: 300 };
      const pn = res(run({ ...st, solveFor: 'pn' }), 'pn');
      expect(res(run({ ...st, solveFor: 'gamma', pn, gamma: 3e-9 }), 'gamma') / 1e-9).toBeCloseTo(1, 10);
      if (psdMode === 'flat') expect(res(run({ ...st, solveFor: 'psd', pn, psd: 1 }), 'psd') / 0.04).toBeCloseTo(1, 10);
    }
  });

  it('switching the vibration type moves the unknown and the read-out offset', () => {
    const vibSel = (def.fields[1] as any).fields.find((f: any) => f.key === 'vib');
    const s: any = { ...def.defaults(), vib: 'sine', solveFor: 'amp', fm: 1e5 };
    vibSel.apply('random', s, s);
    expect(s.solveFor).toBe('pn');
    expect(s.fm).toBe(200);
    expect(runCompute(def as any, s).ok).toBe(true);
  });

  it('every error path reports its message', () => {
    const cases: [Partial<VibState>, string][] = [
      [{ f0: 0 }, 'Oscillator frequency must be more than 0.'],
      [{ mult: 0 }, 'Multiplication must be more than 0.'],
      [{ gamma: 0 }, 'g-sensitivity must be more than 0.'],
      [{ solveFor: 'amp' }, 'The amplitude can only be solved for with sinusoidal vibration.'],
      [{ solveFor: 'psd', psdMode: 'points' }, 'The PSD can only be solved for with a flat random-vibration level.'],
      [{ solveFor: 'spur' }, 'The sideband level applies to sinusoidal vibration only.'],
      [{ vib: 'sine', solveFor: 'pn' }, 'The phase-noise density applies to random vibration only.'],
      [{ vib: 'sine', solveFor: 'spur', fv: 0 }, 'Vibration frequency must be more than 0.'],
      [{ vib: 'sine', solveFor: 'spur', amp: 0 }, 'Amplitude must be more than 0.'],
      [{ fLo: 0 }, 'The lower band frequency must be more than 0.'],
      [{ fHi: 10 }, 'The upper band frequency (10 Hz) must be above the lower one (20 Hz).'],
      [{ psd: 0 }, 'Acceleration PSD must be more than 0.'],
      [{ fm: 5000 }, 'The read-out offset (5 kHz) is outside the vibration band (20 Hz – 2 kHz).'],
      [{ psdMode: 'points', psdPts: [{ f: 10, g: 0.1 }] }, 'A PSD profile needs at least two points.'],
      [{ psdMode: 'points', psdPts: [{ f: 10, g: 0.1 }, { f: 10, g: 0.2 }] }, 'Two PSD points have the same frequency (10 Hz).'],
      [{ psdMode: 'points', psdPts: [{ f: 10, g: 0 }, { f: 100, g: 0.2 }] }, 'PSD point 1 needs a frequency and a level above 0.'],
      [{ staticPts: [] }, 'The static phase-noise list has no points.'],
      [{ staticPts: [{ f: 0, l: -100 }] }, 'Static point 1 offset must be more than 0.'],
      [{ staticPts: [{ f: 10, l: -100 }, { f: 10, l: -120 }] }, 'Two static points have the same offset (10 Hz).'],
      [{ vib: 'sine', solveFor: 'gamma', spur: 100 }, 'The g-sensitivity would be 2×10⁸ ppb/g, outside the range this calculator accepts (1×10⁻⁶ ppb/g to 1×10⁶ ppb/g).'],
      [{ solveFor: 'psd', pn: 100 }, 'The acceleration PSD would be 2×10¹⁶ g²/Hz, outside the range this calculator accepts (1×10⁻¹² g²/Hz to 10000 g²/Hz).'],
      [{ vib: 'sine', solveFor: 'amp', spur: 300 }, 'The amplitude would be 2×10¹⁸ g, outside the range this calculator accepts (1×10⁻⁶ g to 10000 g).'],
      [{ solveFor: 'x' as any }, 'Unknown solve-for choice "x".'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('warnings: large modulation index, large integrated phase, strong degradation', () => {
    expect(run({ ...ex('cts-sine'), fv: 1, amp: 5 }).warnings.join(' ')).toMatch(/modulation index/);
    expect(run({ gamma: 1e-6 }).warnings.join(' ')).toMatch(/integrated phase/);
    expect(run({}).warnings.join(' ')).toMatch(/more than 20 dB/);
    expect(run({ ...ex('cts-sine') }).warnings).toEqual([]);
  });

  it('examples compute, the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    // every example is a full state (review 2026-11-29): compute it without merging defaults
    for (const e of def.examples!) expect(def.compute(e.state as VibState).ok, e.id).toBe(true);
  });

  it('fuzz: 360 random states through runCompute stay finite and recompute stably', () => {
    const r = rng(31);
    const U = (a: number, b: number) => a + (b - a) * r();
    const L = (a: number, b: number) => a * (b / a) ** r();
    const solves = ['spur', 'pn', 'gamma', 'amp', 'psd'] as const;
    let ok = 0;
    for (let i = 0; i < 360; i++) {
      const st: VibState = {
        ...def.defaults(),
        solveFor: solves[i % 5],
        vib: r() < 0.5 ? 'sine' : 'random',
        f0: L(1e3, 1e12),
        mult: L(1e-6, 1e6),
        gamma: L(1e-15, 1e-3),
        amp: L(1e-6, 1e4),
        ampForm: r() < 0.5 ? 'pk' : 'rms',
        fv: L(1e-3, 1e7),
        psdMode: r() < 0.5 ? 'flat' : 'points',
        psd: L(1e-12, 1e4),
        fLo: L(1e-3, 1e7),
        fHi: L(1e-3, 1e7),
        psdPts: Array.from({ length: 2 + Math.floor(r() * 5) }, () => ({ f: L(1e-3, 1e7), g: L(1e-12, 1e4) })),
        fm: L(1e-3, 1e7),
        spur: U(-400, 400),
        pn: U(-400, 400),
        useStatic: r() < 0.5,
        staticPts: Array.from({ length: 1 + Math.floor(r() * 5) }, () => ({ f: L(1e-3, 1e9), l: U(-250, 0) })),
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
        expect(x.display).not.toMatch(/NaN|undefined|Infinity|null/);
      }
      for (const t of rep.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(v).not.toMatch(/NaN|undefined|Infinity/);
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite) && s.x.every(Number.isFinite), g.id).toBe(true);
      const rep2 = def.compute({ ...st, psdPts: st.psdPts.map((p) => ({ ...p })), staticPts: st.staticPts.map((p) => ({ ...p })) });
      expect(rep2.ok).toBe(true);
      expect(res(rep2, 'jitter') / res(rep, 'jitter')).toBeCloseTo(1, 8);
    }
    expect(ok).toBeGreaterThan(30);
  });
});
