import { describe, expect, it } from 'vitest';
import { AMPS, def, type HpState } from '@/calculators/headphone-power/def';
import { ampLimit, deviationDb, nioshHours, sensMwFromV, sensVFromMw } from '@/calculators/headphone-power/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<HpState>) => def.compute({ ...def.defaults(), ...p });
const det = (r: CalcReport) => r.details as Record<string, any>;
const res = (r: CalcReport, k: string) => {
  const x = r.results.find((y) => y.key === k);
  return (x ? x.value : det(r)?.[k]) as number;
};
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;

describe('headphones: TI OPA1622 data sheet (SBOS727B) §9.2 headphone-amplifier design', () => {
  it('eq. 7: 150 mW into 32 Ω needs V_O = √(0.15 · 32) = 2.19 V rms; eq. 6: 95 dB/mW → 95 + 10·log(150) dB SPL', () => {
    const r = run(ex('opa1622-150mw'));
    expect(r.ok).toBe(true);
    expect(res(r, 'vr')).toBeCloseTo(2.19089, 5);
    expect(res(r, 'spl')).toBeCloseTo(95 + 10 * Math.log10(150), 9);
  });
  it('electrical characteristics: 130 mA limit into 32 Ω caps the headphone peak at 4.16 V, not the ±14.1 V swing', () => {
    const lim = ampLimit(15, 0.9, 32, 0, 0.13, 'se', 'split');
    expect(lim.vSwing).toBeCloseTo(14.1, 12);
    expect(lim.vPk).toBeCloseTo(4.16, 12);
    expect(lim.limitedBy).toBe('current');
  });
});

describe('headphones: independent Python re-implementation (scratch ref.py, 180 random points agree to 4e-15)', () => {
  it('defaults (HD 600, 85 dB SPL, CF 20 dB, TPA6120A2): 251.189 mV, 10.516 mW sine, rail ±6.0956 V, 97.929 dB max', () => {
    const r = run({});
    expect(res(r, 'vr')).toBeCloseTo(0.251188643, 8);
    expect(res(r, 'psine')).toBeCloseTo(0.010515956, 8);
    expect(res(r, 'railNeed')).toBeCloseTo(6.095615979, 8);
    expect(res(r, 'vmax')).toBeCloseTo(11.129032258, 8);
    expect(res(r, 'lMaxProg')).toBeCloseTo(97.929148025, 8);
    expect(res(r, 'sMw')).toBeCloseTo(91.771212547, 8);
  });
  it('DT 770 PRO 250 Ω, single supply, solve rail: 9.548159419 V', () => {
    expect(res(run(ex('dt770-rail')), 'vsup')).toBeCloseTo(9.548159419, 8);
  });
  it('balanced, 120 Ω output, 64 Ω peak: response change +4.361115212 dB, max 103.316588825 dB SPL', () => {
    const r = run({ ...ex('rout-120'), topology: 'btl', vsup: 5 });
    expect(res(r, 'dev')).toBeCloseTo(4.361115212, 8);
    expect(res(r, 'vmax')).toBeCloseTo(1.473684211, 8);
    expect(res(r, 'lMaxProg')).toBeCloseTo(103.316588825, 8);
  });
});

describe('headphones: solve round trips', () => {
  const pts: Partial<HpState>[] = [{}, ex('m50x-current'), ex('rout-120'), { ...ex('dt770-rail'), solveFor: 'vrms' }, { topology: 'btl', supply: 'single', vsup: 5, vdrop: 0.4, sensAs: 'mw', sensMw: 110, z: 16, cf: 12, spl: 92 }];
  pts.forEach((p, i) => {
    it(`point ${i}: level → voltage → level, power form, and rail`, () => {
      const a = run({ ...p, solveFor: 'vrms' });
      expect(a.ok).toBe(true);
      const target = { ...def.defaults(), ...p }.spl;
      const b = run({ ...p, solveFor: 'spl', driveAs: 'v', vrms: res(a, 'vr') });
      expect(Math.abs(res(b, 'spl') - target)).toBeLessThan(1e-9);
      const c = run({ ...p, solveFor: 'spl', driveAs: 'p', pw: res(a, 'pavg') });
      expect(Math.abs(res(c, 'spl') - target)).toBeLessThan(1e-9);
      const rr = run({ ...p, solveFor: 'vsup', ilim: null });
      const back = run({ ...p, solveFor: 'vrms', ilim: null, vsup: res(rr, 'vsup') });
      expect(Math.abs(res(back, 'headroom'))).toBeLessThan(1e-6);
    });
  });
});

describe('headphones: physics sanity', () => {
  it('dB/mW ↔ dB/V: equal at 1 kΩ, +14.95 dB at 32 Ω, +5.23 dB at 300 Ω; round trip', () => {
    expect(sensVFromMw(100, 1000)).toBeCloseTo(100, 12);
    expect(sensVFromMw(100, 32) - 100).toBeCloseTo(14.9485, 4);
    expect(sensVFromMw(97, 300) - 97).toBeCloseTo(5.2288, 4);
    expect(sensMwFromV(sensVFromMw(93.3, 47), 47)).toBeCloseTo(93.3, 12);
  });
  it('+6.02 dB per doubling of the voltage; +3.01 dB per doubling of the power', () => {
    const a = res(run({ solveFor: 'spl', driveAs: 'v', vrms: 0.1 }), 'spl');
    expect(res(run({ solveFor: 'spl', driveAs: 'v', vrms: 0.2 }), 'spl') - a).toBeCloseTo(20 * Math.log10(2), 12);
    expect(res(run({ solveFor: 'spl', driveAs: 'p', pw: 2e-3 }), 'spl') - res(run({ solveFor: 'spl', driveAs: 'p', pw: 1e-3 }), 'spl')).toBeCloseTo(10 * Math.log10(2), 12);
  });
  it('R_out = 0: no loss and no response change; the change grows with R_out', () => {
    expect(deviationDb(32, 64, 0)).toBe(0);
    expect(deviationDb(32, 64, 10)).toBeLessThan(deviationDb(32, 64, 100));
    expect(res(run({ rout: 0 }), 'lossDb')).toBe(0);
  });
  it('a balanced output doubles the swing (+6.02 dB of maximum level) when swing-limited', () => {
    const se = res(run({ ilim: null }), 'lMaxSine');
    const bt = res(run({ ilim: null, topology: 'btl', vdrop: 0 , rout: 0}), 'lMaxSine') - res(run({ ilim: null, vdrop: 0, rout: 0 }), 'lMaxSine');
    expect(se).toBeGreaterThan(0);
    expect(bt).toBeCloseTo(20 * Math.log10(2), 12);
  });
  it('NIOSH 98-126: 85 dB → 8 h, 88 → 4 h, 94 → 1 h, 100 → 15 min', () => {
    expect(nioshHours(85)).toBe(8);
    expect(nioshHours(88)).toBeCloseTo(4, 12);
    expect(nioshHours(94)).toBeCloseTo(1, 12);
    expect(nioshHours(100) * 60).toBeCloseTo(15, 9);
  });
  it('presets: TPA6120A2 3.5 V dropout from the ±15 V / −11.5 V min swing; OPA1622 130 mA', () => {
    expect(AMPS.tpa6120.vdrop).toBe(15 - 11.5);
    expect(AMPS.opa1622.ilim).toBe(0.13);
  });
});

describe('headphones: errors (exact wording)', () => {
  const e = (p: Partial<HpState>) => run(p).error;
  it('rail solve with a current limit below the needed peak: the rail is still given, with a clipping warning (no error)', () => {
    const r = run({ solveFor: 'vsup', z: 32, sensAs: 'mw', sensMw: 90, spl: 100, ilim: 0.1 });
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.includes('current limit 100 mA') && w.includes('No rail can lift'))).toBe(true);
  });
  it('input errors', () => {
    expect(e({ z: 0 })).toBe('Impedance must be more than 0.');
    expect(e({ cf: -1 })).toBe('Crest factor cannot be negative.');
    expect(e({ vdrop: -1 })).toBe('Dropout cannot be negative.');
    expect(e({ rout: -1 })).toBe('Output impedance cannot be negative.');
    expect(e({ ilim: 0 })).toBe('Current limit must be more than 0.');
    expect(e({ zpk: 0 })).toBe('Peak impedance must be more than 0.');
    expect(e({ solveFor: 'spl', driveAs: 'p', pw: 0 })).toBe('Power must be more than 0.');
    expect(e({ solveFor: 'spl', driveAs: 'v', vrms: 0 })).toBe('Voltage must be more than 0.');
    expect(e({ vsup: 0 })).toBe('Supply rail must be more than 0.');
    expect(e({ z: NaN })).toBe('Impedance is not a number.');
    expect(e({ solveFor: 'x' as any })).toBe('Unknown solve-for choice "x".');
    expect(e({ spl: 200 })).toBe('The average level (200.0 dB SPL) needs 141 kV at the headphones, more than the 1 kV this calculator accepts.');
    for (const p of [{ spl: 200 }]) expect(run(p).errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
});

describe('headphones: warnings and notes', () => {
  it('clipping (swing) and clipping (current)', () => {
    expect(run({ spl: 110 }).warnings.some((w) => w.includes('The amplifier clips') && w.includes('voltage swing'))).toBe(true);
    expect(run({ ...ex('m50x-current'), spl: 110 }).warnings.some((w) => w.includes('current limit 130 mA'))).toBe(true);
  });
  it('solved rail beyond IC ratings', () => expect(run({ solveFor: 'vsup', spl: 115 }).warnings.some((w) => w.includes('beyond headphone-amplifier ICs'))).toBe(true));
  it('dropout eats the rail', () => expect(run({ vsup: 3 }).warnings.some((w) => w.includes('uses up the whole'))).toBe(true));
  it('unusual sensitivity (mW/V mix-up)', () => expect(run({ sensAs: 'mw', sensMw: 140 }).warnings.some((w) => w.includes('outside the usual 80–130'))).toBe(true));
  it('exposure note above 85 dB only', () => {
    expect(run({ spl: 94 }).notes.some((n) => n.includes('NIOSH') && n.includes('1.0 h'))).toBe(true);
    expect(run({ spl: 80 }).notes.some((n) => n.includes('NIOSH'))).toBe(false);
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
      if (f.optional && rnd() < 0.3) {
        scope[f.key] = null;
        continue;
      }
      const lo = f.min ?? -1e3;
      const hi = f.max ?? 1e3;
      scope[f.key] = lo > 0 && hi / lo > 100 ? lo * (hi / lo) ** rnd() : lo + (hi - lo) * rnd();
    } else if (f.kind === 'select') {
      const o = f.options[Math.floor(rnd() * f.options.length)];
      scope[f.key] = typeof o === 'string' ? o : o.value;
    }
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('headphones: examples and fuzz', () => {
  it('first example equals the defaults; every example computes without unexpected warnings', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const x of def.examples!) {
      const r = run(x.state);
      expect(r.ok, x.id).toBe(true);
      expect(r.warnings, x.id).toEqual([]);
    }
  });
  it('400 random states over every field and option: never throws, finite, readable, stable', () => {
    const rnd = rng(42);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Scope = def.defaults();
      randomize(def.fields, st, rnd);
      st.solveFor = def.solve!.options[i % 3].key;
      let r!: CalcReport;
      expect(() => (r = runCompute(def, st))).not.toThrow();
      if (!r.ok) {
        // only absurd combinations fail: a solved value beyond its box (core guard), > 1 kV needed, or the current limit
        expect((r.status as any)?.text === 'OUT OF RANGE' || /^The average level/.test(r.error!), `${i} ${r.error}`).toBe(true);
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
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.x.every(Number.isFinite) && s.y.every(Number.isFinite), `${i} ${g.id}`).toBe(true);
      const again = runCompute(def, structuredClone(st));
      expect(again.ok).toBe(true);
      for (const x of r.results) {
        const y = again.results.find((z) => z.key === x.key);
        if (typeof x.value === 'number' && typeof y?.value === 'number') expect(Math.abs(y.value - x.value), `${i} ${x.key}`).toBeLessThanOrEqual(1e-9 * Math.max(Math.abs(x.value), 1e-12));
      }
    }
    // the level box spans −250…250 dB SPL so that solved levels always fit; random targets above ~140 dB need > 1 kV and fail on purpose
    expect(ok).toBeGreaterThan(200);
  });
  it('compute is fast (< 5 ms average)', () => {
    const t = performance.now();
    for (let i = 0; i < 200; i++) run({ spl: 70 + (i % 40) });
    expect((performance.now() - t) / 200).toBeLessThan(5);
  });
});
