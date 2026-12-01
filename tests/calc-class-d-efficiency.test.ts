import { describe, expect, it } from 'vitest';
import { def, PRESETS, type ClassDState } from '@/calculators/class-d-efficiency/def';
import { channelLosses, classAB, pMax, type Stage } from '@/calculators/class-d-efficiency/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<ClassDState>) => def.compute({ ...def.defaults(), ...p });
const res = (r: CalcReport, k: string) => {
  const x = r.results.find((y) => y.key === k);
  return (x ? x.value : (r.details as any)?.[k]) as number;
};
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const st = (p: Partial<Stage> = {}): Stage => ({ bridge: 'fb', vbus: 24, rl: 4, rds: 0.12, dcr: 0, fsw: 400e3, tsw: 0, qg: 0, vdrv: 0, coss: 0, ...p });

describe('class D: TI TPA3116D2 data sheet (SLOS708G) eq. 2, unclipped output power', () => {
  it('21 V, 4 Ω, R_S = r_DS(on) 120 mΩ: ((4/4.24)·21)²/8 = 49.06 W unclipped at 100 % modulation (§6.6 tabulates 50 W at 10 % THD)', () => {
    const r = run(ex('tpa3116-eq2'));
    expect(res(r, 'pmax')).toBeCloseTo(((4 / 4.24) * 21) ** 2 / 8, 9);
    expect(res(r, 'pmax')).toBeCloseTo(49.061053756, 8);
    expect(r.results.find((x) => x.key === 'pmax')!.note).not.toContain('1.25');
  });
  it('presets carry the data-sheet figures', () => {
    expect(PRESETS.tpa3116).toMatchObject({ rds: 0.12, iq: 0.032, vbus: 24, fsw: 400e3 });
    expect(PRESETS.tpa3255).toMatchObject({ rds: 0.085, vbus: 51, fsw: 450e3 });
    // review regression: TPA3255 I_q from P_idle = 2.5 W (§7.6, 4 channels switching), not the 24 mA GVDD row
    expect(51 * PRESETS.tpa3255.iq).toBeCloseTo(2.5, 12);
    // review regression: tabulated ratings, not the ×1.25 rule (TPA3255 §7.6: 255 W at 1 %, 315 W at 10 % THD)
    expect(run(ex('tpa3255-100w')).results.find((x) => x.key === 'pmax')!.note).toContain('255 W at 1 %, 315 W at 10 % THD');
  });
});

describe('class D: IR AN-1070 loss terms', () => {
  it('conduction = I_rms²·R_DS(on) per conducting switch; gate = 2·Q_g·V_drv·f_sw per leg; C_oss = ½·C·V²·f per switch', () => {
    const l = channelLosses(st({ bridge: 'hb', qg: 20e-9, vdrv: 12, coss: 300e-12, vbus: 48 }), 50);
    expect(l.cond).toBeCloseTo((50 / 4) * 0.12, 12);
    expect(l.gate).toBeCloseTo(2 * 20e-9 * 12 * 400e3, 12);
    expect(l.coss).toBeCloseTo(2 * 0.5 * 300e-12 * 48 ** 2 * 400e3, 12);
  });
  it('switching = ½·V_bus·I·(t_r + t_f)·f_sw with the average |i| of the sine (2/π·I_pk)', () => {
    const l = channelLosses(st({ bridge: 'hb', tsw: 20e-9, vbus: 48 }), 50);
    expect(l.sw).toBeCloseTo(0.5 * 48 * ((2 / Math.PI) * 5) * 20e-9 * 400e3, 12);
  });
  it('a full bridge has twice the conducting switches and inductors of a half bridge', () => {
    const fb = channelLosses(st({ dcr: 0.02 }), 10);
    const hb = channelLosses(st({ bridge: 'hb', dcr: 0.02 }), 10);
    expect(fb.cond / hb.cond).toBeCloseTo(2, 12);
    expect(fb.dcr / hb.dcr).toBeCloseTo(2, 12);
  });
});

describe('class D: independent Python re-implementation (scratch cd_ref.py: numerically averaged losses, bisection for R_DS(on); 116 points, losses and η to 2e-7, R_DS(on) to 1.5e-4)', () => {
  it('defaults (TPA3116D2, 24 V, 2 × 20 W, 4 Ω, DCR 20 mΩ): η 91.8105 %, loss 3.568 W, class AB 40.391 %', () => {
    const r = run({});
    expect(res(r, 'eta')).toBeCloseTo(91.8105031, 6);
    expect(res(r, 'loss')).toBeCloseTo(3.568, 9);
    expect(res(r, 'etaAB')).toBeCloseTo(40.390933, 4);
    expect(res(r, 'pmax')).toBeCloseTo(62.887588436, 8);
  });
  it('discrete 48 V bridge, 100 W into 8 Ω, 95 %: R_DS(on) ≤ 65.755 mΩ; switching 1.2223 W', () => {
    const r = run(ex('discrete-rds'));
    expect(res(r, 'rds')).toBeCloseTo(0.0657555, 6);
    expect(res(r, 'sw')).toBeCloseTo(1.2223105, 5);
  });
  it('half bridge 48 V, 4 Ω, 50 W: η 94.4918 %; TPA3255 2 × 100 W (I_q = 2.5 W/51 V): η 93.8967 %', () => {
    expect(res(run(ex('half-bridge')), 'eta')).toBeCloseTo(94.4918165, 5);
    expect(res(run(ex('tpa3255-100w')), 'eta')).toBeCloseTo(93.8967136, 6);
  });
});

describe('class D: solve round trip', () => {
  const pts: Partial<ClassDState>[] = [{}, ex('half-bridge'), ex('tpa3255-100w'), { ...ex('discrete-rds'), solveFor: 'eta', rds: 0.03 }, { pout: 3, nch: 1, iq: 0.01, tsw: 10e-9, qg: 5e-9, vdrv: 5, coss: 1e-10 }];
  pts.forEach((p, i) => {
    it(`point ${i}: R_DS(on) → η → R_DS(on)`, () => {
      const a = run({ ...p, solveFor: 'eta' });
      expect(a.ok).toBe(true);
      const b = run({ ...p, solveFor: 'rds', eta: res(a, 'eta') });
      expect(b.ok).toBe(true);
      const rds = { ...def.defaults(), ...p }.rds;
      expect(Math.abs(res(b, 'rds') / rds - 1)).toBeLessThan(1e-6);
    });
  });
});

describe('class D: physics sanity', () => {
  it('ideal switches and no fixed losses → 100 %; efficiency rises with output when fixed losses exist', () => {
    expect(res(run({ rds: 0, dcr: 0, iq: 0 }), 'eta')).toBeCloseTo(100, 9);
    const lo = res(run({ pout: 1 }), 'eta');
    const hi = res(run({ pout: 30 }), 'eta');
    expect(hi).toBeGreaterThan(lo);
  });
  it('class AB: π/4 = 78.54 % at full swing with no bias; maximum dissipation 2V_S²/(π²R) at V_p = 2V_S/π', () => {
    const full = (24 * 24) / (2 * 4);
    expect(classAB('fb', 24, 4, full, 0).eta).toBeCloseTo(Math.PI / 4, 12);
    const vp = (2 * 24) / Math.PI;
    expect(classAB('fb', 24, 4, (vp * vp) / 8, 0).pd).toBeCloseTo((2 * 24 * 24) / (Math.PI ** 2 * 4), 12);
  });
  it('a half bridge reaches a quarter of the bridge power from the same bus (ideal switches)', () => {
    expect(pMax(st({ rds: 0 })) / pMax(st({ rds: 0, bridge: 'hb' }))).toBeCloseTo(4, 12);
  });
});

describe('class D: errors (exact wording)', () => {
  const e = (p: Partial<ClassDState>) => run(p).error;
  it('no answer', () => {
    expect(e({ pout: 70 })).toBe('The output power (70 W) is more than this supply delivers into the load before clipping (62.9 W).');
    expect(e({ solveFor: 'rds', eta: 99 })).toBe('Even with zero on-resistance the other losses (1.17 W) hold the efficiency at 97.16 %, below the target (99.00 %).');
  });
  it('input errors', () => {
    expect(e({ solveFor: 'rds', eta: 100 })).toBe('Efficiency target must be between 0 and 100 %.');
    expect(e({ vbus: 0 })).toBe('Supply must be more than 0.');
    expect(e({ rl: 0 })).toBe('Load must be more than 0.');
    expect(e({ nch: 1.5 })).toBe('Channels must be a whole number of 1 or more.');
    expect(e({ pout: 0 })).toBe('Output per channel must be more than 0.');
    expect(e({ iq: -1 })).toBe('Quiescent current cannot be negative.');
    expect(e({ tsw: -1 })).toBe('Rise + fall time cannot be negative.');
    expect(e({ qg: -1 })).toBe('Gate charge cannot be negative.');
    expect(e({ vdrv: -1 })).toBe('Gate drive cannot be negative.');
    expect(e({ coss: -1 })).toBe('Output capacitance cannot be negative.');
    expect(e({ dcr: -1 })).toBe('Inductor resistance cannot be negative.');
    expect(e({ iqAB: -1 })).toBe('Class-AB bias cannot be negative.');
    expect(e({ fsw: 0 })).toBe('Switching frequency must be more than 0.');
    expect(e({ rds: -1 })).toBe('On-resistance cannot be negative.');
    expect(e({ rds: NaN })).toBe('On-resistance is not a number.');
    expect(e({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    for (const p of [{ pout: 70 }, { solveFor: 'rds' as const, eta: 99 }]) expect(run(p).errorDetail!.length).toBeGreaterThanOrEqual(3);
  });
});

describe('class D: warnings, notes and switches', () => {
  it('near the power limit; low load', () => {
    expect(run({ pout: 60 }).warnings.some((w) => w.includes('of the unclipped limit'))).toBe(true);
    expect(run({ rl: 1.5, pout: 5 }).warnings.some((w) => w.includes('below what most class-D stages are rated for'))).toBe(true);
  });
  it('integrated-part and low-power notes', () => {
    expect(run({}).notes.some((n) => n.startsWith('Integrated parts do not publish'))).toBe(true);
    expect(run(ex('idle-1w')).notes.some((n) => n.includes('fixed losses'))).toBe(true);
  });
  it('switching the output stage or the part brings an unreachable power back into range', () => {
    const f = (def.fields[0] as any).fields;
    const s1: any = { ...def.defaults() };
    s1.bridge = 'hb';
    f.find((x: any) => x.key === 'bridge').apply('hb', s1, s1);
    expect(run(s1).ok).toBe(true);
    const s2: any = { ...def.defaults(), ...ex('tpa3255-100w') };
    s2.preset = 'tpa3116';
    f.find((x: any) => x.key === 'preset').apply('tpa3116', s2, s2);
    expect(run(s2).ok).toBe(true);
    expect(s2.pout).toBe(50);
  });
  it('review regression: choosing a part while solving R_DS(on) returns to the efficiency analysis of that part', () => {
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'preset');
    const s: any = { ...def.defaults(), ...ex('discrete-rds') };
    s.preset = 'tpa3116';
    f.apply('tpa3116', s, s);
    def.sync!(s);
    expect(s.solveFor).toBe('eta');
    expect(s.preset).toBe('tpa3116');
    expect(res(run(s), 'rds')).toBe(0.12);
  });
  it('review regression: full → half → full bridge returns to 20 W; the power is only lowered when above the new limit', () => {
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'bridge');
    const s: any = { ...def.defaults() };
    s.bridge = 'hb';
    f.apply('hb', s, s);
    expect(s.pout).toBe(13); // 80 % of the 16.8 W half-bridge limit
    expect(run(s).ok).toBe(true);
    s.bridge = 'fb';
    f.apply('fb', s, s);
    expect(s.pout).toBe(20);
    const t: any = { ...def.defaults(), pout: 5 };
    t.bridge = 'hb';
    f.apply('hb', t, t);
    expect(t.pout).toBe(5);
  });
  it('review regression: a low efficiency target is capped by the output-power limit, not reported as a supply problem', () => {
    const r = run({ solveFor: 'rds', eta: 50, pout: 50, nch: 1, iq: 0 });
    expect(r.ok).toBe(true);
    expect(res(r, 'rds')).toBeCloseTo((24 * 4 / Math.sqrt(400) - 4) / 2 - 0.02, 12); // 0.38 Ω
    expect(res(r, 'pmax')).toBeCloseTo(50, 9);
    expect(r.warnings.some((w) => w.startsWith('R_DS(on) is capped at 380 mΩ'))).toBe(true);
    expect(run({ solveFor: 'rds', eta: 50, pout: 80 }).error).toBe('The output power (80 W) is more than this supply delivers into the load before clipping (70.6 W).');
  });
  it('editing a preset value switches the part to Custom', () => {
    const s: ClassDState = { ...def.defaults(), rds: 0.1 };
    def.sync!(s);
    expect(s.preset).toBe('custom');
    const t = def.defaults();
    def.sync!(t);
    expect(t.preset).toBe('tpa3116');
  });
  it('no warnings for the defaults', () => expect(run({}).warnings).toEqual([]));
});

// ── fuzz through runCompute (core range guard and write-back included)
type Scope = Record<string, any>;
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function randomize(fields: FieldSpec[], scope: Scope, rnd: () => number): void {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') randomize(f.fields, scope, rnd);
    else if (f.kind === 'number') {
      const lo = f.min ?? -1e3;
      const hi = f.max ?? 1e3;
      let v = lo > 0 && hi / lo > 100 ? lo * (hi / lo) ** rnd() : lo + (hi - lo) * rnd();
      if (f.integer) v = Math.min(hi, Math.max(lo, Math.round(v)));
      scope[f.key] = v;
    } else if (f.kind === 'select') {
      const o = f.options[Math.floor(rnd() * f.options.length)];
      scope[f.key] = typeof o === 'string' ? o : o.value;
    }
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('class D: examples and fuzz', () => {
  it('first example equals the defaults; every example computes without warnings', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const x of def.examples!) {
      const r = run(x.state);
      expect(r.ok, x.id).toBe(true);
      expect(r.warnings, x.id).toEqual([]);
    }
  });
  it('400 random states over every field and option: never throws, finite, readable, stable', () => {
    const rnd = rng(17);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const s: Scope = def.defaults();
      randomize(def.fields, s, rnd);
      // keep half the powers reachable so both branches are exercised
      if (i % 2) s.pout = Math.min(s.pout, 0.5 * pMax({ bridge: s.bridge, vbus: s.vbus, rl: s.rl, rds: s.rds, dcr: s.dcr, fsw: 1, tsw: 0, qg: 0, vdrv: 0, coss: 0 }));
      s.solveFor = def.solve!.options[i % 2].key;
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (!r.ok) {
        expect((r.status as any)?.text === 'OUT OF RANGE' || /^(The output power|Even with zero|Efficiency target)/.test(r.error!), `${i} ${r.error}`).toBe(true);
        expect(r.errorDetail?.length, `${i} ${r.error}`).toBeGreaterThan(0);
        expect(BAD.test(r.error!)).toBe(false);
        continue;
      }
      ok++;
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${i} ${x.key}`).toBe(true);
        expect(BAD.test(x.display + (x.note ?? '')), `${i} ${x.key} ${x.display}`).toBe(false);
      }
      for (const t of [r.summary ?? '', ...r.warnings, ...r.notes]) expect(BAD.test(t), t).toBe(false);
      for (const g of r.graphs) for (const q of g.series ?? []) expect(q.x.every(Number.isFinite) && q.y.every(Number.isFinite), `${i} ${g.id}`).toBe(true);
      const again = runCompute(def, structuredClone(s));
      expect(again.ok).toBe(true);
      for (const x of r.results) {
        const y = again.results.find((z) => z.key === x.key);
        if (typeof x.value === 'number' && typeof y?.value === 'number') expect(Math.abs(y.value - x.value), `${i} ${x.key}`).toBeLessThanOrEqual(1e-9 * Math.max(Math.abs(x.value), 1e-12));
      }
    }
    // random efficiency targets are mostly out of reach (the fixed losses alone exceed them), so the R_DS(on) half fails often
    expect(ok).toBeGreaterThan(80);
  });
  it('compute is fast (< 5 ms average)', () => {
    const t = performance.now();
    for (let i = 0; i < 100; i++) run({ pout: 1 + i / 5 });
    expect((performance.now() - t) / 100).toBeLessThan(5);
  });
});
