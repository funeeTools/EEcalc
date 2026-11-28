import { describe, expect, it } from 'vitest';
import { def, type LcState } from '@/calculators/emi-filter-lc/def';
import { f0Of, insertionLoss, nForPeak, outputImpedance, qIdeal, r0Of, rdOptimum, zPeakOptimum } from '@/calculators/emi-filter-lc/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<LcState>) => def.compute({ ...def.defaults(), ...p });
const ideal = { rdc: 0, cp: 0, esr: 0, esl: 0, damp: null };

describe('EMI filter LC — Python reference (nodal analysis, emi_ref.py)', () => {
  it('default: L for 40 dB at 150 kHz with C = 1 µF in 50/50 Ω', () => {
    expect(res(run({}), 'l')).toBeCloseTo(0.0002195070109311091, 10);
  });
  it('converter 0.1 Ω → LISN 50 Ω, 10 µH + 10 µF, optimum R–C damping n = 4: IL at 500 kHz', () => {
    const r = run(def.examples!.find((e) => e.id === 'converter-lisn')!.state);
    expect(res(r, 'il')).toBeCloseTo(60.722385765542214, 8);
    expect(res(r, 'rdUsed')).toBeCloseTo(0.6123724356957945, 12);
  });
  it('π (4.7 µH, 2 × 189 nF) at 1 MHz and T (2 × 10 µH, 2.2 µF, 1 Ω → 10 Ω) at 300 kHz', () => {
    expect(res(run({ solveFor: 'il', topo: 'pi', l: 4.7e-6, c: 189e-9, f: 1e6 }), 'il')).toBeCloseTo(59.98415567344567, 8);
    expect(res(run({ solveFor: 'il', topo: 't', l: 10e-6, c: 2.2e-6, f: 300e3, rs: 1, rl: 10 }), 'il')).toBeCloseTo(43.49872853699493, 8);
  });
});

describe('EMI filter LC — hand checks and Erickson §10.4.1 (no published numeric worked example found)', () => {
  it('ideal LC in 50/50 Ω: IL = 20·log|(R(2 + ZY) + Z + YR²)/2R| by hand', () => {
    const l = 100e-6;
    const c = 1e-6;
    const f = 200e3;
    const w = 2 * Math.PI * f;
    // Z = jωL, Y = jωC: den = R(2 − ω²LC) + j(ωL + ωC·R²)
    const hand = 20 * Math.log10(Math.hypot(50 * (2 - w * w * l * c), w * l + w * c * 2500) / 100);
    expect(insertionLoss({ topo: 'lc', l, c, ...ideal }, f, 50, 50)).toBeCloseTo(hand, 10);
  });
  it('Q of the ideal section: low source, high load gives high Q; matches the 2nd-order formula', () => {
    expect(qIdeal('lc', 10e-6, 10e-6, 0.1, 50)!).toBeCloseTo(Math.sqrt(1e-10 * 50 * 50.1) / (1e-5 + 0.1 * 50 * 1e-5), 12);
    expect(qIdeal('pi', 1e-6, 1e-6, 1, 1)).toBeNull();
  });
  it('damping optimum for n = 4: R_d = 0.6124 R₀, peak 0.866 R₀ (numeric minimax check in damp_check.py: 0.612, 0.866)', () => {
    expect(rdOptimum(1, 4)).toBeCloseTo(0.61237, 5);
    expect(zPeakOptimum(1, 4)).toBeCloseTo(0.86603, 5);
    expect(zPeakOptimum(1, 1)).toBeCloseTo(Math.sqrt(6), 12);
    expect(nForPeak(1, zPeakOptimum(1, 2.5))).toBeCloseTo(2.5, 12);
  });
  it('the page’s own peak output impedance with optimum damping and ideal parts equals R₀√(2(2+n))/n', () => {
    const l = 10e-6;
    const c = 10e-6;
    const r0 = r0Of(l, c);
    const p = { topo: 'lc' as const, l, c, ...ideal, damp: { rd: rdOptimum(r0, 4), cd: 4 * c } };
    let pk = 0;
    for (let i = 0; i <= 4000; i++) pk = Math.max(pk, abs(outputImpedance(p, f0Of(l, c) * 10 ** (-1 + (2 * i) / 4000), 0)));
    expect(pk / zPeakOptimum(r0, 4)).toBeCloseTo(1, 4);
  });
});

describe('EMI filter LC — physics', () => {
  it('40 dB/decade for LC and 60 dB/decade for π far above f₀ (ideal parts)', () => {
    const a = insertionLoss({ topo: 'lc', l: 100e-6, c: 1e-6, ...ideal }, 1e6, 50, 50);
    const b = insertionLoss({ topo: 'lc', l: 100e-6, c: 1e-6, ...ideal }, 1e7, 50, 50);
    expect(b - a).toBeCloseTo(40, 0);
    const pa = insertionLoss({ topo: 'pi', l: 100e-6, c: 1e-6, ...ideal }, 1e6, 50, 50);
    const pb = insertionLoss({ topo: 'pi', l: 100e-6, c: 1e-6, ...ideal }, 1e7, 50, 50);
    expect(pb - pa).toBeCloseTo(60, 0);
  });
  it('IL → 0 dB at low frequency with ideal parts; reversing the network and swapping R_s, R_l gives the same IL', () => {
    expect(insertionLoss({ topo: 'pi', l: 1e-6, c: 1e-9, ...ideal }, 1, 50, 50)).toBeCloseTo(0, 6);
    const p = { l: 22e-6, c: 4.7e-6, rdc: 0.01, cp: 2e-12, esr: 0.02, esl: 1e-9, damp: null };
    expect(insertionLoss({ topo: 'lc', ...p }, 300e3, 0.1, 50)).toBeCloseTo(insertionLoss({ topo: 'cl', ...p }, 300e3, 50, 0.1), 9);
  });
  it('more L gives more loss above f₀; damping lowers the resonance peak', () => {
    expect(res(run({ solveFor: 'il', l: 300e-6 }), 'il')).toBeGreaterThan(res(run({ solveFor: 'il', l: 200e-6 }), 'il'));
    const und = run(def.examples!.find((e) => e.id === 'undamped-ring')!.state);
    const damp = run(def.examples!.find((e) => e.id === 'converter-lisn')!.state);
    expect(res(und, 'peak')).toBeGreaterThan(15);
    expect(res(damp, 'peak')).toBeLessThan(3);
  });
});

describe('EMI filter LC — solve round trips', () => {
  it('L and C recover the target IL to 1e-6 dB and the analysis value round-trips', () => {
    for (const topo of ['lc', 'cl', 'pi', 't'] as const) {
      for (const [il, f] of [[40, 150e3], [25, 1e6], [60, 2e6]]) {
        const base = { topo, il, f, rs: 50, rl: 50 };
        const rl = run({ ...base, solveFor: 'l', c: 10e-9 });
        expect(rl.ok, `${topo} ${il}`).toBe(true);
        expect(res(run({ ...base, solveFor: 'il', c: 10e-9, l: res(rl, 'l') }), 'il')).toBeCloseTo(il, 6);
        const rc = run({ ...base, solveFor: 'c', c: 1e-6, l: 4.7e-6 });
        expect(rc.ok, `${topo} ${il} c`).toBe(true);
        expect(res(run({ ...base, solveFor: 'il', l: 4.7e-6, c: res(rc, 'c') }), 'il')).toBeCloseTo(il, 6);
      }
    }
  });
});

describe('EMI filter LC — warnings', () => {
  it('resonance, f near corner, inductor SRF, capacitor SRF, topology the wrong way round, R_d far from optimum', () => {
    expect(run(def.examples!.find((e) => e.id === 'undamped-ring')!.state).warnings.some((w) => w.includes('The filter resonates'))).toBe(true);
    expect(run({ solveFor: 'il', l: 1e-6, c: 1e-9, f: 150e3 }).warnings.some((w) => w.includes('corner frequency'))).toBe(true);
    const esl = run(def.examples!.find((e) => e.id === 'esl-limit')!.state);
    expect(esl.warnings.some((w) => w.includes('inductor’s self-resonance'))).toBe(true);
    expect(esl.warnings.some((w) => w.includes('capacitor’s series resonance'))).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'wrong-way')!.state).warnings.some((w) => w.includes('arrangement of the same parts'))).toBe(true);
    expect(run({ damp: 'rc', rd: 1000 }).notes.some((n) => n.includes('far from the optimum'))).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('EMI filter LC — errors (§5b)', () => {
  const err = (p: Partial<LcState> | Record<string, unknown>) => {
    const r = run(p as Partial<LcState>);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ topo: 'x' as never })).toBe('Unknown topology "x".');
    expect(err({ solveFor: 'il', l: 0 })).toBe('Inductance must be more than 0.');
    expect(err({ c: 0 })).toBe('Capacitance must be more than 0.');
    expect(err({ f: 0 })).toBe('Frequency must be more than 0.');
    expect(err({ f: NaN })).toBe('Frequency is not a number.');
    expect(err({ il: NaN })).toBe('Insertion loss is not a number.');
    expect(err({ rs: 0 })).toBe('Source resistance must be more than 0.');
    expect(err({ rl: -1 })).toBe('Load resistance must be more than 0.');
    expect(err({ rdc: -1 })).toBe('Inductor DCR cannot be negative.');
    expect(err({ cp: -1e-12 })).toBe('Winding capacitance cannot be negative.');
    expect(err({ esr: -1 })).toBe('Capacitor ESR cannot be negative.');
    expect(err({ esl: -1e-9 })).toBe('Capacitor ESL cannot be negative.');
    expect(err({ idc: -1 })).toBe('DC current cannot be negative.');
    expect(err({ damp: 'rc', n: 0 })).toBe('Damping C ratio must be more than 0.');
    expect(err({ damp: 'rc', rd: 0 })).toBe('Damping resistor must be more than 0.');
    expect(err({ il: 200 })).toBe('The target insertion loss (200.00 dB at 150 kHz) is more than this filter can give by changing the inductance (at most 131.99 dB).');
    expect(err({ il: 1, c: 10e-6 })).toBe('The target insertion loss (1.00 dB) is lower than what the capacitance (10 µF) gives on its own (47.49 dB).');
    expect(err({ solveFor: 'c', il: 300, f: 1e8 })).toBe('The target insertion loss (300.00 dB at 100 MHz) is more than this filter can give by changing the capacitance (at most 77.77 dB).');
  });
});

type Num = { key: string; min: number; max: number; optional?: boolean };
function collect(fields: FieldSpec[], nums: Num[], sels: { key: string; options: (string | number)[] }[]) {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') collect(f.fields, nums, sels);
    else if (f.kind === 'number') nums.push({ key: f.key, min: f.min ?? 0, max: f.max ?? 1, optional: f.optional });
    else if (f.kind === 'select') sels.push({ key: f.key, options: f.options.map((o) => (typeof o === 'object' ? o.value : o)) });
  }
}
const BAD = /NaN|undefined|Infinity/;

describe('EMI filter LC — fuzz (360 random states through runCompute)', () => {
  it('never throws; finite results; clean strings; finite graphs; errors explained; solved values round-trip', () => {
    const nums: Num[] = [];
    const sels: { key: string; options: (string | number)[] }[] = [];
    collect(def.fields, nums, sels);
    let x = 4242;
    const rnd = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let ok = 0;
    for (let i = 0; i < 360; i++) {
      const s: Record<string, unknown> = { ...def.defaults() };
      for (const f of nums) s[f.key] = f.optional && rnd() < 0.4 ? null : f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd();
      for (const f of sels) s[f.key] = f.options[Math.floor(rnd() * f.options.length)];
      s.solveFor = def.solve!.options[i % 3].key;
      if (s.solveFor !== 'il') s.il = 5 + 75 * rnd();
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (!r.ok) {
        expect(r.error).toBeTruthy();
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toMatch(BAD);
        continue;
      }
      ok++;
      for (const it of r.results) {
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
        expect(it.display, it.key).not.toMatch(BAD);
      }
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(BAD);
      for (const g of r.graphs) for (const sr of g.series ?? []) for (const y of sr.y) expect(Number.isFinite(y), g.id).toBe(true);
      const again = def.compute({ ...(s as unknown as LcState), solveFor: 'il' });
      if (s.solveFor !== 'il') expect(res(again, 'il')).toBeCloseTo(s.il as number, 5);
    }
    expect(ok).toBeGreaterThan(120);
  });
});

describe('EMI filter LC — review fixes (2026-11-28)', () => {
  it('CL and T end in an inductor: no output-impedance "peak" (it rises with f), no Erickson peak or suggestion', () => {
    for (const topo of ['cl', 't'] as const) {
      // converter → LISN, 10 µH + 10 µF, damped: the old page showed "30 Ω at 477 kHz", the sweep edge
      const r = run({ ...def.examples!.find((e) => e.id === 'converter-lisn')!.state, topo });
      expect(r.ok).toBe(true);
      const z = r.results.find((x) => x.key === 'zoPk')!;
      expect(z.value).toBeNull();
      expect(z.display).toMatch(/n\/a/);
      expect(r.results.some((x) => x.key === 'zoPkOpt' || x.key === 'zoPkUnd')).toBe(false);
      expect(run({ topo, damp: 'none' }).results.some((x) => x.key === 'rdSuggest')).toBe(false);
    }
    for (const topo of ['lc', 'pi'] as const) expect(typeof res(run({ ...def.examples!.find((e) => e.id === 'converter-lisn')!.state, topo }), 'zoPk')).toBe('number');
  });
});

describe('EMI filter LC — examples', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('defaults are consistent: the stored L is the solved L (to 4 digits)', () => {
    expect(res(run({}), 'l') / def.defaults().l).toBeCloseTo(1, 3);
  });
});
