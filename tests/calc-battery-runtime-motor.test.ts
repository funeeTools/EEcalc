import { describe, expect, it } from 'vitest';
import { def, type BrmState } from '@/calculators/battery-runtime-motor/def';
import { type MotorLoad, loadBatteryCurrent } from '@/calculators/battery-runtime-motor/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec, NumberField, SelectField } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<BrmState>) => def.compute({ ...def.defaults(), ...p });
const H = 3600;
const mot = (i: number, v: number, duty = 100, eff = 100): MotorLoad => ({ name: 'm', kind: 'motor', i, v, duty, eff });

function clean(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(String(v)).not.toMatch(/NaN|undefined|Infinity/);
  for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y), `${g.id}/${s.label}`).toBe(true);
}

describe('battery runtime (motor) — equations', () => {
  it('Peukert’s law, constant current (Peukert 1897; Linden & Reddy): 100 Ah at 20 h, k = 1.2, 10 A → t = 20·(100/200)^1.2 = 8.7055 h', () => {
    const r = run({ chem: 'custom', ns: 6, vNom: 2, vEnd: 1.75, vCut: 10.5, cap: 100 * H, hRated: 20 * H, k: 1.2, dod: 100, fTemp: 100, loads: [{ name: 'x', kind: 'other', i: 10, v: 0, duty: 100, eff: 100 }] });
    expect(res(r, 'tRun') / H).toBeCloseTo(8.705505632961241, 9);
  });
  it('power balance through the driver: I_bat = V_mot·I/(η·V_bat)', () => {
    expect(loadBatteryCurrent(mot(2, 6, 100, 80), 12)).toBeCloseTo((6 * 2) / (0.8 * 12), 12);
    expect(loadBatteryCurrent({ ...mot(0.3, 0), kind: 'other' }, 12)).toBe(0.3);
  });
  it('Python reference values (independent re-implementation)', () => {
    expect(res(run({}), 'tRun') / H).toBeCloseTo(3.0958417849898585, 9);
    const sla = def.examples!.find((e) => e.id === 'sla-peukert')!.state as BrmState;
    const r = run(structuredClone(sla));
    expect(res(r, 'tRun') / H).toBeLessThan(2.9953170751169775); // per-load Peukert: below the average-current 2.995 h
    expect(res(r, 'tAvg') / H).toBeCloseTo(2.9953170751169775, 9);
    expect(res(r, 'iBat')).toBeCloseTo(0.9557971014492753, 12);
  });
  it('sanity: runtime falls with current and duty, rises with capacity and efficiency', () => {
    const t = (p: Partial<BrmState>) => res(run(p), 'tRun');
    expect(t({ cap: 4400 * 3.6 })).toBeCloseTo(2 * t({}), 9); // k = 1: linear in C
    expect(t({ loads: [mot(1, 5, 50, 90)] })).toBeGreaterThan(t({ loads: [mot(1, 5, 80, 90)] }));
    expect(t({ loads: [mot(1, 5, 50, 95)] })).toBeGreaterThan(t({ loads: [mot(1, 5, 50, 80)] }));
    expect(t({ dod: 50 })).toBeCloseTo(t({}) / 2, 9);
  });
});

describe('battery runtime (motor) — solve, examples, warnings, errors', () => {
  for (const ex of def.examples!) {
    it(`example ${ex.id} computes and round-trips`, () => {
      const st = structuredClone(ex.state) as BrmState;
      const r = run(st);
      expect(r.ok, r.error).toBe(true);
      clean(r);
      if (st.solveFor === 'cap') expect(res(run({ ...st, solveFor: 'tRun', cap: res(r, 'cap') }), 'tRun') / st.tRun).toBeCloseTo(1, 6);
    });
  }
  it('first example equals the defaults', () => expect(def.examples![0].state).toEqual(def.defaults()));
  it('capacity round trip with Peukert on 40 random states', () => {
    for (let n = 0; n < 40; n++) {
      const s: Partial<BrmState> = { solveFor: 'cap', chem: 'custom', k: 1 + 0.3 * Math.random(), hRated: 20 * H, tRun: (0.5 + 10 * Math.random()) * H, loads: [mot(0.2 + 5 * Math.random(), 4 + 3 * Math.random(), 100 * Math.random(), 70 + 30 * Math.random())] };
      const r = run(s);
      expect(r.ok, r.error).toBe(true);
      expect(res(run({ ...s, solveFor: 'tRun', cap: res(r, 'cap') }), 'tRun') / s.tRun!).toBeCloseTo(1, 6);
    }
  });
  it('warnings: cutoff above / below the end voltage, motor voltage above the cutoff, high C-rate', () => {
    expect(run({ vCut: 7 }).warnings.some((w) => w.includes('stops before the rated capacity'))).toBe(true);
    expect(run({ vCut: 5 }).warnings.some((w) => w.includes('over-discharged'))).toBe(true);
    expect(run({ loads: [mot(0.6, 6.5, 50, 90)] }).warnings.some((w) => w.includes('runs out of duty'))).toBe(true);
    expect(run({ loads: [mot(20, 7, 10, 90)] }).warnings.some((w) => w.includes(' C: check'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'sla-peukert')!.state as BrmState).notes.some((x) => x.startsWith('Peukert'))).toBe(true);
  });
  const err = (p: Partial<BrmState>) => {
    const r = run(p);
    expect(r.ok).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('error messages', () => {
    expect(err({ loads: [mot(1, 10)] })).toBe('The motor voltage of load 1 (10 V) is more than the pack voltage (7.4 V).');
    expect(err({ loads: [mot(1, 5, 0)] })).toBe('The loads draw no current, so the runtime has no limit.');
    expect(err({ cap: 0.036, loads: [mot(1000, 7.4)] })).toBe('The pack would last under a second (36 µs).');
    expect(err({ solveFor: 'cap', tRun: 3.2e8, loads: [mot(1000, 7.4)] })).toBe('No capacity from 0.01 mAh to 1 GAh gives the target runtime (10.14 yr).');
    expect(err({ loads: [] })).toBe('Add at least one load.');
    expect(err({ loads: [mot(-1, 5)] })).toBe('The current of load 1 cannot be negative.');
  });
});
describe('battery runtime (motor) — review 2026-11-30 regressions', () => {
  it('Peukert on each load’s own current: 7 Ah lead-acid, k 1.2, 50 % DoD, 5.4 A at 10 % → 3.75 h (average-current 5.94 h)', () => {
    const r = run({ chem: 'lead', ns: 6, vNom: 2, vEnd: 1.75, vCut: 10.5, cap: 7 * H, hRated: 20 * H, k: 1.2, dod: 50, fTemp: 100, loads: [{ name: 'x', kind: 'other', i: 5.4, v: 0, duty: 10, eff: 100 }] });
    expect(res(r, 'tRun') / H).toBeCloseTo(3.7498089510783563, 9);
    expect(res(r, 'tAvg') / H).toBeCloseTo(5.94, 2);
  });
  it('the cutoff help says it does not change the runtime', () => {
    const f = def.fields.flatMap((x: any) => x.fields ?? []).find((x: any) => x.key === 'vCut') as any;
    expect(f.help).toMatch(/does not change the runtime/);
  });
});

function numberFields(fs: FieldSpec[]): (NumberField | SelectField)[] {
  const out: (NumberField | SelectField)[] = [];
  for (const f of fs) if (f.kind === 'section') out.push(...numberFields(f.fields)); else if (f.kind === 'number' || f.kind === 'select') out.push(f as any);
  return out;
}

describe('battery runtime (motor) — fuzz (runCompute)', () => {
  it('320 random states never throw and never show NaN', () => {
    const fs = numberFields(def.fields);
    const opts = def.solve!.options.map((o) => o.key);
    for (let n = 0; n < 320; n++) {
      const s: any = structuredClone(def.defaults());
      for (const f of fs) {
        if (Math.random() < 0.6) continue;
        if (f.kind === 'select') { const oo = f.options[Math.floor(Math.random() * f.options.length)]; const o = typeof oo === "string" ? oo : oo.value; s[f.key] = o; f.apply?.(o, s, s); }
        else { const lo = f.min ?? 0; const hi = f.max ?? 1e3; s[f.key] = lo > 0 && hi / lo > 100 ? lo * Math.pow(hi / lo, Math.random()) : lo + (hi - lo) * Math.random(); }
      }
      s.solveFor = opts[n % opts.length];
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (r.ok) clean(r);
      else { expect(typeof r.error).toBe('string'); expect(r.errorDetail?.length).toBeGreaterThan(0); }
    }
  });
});
