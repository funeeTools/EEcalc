import { describe, expect, it } from 'vitest';
import { def, type StState } from '@/calculators/motor-starting-torque/def';
import { HP, RPM, letterOf, letterRange } from '@/calculators/motor-starting-torque/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const C = (p: Partial<StState>) => def.compute({ ...D(), ...p });
const EX = (id: string) => ({ ...D(), ...def.examples!.find((e) => e.id === id)!.state }) as StState;

describe('starting torque: published examples', () => {
  it('Chapman, Electric Machinery Fundamentals 4th ed., code-letter example (numbering unverified): 15 hp, 208 V, code F → 233 A', () => {
    const r = C({ pN: 15 * HP, vl: 208, f: 60, nN: 1750 * RPM, lrBy: 'letter', letter: 'F', iN: 42 });
    expect(res(r, 'iLR')).toBeCloseTo(233.1, 0);
  });
  it('DOE Tip Sheet #6 / NEC 430.7(B): code letters A–H bands and V ≥ 22.4', () => {
    expect(letterRange('G')).toEqual([5.6, 6.3]);
    expect(letterRange('H')).toEqual([6.3, 7.1]);
    expect(letterRange('V')).toEqual([22.4, null]);
    expect(letterOf(6.0)).toBe('G');
    expect(letterOf(3.1)).toBe('A');
  });
  it('Chapman ch. 7 25 hp motor (equivalent circuit, Y 460 V): DOL starting torque 106.56 N·m (book 104 with X_TH ≈ X₁)', () => {
    const r = C({ ...EX('chapman-circuit'), method: 'dol' });
    expect(res(r, 'tStart')).toBeCloseTo(106.562104547, 6);
  });
});

describe('starting torque: Python reference (independent script)', () => {
  it('defaults: T_st 224.881 N·m, I_st 199.5 A, run-up 1.76925 s', () => {
    const r = C({});
    expect(res(r, 'tStart')).toBeCloseTo(224.88104587, 6);
    expect(res(r, 'iStart')).toBeCloseTo(199.5, 10);
    expect(res(r, 'ta')).toBeCloseTo(1.76924665, 5);
    expect(r.status?.text).toBe('STARTS');
  });
  it('reduced-voltage ratios: star–delta 1/3 torque and current, autotransformer k², soft starter u² and u', () => {
    const t0 = res(C({}), 'tStart');
    expect(res(C({ method: 'yd' }), 'tStart')).toBeCloseTo(t0 / 3, 9);
    expect(res(C({ method: 'yd' }), 'iStart')).toBeCloseTo(199.5 / 3, 9);
    expect(res(C({ method: 'auto', k: 0.65 }), 'iStart')).toBeCloseTo(199.5 * 0.4225, 9);
    expect(res(C({ method: 'soft', u: 0.5 }), 'tStart')).toBeCloseTo(t0 / 4, 9);
    expect(res(C({ method: 'soft', u: 0.5 }), 'iStart')).toBeCloseTo(199.5 / 2, 9);
  });
});

describe('starting torque: round trips and sanity', () => {
  for (const id of ['default', 'star-delta-fan', 'letter-conveyor', 'chapman-circuit'])
    it(`t_a → J → t_a (${id})`, () => {
      const a = def.compute(EX(id));
      const b = def.compute({ ...EX(id), solveFor: 'j', ta: res(a, 'ta'), j: 99 });
      expect(res(b, 'j')).toBeCloseTo(EX(id).j, 9);
    });
  it('run-up time grows with inertia and load; reduced voltage is slower', () => {
    expect(res(C({ j: 5 }), 'ta')).toBeCloseTo(2 * res(C({}), 'ta'), 9);
    expect(res(C({ tlN: 95 }), 'ta')).toBeGreaterThan(res(C({}), 'ta'));
    expect(res(C({ method: 'yd' }), 'ta')).toBeGreaterThan(res(C({}), 'ta'));
  });
});

describe('starting torque: errors (§5b)', () => {
  const cases: [Partial<StState>, string][] = [
    [{ j: NaN }, 'Total inertia is not a number.'],
    [{ p: 5 }, 'The number of poles (5) must be an even number of at least 2.'],
    [{ nN: 1500 * RPM }, 'The rated speed (1500 rpm) must be below the synchronous speed (1500 rpm).'],
    [{ model: 'circuit', r2: 0 }, 'Rotor resistance and magnetising X must be more than 0.'],
    [{ lrBy: 'letter', letter: 'I' }, 'Code letter (I) is not a NEMA code letter.'],
    [{ solveFor: 'j', method: 'soft', u: 0.4, load: 'const', tl0: 50, tlN: 60 }, 'With soft-starter starting the motor torque at standstill (36 N·m) does not exceed the breakaway torque (50 N·m), so it cannot start.'],
    [{ solveFor: 'j', tlN: 300 }, 'Even at full voltage the motor only reaches 1363 rpm against this load, so no inertia gives the target run-up time.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = C(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(0);
    });
});

describe('starting torque: warnings, examples, fuzz', () => {
  const has = (p: Partial<StState>, s: string) => C(p).warnings.some((w) => w.includes(s));
  it('warnings', () => {
    expect(has({ method: 'soft', u: 0.4, load: 'const', tl0: 50, tlN: 60 }, 'cannot start')).toBe(true);
    expect(has({ tlN: 300 }, 'Even at full voltage')).toBe(true);
    expect(has({ method: 'yd', tlN: 200 }, 'stalls at')).toBe(true);
    expect(has({ model: 'circuit', conn: 'wye', method: 'yd', vl: 460, f: 60, nN: 1760 * RPM, pN: 10500, tlN: 50 }, 'runs in star')).toBe(true);
    expect(has({ j: 20 }, 'is long')).toBe(true);
    expect(C({}).warnings).toEqual([]);
  });
  it('examples compute, first equals defaults; statuses', () => {
    expect(def.examples![0].state).toEqual(D());
    for (const ex of def.examples!) expect(def.compute({ ...D(), ...ex.state } as StState).ok, ex.id).toBe(true);
    expect(def.compute(EX('soft-no-start')).status?.text).toBe('NO START');
  });
  it('fuzz: 320 states through runCompute', () => {
    let seed = 19;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const L = ['A', 'B', 'G', 'H', 'J', 'M', 'U', 'V'];
    for (let k = 0; k < 320; k++) {
      const p = 2 * Math.ceil(rnd() * 6);
      const f = lu(1, 400);
      const st: any = { ...D(), solveFor: k % 2 ? 'ta' : 'j', model: rnd() < 0.5 ? 'plate' : 'circuit', pN: lu(1, 1e8), vl: lu(1, 1e5), f, p, nN: ((4 * Math.PI * f) / p) * (0.5 + 0.49 * rnd()), iN: lu(1e-3, 1e5), lrBy: rnd() < 0.5 ? 'ratio' : 'letter', iRatio: 1 + 19 * rnd(), letter: L[Math.floor(rnd() * 8)], tLR: lu(0.1, 10), tB: lu(1, 10), conn: rnd() < 0.5 ? 'wye' : 'delta', r1: rnd() * lu(1e-3, 1e3), x1: rnd() * lu(1e-3, 1e3), r2: lu(1e-6, 1e3), x2: rnd() * lu(1e-3, 1e3), xm: lu(1e-6, 1e4), method: (['dol', 'yd', 'auto', 'soft'] as const)[Math.floor(rnd() * 4)], k: 0.2 + 0.8 * rnd(), u: 0.1 + 0.9 * rnd(), load: (['quad', 'lin', 'const'] as const)[Math.floor(rnd() * 3)], tl0: rnd() * lu(1e-3, 1e5), tlN: rnd() * lu(1e-3, 1e5), j: lu(1e-6, 1e6), ta: lu(1e-6, 1e5) };
      const r = runCompute(def as any, st);
      if (!r.ok) expect(r.errorDetail?.length, JSON.stringify(st)).toBeGreaterThan(0);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(/NaN|undefined|Infinity/.test(x.display + (x.note ?? '')), `${x.key}: ${x.display}`).toBe(false);
      }
      for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});

describe('starting torque: review regressions (2026-11-30)', () => {
  it('code letter G uses 6.29 kVA/hp (NEC lists 5.6–6.29) and the note names G; V is the open band', () => {
    const r = def.compute(EX('letter-conveyor'));
    expect(res(r, 'kvaHp')).toBeCloseTo(6.29, 9);
    expect(r.notes.some((n) => n.includes('Code letter G: the top of its band (6.29 kVA/hp)'))).toBe(true);
    expect(C({ lrBy: 'letter', letter: 'V' }).notes.some((n) => n.includes('bottom of its open-ended band'))).toBe(true);
  });
  it('no changeover speed when the motor does not start', () => {
    const r = def.compute(EX('soft-no-start'));
    expect(res(r, 'nSw')).toBeUndefined();
    expect((r.details as any).nSw).toBeNull();
  });
  it('warns when the rated slip clamps the Kloss breakdown to standstill (n_N 1000 rpm, 4-pole 50 Hz)', () => {
    expect(C({ nN: 1000 * RPM }).warnings.some((w) => w.includes('Kloss'))).toBe(true);
  });
});
