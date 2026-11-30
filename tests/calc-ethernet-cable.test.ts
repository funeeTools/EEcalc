import { describe, expect, it } from 'vitest';
import { def, type EthState } from '@/calculators/ethernet-cable/def';
import { POE, awgOhmPerM, lenForPower, ilLimit, insertionLoss, poe, rLoop } from '@/calculators/ethernet-cable/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<EthState>) => def.compute({ ...def.defaults(), ...p });

describe('Ethernet cable — standards values', () => {
  it('IEEE P802.3an D2.2 Table 55-12/55-13: link-segment insertion loss 35.9 dB at 250 MHz (100 m)', () => {
    expect(ilLimit('10gbase-t', 250e6)).toBeCloseTo(35.9, 1);
  });
  it('Class D (Cat 5e) channel: 24.0 dB at 100 MHz with 4 connections over 100 m', () => {
    expect(ilLimit('1000base-t', 100e6)).toBeCloseTo(24.0, 1);
  });
  it('802.3af/at/bt PD powers from the PSE power on the 802.3 channel (TI TPS2373 table)', () => {
    const pd = (t: keyof typeof POE, rpm: number) => poe(POE[t].ppse, POE[t].vpse, rLoop(rpm, 100, POE[t].pairs)).ppd;
    expect(pd('t1', 0.2)).toBeCloseTo(12.95, 9);
    expect(pd('t2', 0.125)).toBeCloseTo(25.5, 9);
    expect(pd('t3', 0.125)).toBeCloseTo(51, 9);
    // 90 − (90/52)²·6.25 = 71.2777 W, which 802.3bt quotes as 71.3 W
    expect(pd('t4', 0.125)).toBeCloseTo(71.27773668639053, 9);
    expect(rLoop(0.125, 100, 4)).toBeCloseTo(6.25, 12);
  });
  it('AWG resistance: 24 AWG ≈ 84.2 mΩ/m at 20 °C', () => {
    expect(awgOhmPerM(24)).toBeCloseTo(0.0842, 3);
  });
  it('matches the Python reference (scratch C3/py/eth_ref.py)', () => {
    const a = run({});
    expect(res(a, 'ppd')).toBeCloseTo(73.14996301775147, 9);
    expect(res(a, 'il')).toBeCloseTo(19.619675, 9);
    expect(res(a, 'loss')).toBeCloseTo(16.850036982248522, 9);
    expect(res(a, 'delay')).toBeCloseTo(4.414818907034365e-7, 15);
    expect(res(a, 'vpd')).toBeCloseTo(42.26442307692308, 9);
    expect(insertionLoss('cat6a', 500e6, 100, 4)).toBeCloseTo(53.404352788902685, 9);
  });
});

describe('Ethernet cable — solve and physics', () => {
  it('len ↔ ppd round trip (PoE-limited) and IL-limited length meets the budget exactly', () => {
    const a = run({ solveFor: 'len', ppd: 75, ilb: 60 });
    expect(a.ok).toBe(true);
    const b = run({ solveFor: 'ppd', len: res(a, 'len') });
    expect(res(b, 'ppd')).toBeCloseTo(75, 9);
    const c = run({ solveFor: 'len', ppd: 1, ilb: 20 });
    expect(res(run({ solveFor: 'ppd', len: res(c, 'len') }), 'il')).toBeCloseTo(20, 9);
  });
  it('four pairs reach twice as far; loss grows with length and frequency', () => {
    expect(lenForPower(90, 52, 60, 0.125, 4) / lenForPower(90, 52, 60, 0.125, 2)).toBeCloseTo(2, 9);
    expect(insertionLoss('cat5e', 100e6, 100, 4)).toBeGreaterThan(insertionLoss('cat5e', 10e6, 100, 4));
    expect(insertionLoss('cat6u', 100e6, 50, 4)).toBeLessThan(insertionLoss('cat6u', 100e6, 100, 4));
  });
  it('warnings: 10G on Cat 5e, 55 m Cat 6, IL budget, delay, skew, class power, 2-pair Type 4, extrapolation', () => {
    const has = (r: CalcReport, t: string) => r.warnings.some((w) => w.includes(t));
    expect(has(run({ app: '10gbase-t', cat: 'cat5e' }), 'does not support')).toBe(true);
    expect(has(run(def.examples!.find((e) => e.id === '10g-cat6')!.state), 'alien crosstalk')).toBe(true);
    expect(has(run({ len: 130 }), 'exceeds the')).toBe(true);
    expect(has(run({ len: 130, nvp: 0.6 }), '570 ns')).toBe(true);
    expect(has(run({ skew: 60e-9 }), '50 ns')).toBe(true);
    expect(has(run({ len: 130 }), 'guarantees')).toBe(true);
    expect(has(run({ pairs: 2 }), 'needs all four pairs')).toBe(true);
    expect(has(run({ cat: 'cat5e', f: 250e6 }), 'extrapolated')).toBe(true);
  });
});

type Num = { key: string; min: number; max: number; int: boolean };
function collect(fields: FieldSpec[], nums: Num[], sels: { key: string; options: (string | number)[] }[]) {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') collect(f.fields, nums, sels);
    else if (f.kind === 'number') nums.push({ key: f.key, min: f.min ?? 0, max: f.max ?? 1, int: !!f.integer });
    else if (f.kind === 'select') sels.push({ key: f.key, options: f.options.map((o) => (typeof o === 'object' ? o.value : o)) });
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('Ethernet cable — fuzz (400 states through runCompute)', () => {
  it('never throws; finite results; clean text', () => {
    const nums: Num[] = [];
    const sels: { key: string; options: (string | number)[] }[] = [];
    collect(def.fields as FieldSpec[], nums, sels);
    let x = 31337;
    const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Record<string, unknown> = { ...def.defaults() };
      for (const f of nums) {
        const v = f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd() ** 3;
        st[f.key] = f.int ? Math.round(v) : v;
      }
      for (const f of sels) st[f.key] = f.options[Math.floor(rnd() * f.options.length)];
      st.solveFor = i % 2 ? 'ppd' : 'len';
      let r!: CalcReport;
      expect(() => (r = runCompute(def, normalizeState(def, st)))).not.toThrow();
      if (!r.ok) {
        expect(r.error).not.toMatch(BAD);
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        // only physically impossible requests are refused: PD power above the PSE power, a budget eaten by the
        // connectors, a cable that dissipates all the power, or a solved length beyond the 10 km field range
        expect(r.error).toMatch(/must be less than the PSE output|used up by the|takes all of the PSE|cable length would have to be/i);
        continue;
      }
      ok++;
      for (const it of r.results) {
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
        expect(it.display, it.key).not.toMatch(BAD);
      }
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(BAD);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y)).toBe(true);
      for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(v).not.toMatch(BAD);
    }
    expect(ok).toBeGreaterThan(150);
  });
});

describe('Ethernet cable — review regressions (0.1.1)', () => {
  const has = (r: CalcReport, t: string) => r.warnings.some((w) => w.includes(t));
  it('no false class-power warning at exactly the guaranteed PD power (af-100m 12.95 W, Type 4 71.28 W)', () => {
    expect(run(def.examples!.find((e) => e.id === 'af-100m')!.state).warnings).toEqual([]);
    const t4 = run({ len: 100 });
    expect(res(t4, 'ppd')).toBeCloseTo(71.2777, 3);
    expect(has(t4, 'guarantees')).toBe(false);
    expect(has(run({ len: 105 }), 'guarantees')).toBe(true);
  });
  it('length solve is capped by the 802.3 length and the 570 ns delay, and names the binding limit', () => {
    const bt = run(def.examples!.find((e) => e.id === 'bt-max-len')!.state);
    expect(res(bt, 'len')).toBe(100);
    expect(bt.results.find((x) => x.key === 'len')!.note).toContain('the 802.3 length for 1000BASE-T');
    expect(bt.status?.text).toBe('LINK OK');
    const slow = run({ solveFor: 'len', ppd: 1, ilb: 200, app: '10gbase-t', cat: 'cat6a', f: 500e6, nvp: 0.5 });
    expect(res(slow, 'len')).toBeCloseTo(570e-9 * 0.5 * 299_792_458, 9);
    expect(slow.results.find((x) => x.key === 'len')!.note).toContain('570 ns');
  });
  it('error advice follows the settings', () => {
    const top = run({ solveFor: 'len', ppd: 95 });
    expect(top.errorDetail!.join(' ')).toContain('No PoE type delivers more than 90 W');
    const t2 = run({ solveFor: 'len', ptype: 't2', ppse: 30, vpse: 50, pairs: 2, ppd: 40 });
    expect(t2.errorDetail!.join(' ')).toContain('Type 3 (802.3bt): 60 W');
    expect(run({ len: 1000, pairs: 2 }).errorDetail!.join(' ')).toContain('power all four pairs');
    expect(run({ len: 2000, pairs: 4 }).errorDetail!.join(' ')).not.toContain('four pairs');
  });
  it('the delay limit says it is clause 55’s, assumed for other PHYs', () => {
    expect(run({}).results.find((x) => x.key === 'delay')!.note).toContain('assumed for 1000BASE-T');
    expect(run({ app: '10gbase-t', cat: 'cat6a' }).results.find((x) => x.key === 'delay')!.note).not.toContain('assumed');
  });
});

describe('Ethernet cable — examples and errors', () => {
  it('first example equals the defaults; every example computes; defaults clean', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
    expect(run({}).warnings).toEqual([]);
    expect(run({}).status?.text).toBe('LINK OK');
  });
  it('every failure path has a short message and an explanation', () => {
    const err = (p: Record<string, unknown>, msg: string) => {
      const x = run(p as Partial<EthState>);
      expect(x.ok, msg).toBe(false);
      expect(x.error).toBe(msg);
      expect(x.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'len', ppd: 95 }, 'The power at the PD (95 W) must be less than the PSE output power (90 W).');
    err({ solveFor: 'len', ilb: 0.5 }, 'The loss budget (0.50 dB) is used up by the 4 connections alone (0.80 dB).');
    err({ solveFor: 'len', ppd: -1 }, 'Power at the PD cannot be negative.');
    err({ solveFor: 'ppd', len: 1000, pairs: 2 }, 'The cable (125 Ω loop) takes all of the PSE output power: nothing reaches the PD.');
    err({ solveFor: 'ppd', len: -1 }, 'Cable length cannot be negative.');
    err({ vpse: 0 }, 'PSE voltage must be more than 0.');
    err({ nconn: 1.5 }, 'Connections must be a whole number, 0 or more.');
    err({ skew: -1e-9 }, 'Skew per 100 m cannot be negative.');
    err({ cat: 'cat7' }, 'Pick the PHY, cable category and PSE type from the lists.');
    err({ rpm: NaN }, 'Conductor resistance is not a number.');
  });
});
