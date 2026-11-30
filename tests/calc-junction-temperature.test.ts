import { describe, expect, it } from 'vitest';
import { def, type JtState, PACKAGES } from '@/calculators/junction-temperature/def';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<JtState>) => def.compute({ ...def.defaults(), ...p });

describe('junction temperature — equations', () => {
  it('defaults: LM317 SOT-223, θJA 59.6 °C/W (SLVS044Z §6.5), 1 W at 50 °C → 109.6 °C (Python)', () => {
    const r = run({});
    expect(r.ok).toBe(true);
    expect(res(r, 'tj')).toBeCloseTo(109.6, 10);
    expect(res(r, 'margin')).toBeCloseTo(15.4, 10);
    expect(res(r, 'pMax')).toBeCloseTo(75 / 59.6, 10);
  });
  it('TI SLVA118A example 3: 2.8 W, T_A 50 °C, T_J 150 °C, θJC 3, θCS 1 → θSA 31.71 °C/W', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', board: false, p: 2.8, ta: 50, tj: 150, tjMax: 150, thetaJC: 3, thetaCS: 1, pkg: 'Custom' });
    expect(r.ok).toBe(true);
    expect(res(r, 'thetaSA')).toBeCloseTo(31.714, 3);
  });
  it('SPRA953D eq. 6 (board in parallel): TO-263 4 W, 60 °C, target 110 °C → θSA 17.02745 °C/W (Python)', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', pkg: 'Custom', board: true, thetaJA: 38.0, thetaJC: 1.1, thetaCS: 0.5, p: 4, ta: 60, tj: 110 });
    expect(res(r, 'thetaSA')).toBeCloseTo(17.027450980392153, 9);
    // the heat split follows the conductances: board share = S/(θJA + S)
    const S = 1.1 + 0.5 + 17.027450980392153;
    expect(res(r, 'shareBoard')).toBeCloseTo((S / (38 + S)) * 100, 8);
  });
  it('SPRA953D eq. 8: ΨJT 23.3 °C/W (TLV755P EVM), 0.4 W, T_T 85 °C → 94.32 °C (Python)', () => {
    const r = def.compute(def.examples!.find((e) => e.id === 'psi-jt')!.state as JtState);
    expect(res(r, 'tj')).toBeCloseTo(94.32, 10);
    expect(res(r, 'ttMax')).toBeCloseTo(125 - 0.4 * 23.3, 10);
  });
  it('ΨJB: T_J = T_B + P·ΨJB', () => {
    const r = run({ method: 'psiJB', p: 2, tb: 70, psiJB: 8.3 });
    expect(res(r, 'tj')).toBeCloseTo(86.6, 10);
  });
  it('max power on the JEDEC board at 85 °C: (125 − 85)/231.1 = 0.17309 W (Python)', () => {
    const r = def.compute(def.examples!.find((e) => e.id === 'max-power-jedec')!.state as JtState);
    expect(res(r, 'p')).toBeCloseTo(0.17308524448290782, 12);
  });
  it('the board path in parallel always lowers T_J, and the heatsink share falls as θSA rises', () => {
    const base: Partial<JtState> = { method: 'sink', p: 5, ta: 40, thetaJA: 30, thetaJC: 1, thetaCS: 0.5 };
    let last = 101;
    for (const th of [0.5, 2, 5, 20, 100]) {
      const off = run({ ...base, thetaSA: th, board: false });
      const on = run({ ...base, thetaSA: th, board: true });
      expect(res(on, 'tj')).toBeLessThan(res(off, 'tj'));
      expect(res(on, 'shareSink')).toBeLessThan(last);
      last = res(on, 'shareSink');
    }
  });
  it('limit: P = 0 gives T_J = T_A; the derating line reaches 0 W at T_A = T_J,max', () => {
    expect(res(run({ p: 0 }), 'tj')).toBe(50);
    const r = run({});
    const g = r.graphs.find((x) => x.id === 'derating')!;
    const s = g.series![0];
    const k = s.x.findIndex((x) => x >= 125);
    expect(s.y[k]).toBeCloseTo(0, 9);
    expect(s.y[0]).toBeCloseTo((125 - s.x[0]) / 59.6, 9);
  });
  it('presets fill the data-sheet values and editing one switches back to Custom', () => {
    const s = def.defaults();
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'pkg');
    s.pkg = 'LM358 · SOIC-8 (D)';
    f.apply(s.pkg, s, s);
    expect(s).toMatchObject({ thetaJA: 124.7, thetaJC: 66.9, psiJT: 19.2, psiJB: 67.2, tjMax: 150 });
    def.sync!(s);
    expect(s.pkg).toBe('LM358 · SOIC-8 (D)');
    s.thetaJA = 100;
    def.sync!(s);
    expect(s.pkg).toBe('Custom');
    expect(Object.keys(PACKAGES).length).toBe(7);
  });
});

describe('junction temperature — solve round trips', () => {
  const cases: [string, Partial<JtState>][] = [
    ['ja', { method: 'ja', p: 1.3, ta: 45 }],
    ['sink', { method: 'sink', p: 6, ta: 40, thetaSA: 4, board: false }],
    ['sink+board', { method: 'sink', p: 6, ta: 40, thetaSA: 4, board: true, thetaJA: 25 }],
    ['psiJT', { method: 'psiJT', p: 0.8, tt: 72 }],
    ['psiJB', { method: 'psiJB', p: 0.8, tb: 72 }],
  ];
  for (const [name, st] of cases) {
    it(`${name}: analysis → each solve → same inputs`, () => {
      const a = run({ ...st, solveFor: 'tj' });
      const tj = res(a, 'tj');
      const opts = { ja: ['p', 'ta'], sink: ['p', 'ta', 'thetaSA'], psiJT: ['tt'], psiJB: ['tb'] }[st.method!] as (keyof JtState)[];
      for (const k of opts) {
        const r = run({ ...st, solveFor: k as any, tj, [k]: 999 });
        expect(r.ok, k).toBe(true);
        expect(res(r, k)).toBeCloseTo((st as any)[k] ?? (def.defaults() as any)[k], 6);
        const back = run({ ...st, solveFor: 'tj', [k]: res(r, k) });
        expect(Math.abs(res(back, 'tj') - tj)).toBeLessThan(1e-6);
      }
    });
  }
});

describe('junction temperature — errors (§5b)', () => {
  it('maximum power with the target at or below ambient', () => {
    const r = run({ solveFor: 'p', tj: 40, ta: 50 });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('The junction temperature target (40.0 °C) must be above the ambient temperature (50.0 °C).');
    expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
  });
  it('heatsink target at or below ambient', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', tj: 30, ta: 50 });
    expect(r.error).toBe('The junction temperature target (30.0 °C) must be above the ambient temperature (50.0 °C).');
  });
  it('ambient below absolute zero', () => {
    const r = run({ solveFor: 'ta', p: 10, tj: 125 });
    expect(r.error).toBe('No ambient temperature can hold the junction at 125.0 °C: the power heats it 596.0 °C above that temperature.');
  });
  it('measured top temperature below absolute zero', () => {
    const r = run({ method: 'psiJT', solveFor: 'tt', p: 100, psiJT: 5, tj: 125 });
    expect(r.error).toBe('No measured top temperature can hold the junction at 125.0 °C: the power heats it 500.0 °C above that temperature.');
  });
  it('even a perfect heatsink is not enough', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', p: 60, ta: 40, tj: 125, thetaJC: 1, thetaCS: 1.6, board: false });
    expect(r.error).toBe('Even a perfect heatsink cannot hold the junction at 125.0 °C: the case and interface alone bring it to 196.0 °C.');
  });
  it('sizing a heatsink for no power', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', p: 0 });
    expect(r.error).toBe('Power dissipated must be more than 0 to size a heatsink.');
  });
  it('a negative thermal resistance and a non-number are refused', () => {
    expect(run({ method: 'sink', thetaCS: -1 }).error).toBe('Case–sink interface cannot be negative.');
    expect(run({ p: NaN }).error).toBe('Power dissipated is not a number.');
    expect(run({ method: 'ja', thetaJA: 0 }).error).toBe('Junction–ambient must be more than 0.');
    expect(run({ method: 'sink', thetaSA: 0 }).error).toBe('Heatsink–ambient must be more than 0.');
  });
  it('no heatsink needed is an answer, not an error', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', board: true, thetaJA: 20, p: 1, ta: 40, tj: 100 });
    expect(r.ok).toBe(true);
    expect(r.status?.text).toBe('NO HEATSINK NEEDED');
    expect(res(r, 'tj')).toBeCloseTo(60, 10);
  });
});

describe('junction temperature — warnings', () => {
  it('too hot, marginal, high target, tiny θSA, board-dominated', () => {
    expect(def.compute(def.examples!.find((e) => e.id === 'opamp-too-hot')!.state as JtState).status?.text).toBe('TOO HOT');
    expect(run({ p: 1.1 }).warnings.some((w) => w.startsWith('Only'))).toBe(true);
    expect(run({ solveFor: 'p', tj: 130 }).warnings.some((w) => w.includes('above the 125 °C rating'))).toBe(true);
    expect(run({ method: 'sink', solveFor: 'thetaSA', p: 100, ta: 40, tj: 125, thetaJC: 0.5, thetaCS: 0.1 }).warnings.some((w) => w.includes('beyond natural-convection'))).toBe(true);
    expect(run({ method: 'sink', board: true, thetaJA: 5, thetaSA: 20 }).warnings.some((w) => w.startsWith('More heat leaves through the board'))).toBe(true);
  });
});

describe('junction temperature — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(def.compute(structuredClone(e.state) as JtState).ok, e.id).toBe(true);
  });
  it('300+ random states through runCompute never throw and never show NaN', () => {
    let rnd = 12345;
    const u = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(a: T[]) => a[Math.floor(u() * a.length)];
    const solves = { ja: ['tj', 'p', 'ta'], sink: ['tj', 'p', 'ta', 'thetaSA'], psiJT: ['tj', 'tt'], psiJB: ['tj', 'tb'] } as const;
    for (let n = 0; n < 400; n++) {
      const method = pick(['ja', 'sink', 'psiJT', 'psiJB'] as const);
      const ext = u() < 0.15;
      const st: JtState = {
        ...def.defaults(),
        method,
        solveFor: pick([...solves[method]]) as any,
        p: ext ? pick([0, 1e5, 1e-6]) : 10 ** (u() * 4 - 2),
        ta: ext ? pick([-273.15, 500]) : u() * 150 - 50,
        tt: u() * 200 - 20,
        tb: u() * 200 - 20,
        tj: ext ? pick([-273.15, 1e4]) : u() * 250 - 20,
        tjMax: pick([125, 150, 175, -273.15, 1000]),
        thetaJA: ext ? pick([1e-3, 1e4]) : 10 ** (u() * 3),
        thetaJC: ext ? pick([0, 1e4]) : 10 ** (u() * 3 - 1),
        psiJT: u() * 50,
        psiJB: u() * 100,
        thetaCS: ext ? pick([0, 1e4]) : u() * 3,
        thetaSA: ext ? pick([1e-3, 1e5]) : 10 ** (u() * 3 - 1),
        board: u() < 0.5,
        pkg: pick(Object.keys(PACKAGES)),
      };
      const r = runCompute(def, st as any);
      if (!r.ok) {
        expect(r.error, JSON.stringify(st)).toBeTruthy();
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toMatch(/could not be calculated/);
        continue;
      }
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity|null/);
      }
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), g.id).toBe(true);
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('junction temperature — review 2026-11-30 regressions', () => {
  const KCS = 'LM317 · TO-220 (KCS, legacy chip)';
  it('#1 a data-sheet θJA as the board path beside a heatsink warns (LM317 TO-220, 5 W, 50 °C: 86.5 vs 103.0 °C), and presets switch the board path off', () => {
    const st = { method: 'sink' as const, pkg: KCS, thetaJA: 23.5, thetaJC: 0.1, psiJT: 3.0, psiJB: 7.8, tjMax: 125, p: 5, ta: 50, thetaCS: 0.5, thetaSA: 10 };
    const on = run({ ...st, board: true });
    expect(res(on, 'tj')).toBeCloseTo(86.5, 1);
    expect(res(run({ ...st, board: false }), 'tj')).toBeCloseTo(103.0, 9);
    expect(on.warnings.some((w) => w.includes('counted twice') && w.includes('badly so'))).toBe(true);
    expect(run({ ...st, board: true, pkg: 'Custom' }).warnings.some((w) => w.includes('counted twice'))).toBe(false);
    const s = { ...def.defaults(), method: 'sink' as const, board: true };
    const f = (def.fields as any[]).flatMap((x) => x.fields ?? []).find((x: any) => x.key === 'pkg');
    f.apply(KCS, s, s);
    expect(s.board).toBe(false);
  });
  it('#2 the board alone almost meets the target: an answer with a note, not an out-of-range error', () => {
    const st: JtState = { ...def.defaults(), method: 'sink', solveFor: 'thetaSA', pkg: 'Custom', board: true, thetaJA: 59.6, p: 1, ta: 50, tj: 109.59 };
    const r = runCompute(def, st as any);
    expect(r.ok).toBe(true);
    expect(r.status?.text).toBe('NO HEATSINK NEEDED');
    expect(r.warnings.some((w) => w.startsWith('Almost no heatsink is needed'))).toBe(true);
  });
  it('#3 an ambient above the junction rating says so instead of "below 0 W"', () => {
    const r = run({ ta: 130 });
    expect(r.warnings[0]).toBe('The ambient temperature (130.0 °C) is at or above the 125 °C junction rating: the device cannot run here at any power. Lower the ambient (cooler enclosure, airflow) or choose a part rated hotter.');
  });
  it('#4 LM317 presets name the die, and saved 0.1.0 labels still load', () => {
    expect(Object.keys(PACKAGES)).toContain('LM317 · SOT-223 (DCY, new chip)');
    expect(def.load!({ pkg: 'LM317 · TO-220 (KCS)' }).pkg).toBe(KCS);
  });
  it('#5 the θJA note quotes SPRA953D accurately', () => {
    expect(run({}).notes.some((n) => n.includes('“almost 70%–95%”') && n.includes('60–95 %'))).toBe(true);
  });
});
