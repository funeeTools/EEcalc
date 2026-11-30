import { describe, expect, it } from 'vitest';
import { def, type StState } from '@/calculators/steinmetz-connection/def';
import { balanceC, ruleC, steinmetzAt } from '@/calculators/steinmetz-connection/model';
import { KRAUSE_3HP, RPM, zIn } from '@/calculators/induction-motor-slip/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const ex = (id: string) => ({ ...D(), ...def.examples!.find((e) => e.id === id)!.state }) as StState;

describe('Steinmetz: rule of thumb (Springer, Fachkunde Elektrotechnik 18th ed. p. 295: 70 µF per kW at 230 V)', () => {
  it('1.1 kW at 230 V 50 Hz → 77 µF, start up to 154 µF, about 880 W usable', () => {
    const r = def.compute(D());
    expect(res(r, 'c')).toBeCloseTo(77e-6, 12);
    expect(res(r, 'cStartRule')).toBeCloseTo(154e-6, 12);
    expect(res(r, 'pOutRule')).toBeCloseTo(880, 9);
    expect(res(r, 'cBal')).toBeCloseTo(4.5 / (2 * Math.PI * 50 * 230), 12);
  });
  it('scales as P/(f·V²): 60 Hz and 115 V', () => {
    expect(ruleC(1000, 115, 60)).toBeCloseTo(70e-6 * 4 * (50 / 60), 12);
  });
});

describe('Steinmetz: balance condition (derived; checked against an independent phase-domain Python solve)', () => {
  it('at the slip where the motor PF is 0.5, C = I_L/(ωV) balances the voltages exactly', () => {
    const s = 0.01821234764813614; // Python: PF(Krause 3 hp) = 0.5
    const z = zIn(KRAUSE_3HP, s);
    expect(Math.cos(Math.atan2(z[1], z[0]))).toBeCloseTo(0.5, 9);
    const iL = 220 / Math.sqrt(3) / Math.hypot(z[0], z[1]);
    const c = balanceC(iL, 220, 60);
    expect(c).toBeCloseTo(6.578562116404343e-5, 12);
    const op = steinmetzAt(KRAUSE_3HP, 220, 60, 4, c, s, 'delta', 0);
    expect(op.vuf).toBeLessThan(1e-9);
    expect(op.v23).toBeCloseTo(220, 6);
    expect(op.v31).toBeCloseTo(220, 6);
  });
  it('Python reference: Krause motor with 107 µF at 1710 rpm (Δ), best C at 1750 rpm, star with 40 µF', () => {
    const a = def.compute(ex('krause-bal-c'));
    expect(res(a, 'vuf')).toBeCloseTo(0.05369480812855712, 10);
    expect(res(a, 'iw2')).toBeCloseTo(6.902460433202817, 9);
    expect(res(a, 'tInd')).toBeCloseTo(14.081246688841443, 9);
    expect(res(a, 'iSup')).toBeCloseTo(12.848346805193483, 9);
    const b = def.compute(ex('krause-best-c'));
    expect(res(b, 'c') / 7.467055608293773e-5).toBeCloseTo(1, 4);
    expect(res(b, 'vuf')).toBeCloseTo(0.01611758396782408, 7);
    const c = def.compute(ex('star'));
    expect(res(c, 'iw3')).toBeCloseTo(3.0858836308727855, 9);
    expect(res(c, 'vC')).toBeCloseTo(204.63901402490438, 8);
  });
  it('derated output of the Krause motor with the best C is 60–80 % of its balanced rating', () => {
    const r = def.compute(ex('krause-best-c'));
    const ratio = res(r, 'pDer') / res(r, 'pRated');
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(0.8);
  });
});

describe('Steinmetz: round trips', () => {
  it('rule: C from P → P from C', () => {
    const a = def.compute({ ...D(), pN: 1500 });
    const b = def.compute({ ...D(), solveFor: 'pN', c: res(a, 'c') });
    expect(res(b, 'pN')).toBeCloseTo(1500, 6);
  });
  it('circuit: best C fed back gives the same unbalance, and is a minimum', () => {
    const a = def.compute(ex('krause-best-c'));
    const c = res(a, 'c');
    const b = def.compute({ ...ex('krause-best-c'), solveFor: 'an', c });
    expect(res(b, 'vuf')).toBeCloseTo(res(a, 'vuf'), 12);
    expect(res(def.compute({ ...ex('krause-best-c'), solveFor: 'an', c: c * 1.05 }), 'vuf')).toBeGreaterThan(res(b, 'vuf'));
    expect(res(def.compute({ ...ex('krause-best-c'), solveFor: 'an', c: c * 0.95 }), 'vuf')).toBeGreaterThan(res(b, 'vuf'));
  });
});

describe('Steinmetz: errors (§5b)', () => {
  const circ = { ...ex('krause-best-c'), solveFor: 'an' as const };
  const cases: [Partial<StState>, string][] = [
    [{ ...D(), vS: NaN }, 'Supply voltage is not a number.'],
    [{ ...D(), solveFor: 'pN', c: 0 }, 'Run capacitor must be more than 0 when solving for the motor power.'],
    [{ ...D(), solveFor: 'pN', c: 1 }, 'The run capacitor (1 F) would suit a motor of 14.3 MW, far beyond any motor run this way.'],
    [{ ...circ, p: 3 }, 'The number of poles (3) must be an even number of at least 2.'],
    [{ ...circ, nN: 1900 * RPM }, 'The rated speed (1900 rpm) must be below the synchronous speed (1800 rpm).'],
    [{ ...circ, n: 1800 * RPM }, 'The running speed (1800 rpm) must be below the synchronous speed (1800 rpm).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = def.compute({ ...D(), ...p } as StState);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('Steinmetz: warnings and examples', () => {
  it('voltage mismatch, overloaded winding, weak start', () => {
    expect(def.compute({ ...D(), vM: 400 }).warnings.some((w) => w.includes('under-fluxed'))).toBe(true);
    expect(def.compute(ex('krause-bal-c')).warnings.some((w) => w.includes('overheats'))).toBe(true);
    expect(def.compute(ex('star')).warnings.some((w) => w.includes('starting torque'))).toBe(true);
    expect(def.compute({ ...ex('krause-best-c'), solveFor: 'an', c: 300e-6, n: 1790 * RPM }).warnings.some((w) => w.includes('capacitor sees'))).toBe(true);
  });
  it('examples compute, first equals defaults; mode switch keeps a valid solve target', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const e of def.examples!) expect(def.compute(ex(e.id)).ok, e.id).toBe(true);
    const st: any = { ...D(), solveFor: 'pN', mode: 'circuit' };
    def.sync!(st);
    expect(st.solveFor).toBe('an');
  });
});

describe('Steinmetz: fuzz through runCompute', () => {
  it('320 random states never throw and never show NaN', () => {
    let seed = 5;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    for (let i = 0; i < 320; i++) {
      const f = lu(1, 1000);
      const p = 2 * Math.ceil(rnd() * 4);
      const ns = (120 * f) / p;
      const st: any = { ...D(), solveFor: (['c', 'pN', 'an'] as const)[i % 3], mode: rnd() < 0.4 ? 'rule' : 'circuit', vS: lu(1, 1e5), f, conn: rnd() < 0.5 ? 'wye' : 'delta', vM: lu(1, 1e5), pN: rnd() * lu(1, 1e7), iN: rnd() * 100, c: rnd() * lu(1e-9, 1), cStart: rnd() * lu(1e-9, 1), p, nN: ns * (1 - lu(1e-3, 0.3)) * RPM, n: ns * rnd() * RPM, r1: rnd() * lu(1e-3, 1e3), x1: rnd() * lu(1e-3, 1e3), r2: lu(1e-3, 1e3), x2: rnd() * lu(1e-3, 1e3), xm: lu(1e-2, 1e4), pRot: rnd() * 100 };
      const r = runCompute(def as any, st);
      if (!r.ok) expect(r.errorDetail?.length).toBeGreaterThan(0);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(/NaN|undefined|Infinity/.test(x.display + (x.note ?? '')), `${x.key}: ${x.display}`).toBe(false);
      }
      for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});

describe('Steinmetz: review regressions (2026-11-30)', () => {
  it('C_run = 0 gives the single-phase running answer with a warning, not an error', () => {
    const r = def.compute({ ...ex('krause-best-c'), solveFor: 'an', c: 0 });
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.includes('No run capacitor'))).toBe(true);
    expect(res(r, 'tStartC')).toBeGreaterThan(0); // the start capacitor still gives a starting torque
  });
  it('implausible rated slip in circuit mode warns (2 poles at 50 Hz, 1425 rpm)', () => {
    const r = def.compute({ ...D(), mode: 'circuit', solveFor: 'c', p: 2 });
    expect(r.warnings.some((w) => w.includes('rated slip'))).toBe(true);
  });
  it('reactances are scaled from the circuit-data frequency; a 60 Hz state is unchanged', () => {
    const a = def.compute({ ...ex('krause-bal-c') });
    const b = def.compute({ ...ex('krause-bal-c'), f: 50, fX: 50, nN: 1425 * RPM, n: 1425 * RPM, x1: 0.754 * 50 / 60, x2: 0.754 * 50 / 60, xm: 26.13 * 50 / 60 });
    const c = def.compute({ ...ex('krause-bal-c'), f: 50, fX: 60, nN: 1425 * RPM, n: 1425 * RPM });
    expect(res(c, 'vuf')).toBeCloseTo(res(b, 'vuf'), 12);
    expect(res(a, 'vuf')).toBeCloseTo(0.05369480812855712, 10);
    expect(c.notes.some((n) => n.includes('scaled'))).toBe(true);
  });
  it('rule mode labels the balance formula as valid only at PF 0.5', () => {
    const r = def.compute(D());
    expect(r.results.find((x) => x.key === 'cBal')!.note).toMatch(/PF 0\.5/);
    expect(r.notes.some((n) => n.includes('only at the load where its power factor is 0.5'))).toBe(true);
  });
});
