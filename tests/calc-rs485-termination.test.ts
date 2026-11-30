import { describe, expect, it } from 'vitest';
import { CABLES, def, type Rs485State } from '@/calculators/rs485-termination/def';
import { ctAc, rateMaxAc, rbTi, stubMax } from '@/calculators/rs485-termination/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<Rs485State>) => def.compute({ ...def.defaults(), ...p });

describe('RS-485 termination — published examples', () => {
  it('TI SLLA272D eq. 2: 4.75 V, 250 mV, Z₀ = 120 Ω → R_B = 528 Ω', () => {
    expect(rbTi(4.75, 0.25, 120)).toBeCloseTo(527.78, 2);
    const r = run(def.examples!.find((e) => e.id === 'ti-slla272')!.state);
    expect(res(r, 'rbTi')).toBeCloseTo(527.78, 2);
    // the exact divider with the same 32 UL: R_eq = 60 Ω ∥ 750 Ω = 55.56 Ω → 500 Ω
    expect(res(r, 'rb')).toBeCloseTo(500, 6);
  });
  it('TI SLLA272D eq. 3: 1/8-UL transceivers with fail-safe bias → 96 nodes; table 6-1 stub 7 ft at 100 ns, 78 %', () => {
    expect(res(run({ ul: 0.125 }), 'nmax')).toBe(96);
    expect(res(run({ ul: 1 }), 'nmax')).toBe(12);
    // TI uses c = 9.8e8 ft/s and rounds down: 7.64 ft → "7"
    expect(stubMax(100e-9, 0.78) / 0.3048).toBeGreaterThan(7);
    expect(stubMax(100e-9, 0.78) / 0.3048).toBeLessThan(8);
    expect(stubMax(500e-9, 0.78) / 0.3048).toBeGreaterThan(38); // SN65HVD3082E: 38 ft
  });
  it('TI AN-903 (SNLA034B): 100 ft, 1.7 ns/ft, 100 Ω → C_T = 3400 pF, ≈ 300 kHz', () => {
    expect(ctAc(170e-9, 100)).toBeCloseTo(3.4e-9, 15);
    expect(rateMaxAc(100, 3.4e-9)).toBeCloseTo(294_118, -1);
    const r = run(def.examples!.find((e) => e.id === 'ac-term')!.state);
    expect(res(r, 'ct')).toBeCloseTo(3.4e-9, 13);
    expect(res(r, 'ratemax')).toBeCloseTo(0.1 / (100 * 3.3e-9), 0); // rounded down to 3.3 nF (E12)
  });
  it('matches the Python reference (scratch C3/py/rs485_ref.py)', () => {
    const a = run({});
    expect(res(a, 'rb')).toBeCloseTo(534.6534653465347, 9);
    expect(res(a, 'rdrv')).toBeCloseTo(56.2793121417405, 9);
    expect(res(a, 'dmin')).toBeCloseTo(0.10555844155844155, 12);
    expect(res(a, 'lmax')).toBeCloseTo(86.80555555555556, 9);
    expect(res(a, 'td')).toBeCloseTo(1.2829388276852e-6, 15);
  });
});

describe('RS-485 termination — solve round trips and physics', () => {
  it('rb ↔ vab round-trip to 1e-9', () => {
    for (const p of [{}, { term: 'ac' as const }, { nodes: 5, ul: 1, vbus: 3.135, vab: 0.3 }]) {
      const a = run({ ...p, solveFor: 'rb' });
      const b = run({ ...p, solveFor: 'vab', rb: res(a, 'rb') });
      expect(res(b, 'vab') / res(a, 'vab')).toBeCloseTo(1, 9);
    }
  });
  it('AC termination needs much larger-valued bias; more nodes lower V_AB; V_AB < V_bus', () => {
    expect(res(run({ term: 'ac' }), 'rb')).toBeGreaterThan(20 * res(run({}), 'rb'));
    expect(res(run({ solveFor: 'vab', nodes: 64 }), 'vab')).toBeLessThan(res(run({ solveFor: 'vab', nodes: 8 }), 'vab'));
    expect(res(run({ solveFor: 'vab', rb: 1 }), 'vab')).toBeLessThan(4.75);
  });
  it('warnings: weak bias, overloaded bus, mismatch, AC rate, >1200 m, >10 Mbit/s', () => {
    const has = (r: CalcReport, t: string) => r.warnings.some((w) => w.includes(t));
    expect(has(run(def.examples!.find((e) => e.id === 'weak-bias')!.state), 'inside the ±200 mV band')).toBe(true);
    expect(has(run({ nodes: 32, ul: 1 }), 'exceed the 32 UL')).toBe(true);
    expect(has(run({ nodes: 32, ul: 1 }), 'less than the 54 Ω')).toBe(true);
    expect(has(run({ rt: 60 }), 'reflects')).toBe(true);
    expect(has(run({ term: 'ac', rate: 1e6 }), 'AC termination')).toBe(true);
    expect(has(run({ len: 2000 }), '1200 m')).toBe(true);
    expect(has(run({ rate: 20e6 }), '10 Mbit/s')).toBe(true);
    expect(has(run({ solveFor: 'rb', vab: 0.21 }), 'almost no margin')).toBe(true);
    expect(has(run({ nodes: 32, len: 1 }), '0.4·Z₀')).toBe(true);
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

describe('RS-485 termination — fuzz (400 states through runCompute)', () => {
  it('never throws; finite results; clean text; errors carry an explanation', () => {
    const nums: Num[] = [];
    const sels: { key: string; options: (string | number)[] }[] = [];
    collect(def.fields as FieldSpec[], nums, sels);
    let x = 4242;
    const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Record<string, unknown> = { ...def.defaults() };
      for (const f of nums) {
        const v = f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd();
        st[f.key] = f.int ? Math.round(v) : v;
      }
      for (const f of sels) st[f.key] = f.options[Math.floor(rnd() * f.options.length)];
      st.solveFor = i % 2 ? 'vab' : 'rb';
      let r!: CalcReport;
      expect(() => (r = runCompute(def, normalizeState(def, st)))).not.toThrow();
      if (!r.ok) {
        expect(r.error).not.toMatch(BAD);
        expect(r.errorDetail?.length).toBeGreaterThan(0);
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
    expect(ok).toBeGreaterThan(250);
  });
});

describe('RS-485 termination — review regressions (0.1.1)', () => {
  it('AC termination: the driver load is the edge load (R_T at both ends), not the open DC load', () => {
    const r = run(def.examples!.find((e) => e.id === 'ac-term')!.state);
    const edge = 1 / (2 / 100 + 8 / 24e3 + 1 / (2 * 4700));
    expect(res(r, 'rdrv')).toBeCloseTo(edge, 9);
    expect(res(r, 'rdrv')).toBeLessThan(60);
    expect((r.details as { rDrvDc: number }).rDrvDc).toBeGreaterThan(2000);
    expect(r.results.find((x) => x.key === 'idrv')!.label).toBe('Driver current on edges');
    expect(r.notes.some((n) => n.includes('terminates it less well'))).toBe(true);
  });
  it('only cable presets checked against a data source remain', () => {
    expect(Object.keys(CABLES)).toEqual(['Custom', 'Belden 3109A (120 Ω, 22 AWG UTP)']);
  });
});

describe('RS-485 termination — examples and errors', () => {
  it('first example equals the defaults; every example computes; fast', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    const t0 = performance.now();
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
    expect((performance.now() - t0) / def.examples!.length).toBeLessThan(50);
    expect(run({}).warnings).toEqual([]);
  });
  it('every failure path has a short message and an explanation', () => {
    const err = (p: Record<string, unknown>, msg: string) => {
      const x = run(p as Partial<Rs485State>);
      expect(x.ok, msg).toBe(false);
      expect(x.error).toBe(msg);
      expect(x.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'rb', vab: 5 }, 'The idle bus voltage (5 V) must be lower than the bias supply (4.75 V).');
    err({ solveFor: 'rb', vab: 0 }, 'Idle bus voltage must be more than 0.');
    err({ solveFor: 'vab', rb: 0 }, 'Bias resistors must be more than 0 Ω.');
    err({ rt: 0 }, 'Termination resistor must be more than 0.');
    err({ z0: NaN }, 'Characteristic impedance is not a number.');
    err({ nodes: 0 }, 'Transceivers must be a whole number of at least 1.');
    err({ ul: 0.3 }, 'Load per transceiver must be 1, 1/2, 1/4 or 1/8 unit load.');
  });
});
