import { describe, expect, it } from 'vitest';
import { type ImdState, def } from '@/calculators/intermodulation-distortion/def';
import { HD2_REL, HD3_REL, KT0_DBM, P1DB_REL, products } from '@/calculators/intermodulation-distortion/model';
import { runCompute } from '@/core/calc/page';

type Rep = ReturnType<typeof def.compute>;
const res = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<ImdState>) => def.compute({ ...def.defaults(), ...p } as ImdState);
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('intermodulation distortion', () => {
  it('Razavi §2.2 / Pozar §10.2: slope-3 IM3, P1dB 9.6 dB below IIP3, harmonics 6.0 / 9.5 dB below IM2 / IM3', () => {
    expect(P1DB_REL).toBeCloseTo(-9.636, 3);
    expect(HD2_REL).toBeCloseTo(-6.0206, 4);
    expect(HD3_REL).toBeCloseTo(-9.5424, 4);
    expect(KT0_DBM).toBeCloseTo(-173.975, 3);
    // 1 dB more drive: IM3 2 dB closer to the tones
    expect(res(run({ pin: -19 }), 'im3') - res(run({ pin: -20 }), 'im3')).toBeCloseTo(2, 12);
  });

  it('matches an independent time-domain simulation of a cubic (Python, 4096-point DFT)', () => {
    // y = x − (4/3)x³/A_IP² with two tones of amplitude A = 0.03 A_IP: IM3 = −60.9151 dBc
    const pin = 20 * Math.log10(0.03);
    expect(res(run({ ipRef: 'in', ip3: 0, pin }), 'im3')).toBeCloseTo(-60.91514981121607, 9);
  });

  it('matches the independent Python reference values', () => {
    const d = run({});
    expect(res(d, 'nIn')).toBeCloseTo(-110.97518719422808, 10);
    expect(res(d, 'sfdr3')).toBeCloseTo(80.65012479615206, 10);
    expect(res(d, 'sfdr2')).toBeCloseTo(70.48759359711404, 10);
    expect(res(d, 'pim3Out')).toBeCloseTo(-60, 12);
  });

  it('two-tone test: OIP3 = P_out + ΔIM/2', () => {
    const r = run(def.examples!.find((e) => e.id === 'two-tone-test')!.state);
    expect(res(r, 'ip3')).toBeCloseTo(-10 + 15 + 26, 12);
  });

  it('solve round trips for every unknown, input and output referred', () => {
    for (const ipRef of ['in', 'out'] as const)
      for (const pin of [-50, -20, 0]) {
        const st = { ...def.defaults(), ipRef, pin, ip3: 25 } as ImdState;
        const im3 = res(run({ ...st, solveFor: 'im3' }), 'im3');
        expect(res(run({ ...st, solveFor: 'ip3', im3, ip3: 0 }), 'ip3')).toBeCloseTo(25, 10);
        expect(res(run({ ...st, solveFor: 'pin', im3, pin: 0 }), 'pin')).toBeCloseTo(pin, 10);
      }
  });

  it('switching the reference keeps the physics', () => {
    const f = def.fields[1] as any;
    const sel = f.fields.find((x: any) => x.key === 'ipRef');
    const s: any = { ...def.defaults() };
    const before = res(run(s), 'im3');
    sel.apply('in', s, s);
    s.ipRef = 'in';
    expect(s.ip3).toBeCloseTo(10, 12);
    expect(res(run(s), 'im3')).toBeCloseTo(before, 12);
  });

  it('product list and band check', () => {
    const p = products(100e6, 101e6, -60, -50);
    expect(p.map((x) => x.name).slice(0, 2)).toEqual(['f₂−f₁', '2f₁−f₂']);
    expect(p.find((x) => x.name === '2f₂−f₁')!.f).toBeCloseTo(102e6, 3);
    expect(p.find((x) => x.name === '3f₁')!.dbc).toBeCloseTo(-60 + HD3_REL, 12);
    const r = run(def.examples!.find((e) => e.id === 'fm-im2-dab')!.state);
    expect(res(r, 'inBand')).toBe(3);
    expect(r.status?.text).toBe('PRODUCTS IN BAND');
    expect(run({ useBand: true, bandLo: 99.5e6, bandHi: 101.5e6 }).status?.text).toBe('BAND CLEAR');
  });

  it('every error path reports its message', () => {
    const cases: [Partial<ImdState>, string][] = [
      [{ f2: 100e6 }, 'The two tones must have different frequencies (both are 100 MHz).'],
      [{ f1: 0 }, 'Both tone frequencies must be more than 0.'],
      [{ solveFor: 'ip3', pin: -190, im3: -900 }, 'The output third-order intercept would be 280.00 dBm, outside the range this calculator accepts (−100 to +100 dBm).'],
      [{ solveFor: 'pin', ip3: 90, im3: -1 }, 'The input per tone would be 69.50 dBm, outside the range this calculator accepts (−200 to +60 dBm).'],
      [{ nf: -1 }, 'Noise figure cannot be negative.'],
      [{ bw: 0 }, 'Noise bandwidth must be more than 0.'],
      [{ useBand: true, bandLo: 2e8, bandHi: 1e8 }, 'The band’s upper edge (100 MHz) must be above its lower edge (200 MHz).'],
      [{ ipRef: 'x' as any }, 'The intercepts must be given at the input or at the output.'],
      [{ solveFor: 'x' as any }, 'Unknown solve-for choice "x".'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('warnings near compression, above the intercept, wide spacing', () => {
    expect(run({ pin: -2 }).warnings.join(' ')).toMatch(/1 dB compression/);
    expect(run({ pin: 15 }).warnings.join(' ')).toMatch(/at or above the intercept/);
    // a computed IM3 above 0 dBc solves back exactly (harness: ◎ on IP3 after a large drive), with the warning
    const past = run({ solveFor: 'ip3', pin: 15, im3: 10 });
    expect(res(past, 'ip3')).toBeCloseTo(15 - 5 + 20, 12);
    expect(past.warnings.join(' ')).toMatch(/at or above the intercept/);
    expect(run({ f2: 300e6 }).warnings.join(' ')).toMatch(/far apart/);
    expect(run({}).warnings).toEqual([]);
  });

  it('examples compute, the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    // every example is a full state (review 2026-11-29): compute it without merging defaults
    for (const ex of def.examples!) expect(def.compute(ex.state as ImdState).ok, ex.id).toBe(true);
  });

  it('fuzz: 360 random states through runCompute stay finite and recompute stably', () => {
    const r = rng(11);
    const U = (a: number, b: number) => a + (b - a) * r();
    const L = (a: number, b: number) => a * (b / a) ** r();
    let ok = 0;
    for (let i = 0; i < 360; i++) {
      const st: ImdState = {
        ...def.defaults(),
        solveFor: (['im3', 'ip3', 'pin'] as const)[i % 3],
        f1: L(1, 1e12),
        f2: L(1, 1e12),
        pin: U(-200, 60),
        gain: U(-50, 100),
        ipRef: r() < 0.5 ? 'in' : 'out',
        ip3: U(-100, 100),
        im3: U(-1000, -0.01),
        useIp2: r() < 0.5,
        ip2: U(-100, 100),
        noiseFrom: r() < 0.5 ? 'nf' : 'level',
        nf: U(0, 60),
        bw: L(1e-3, 1e12),
        floor: U(-300, 60),
        useBand: r() < 0.4,
        bandLo: L(1, 1e12),
        bandHi: L(1, 1e12),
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
      for (const t of rep.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(v).not.toMatch(/NaN|undefined|Infinity/);
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite) && s.x.every(Number.isFinite), g.id).toBe(true);
      const rep2 = def.compute({ ...st });
      expect(rep2.ok).toBe(true);
      expect(res(rep2, 'sfdr3') - res(rep, 'sfdr3')).toBeCloseTo(0, 8);
    }
    expect(ok).toBeGreaterThan(150);
  });
});
