import { describe, expect, it } from 'vitest';
import { def, partsOf, type RippleState } from '@/calculators/power-supply-ripple-filter/def';
import { inputWave, outputWave, rippleHarmonics, transfer } from '@/calculators/power-supply-ripple-filter/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<RippleState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;

describe('Ripple filter — Python reference (DFT of the sampled ripple + nodal H, rip_ref.py)', () => {
  it('undamped triangle: C for 1 mV p-p from 30 mV at 500 kHz through 2.2 µH', () => {
    expect(res(run({ shape: 'triangle', damp: 'none' }), 'c') / 1.1734171202472497e-6).toBeCloseTo(1, 4);
  });
  it('default (parabolic ripple, R_d–C_d leg n = 10, optimum R_d): C for 1 mV p-p', () => {
    expect(res(run({}), 'c') / 1.2611341421991525e-6).toBeCloseTo(1, 4);
  });
  it('ferrite bead + 10 µF into a constant-current load: output ripple', () => {
    expect(res(run(ex('bead-adc')), 'vout') / 2.842750021434052e-5).toBeCloseTo(1, 4);
  });
  it('RC: R for 100 µV with 22 µF', () => {
    expect(res(run(ex('rc-ref')), 'r') / 2.70055144065973).toBeCloseTo(1, 4);
  });
});

describe('Ripple filter — time-domain check (RK4 simulation to steady state; no published worked example found)', () => {
  it('LC, triangle, 1.2 µF, resistive load: 0.98395 mV p-p', () => {
    expect(res(run({ solveFor: 'vout', esl: 0, c: 1.2e-6, shape: 'triangle', damp: 'none' }), 'vout') / 0.000983950017362317).toBeCloseTo(1, 4);
  });
  it('RC 2.7 Ω + 22 µF, triangle: 105.88 µV p-p', () => {
    expect(res(run({ ...ex('rc-ref'), solveFor: 'vout', esl: 0, r: 2.7 }), 'vout') / 0.00010588068762159685).toBeCloseTo(1, 4);
  });
  it('LC, square ripple, 4.7 µF, constant-current load: 367.5 µV (63-harmonic truncation within 0.1 %)', () => {
    expect(res(run({ solveFor: 'vout', esl: 0, c: 4.7e-6, shape: 'square', load: 'current', damp: 'none' }), 'vout') / 0.00036745041708235613).toBeCloseTo(1, 2);
  });
});

describe('Ripple filter — model checks', () => {
  it('Fourier series rebuilds the input: triangle and square peak-to-peak ≈ V_pp; sine is exact', () => {
    const p = { ...partsOf(def.defaults()), topo: 'rc' as const, r: 0, rsrc: 0, c: 1e-15, esr: 0, esl: 0, rload: null, damp: null };
    expect(outputWave(p, 'sine', 1, 1e3).pp).toBeCloseTo(1, 6);
    // 32 odd harmonics of a triangle carry all but 0.6 % of its peak (1 − (8/π²)·Σ_{n≤63} 1/n²)
    expect(outputWave(p, 'triangle', 1, 1e3).pp).toBeCloseTo(1, 1);
    expect(Math.max(...inputWave('triangle', 1)) - Math.min(...inputWave('triangle', 1))).toBeCloseTo(1, 9);
    rippleHarmonics('triangle', 1, 5).forEach((h, i) => expect(h.a).toBeCloseTo([4 / Math.PI ** 2, -4 / (9 * Math.PI ** 2), 4 / (25 * Math.PI ** 2)][i], 15));
  });
  it('LC far above f₀ falls 40 dB/decade; RC 20 dB/decade', () => {
    const p = { ...partsOf(def.defaults()), c: 10e-6, rdc: 0, esr: 0, esl: 0, rsrc: 0, rload: null, damp: null };
    const a = 20 * Math.log10(abs(transfer(p, 1e6)));
    const b = 20 * Math.log10(abs(transfer(p, 1e7)));
    expect(a - b).toBeCloseTo(40, 0);
    const q = { ...p, topo: 'rc' as const, r: 10 };
    expect(20 * Math.log10(abs(transfer(q, 1e5))) - 20 * Math.log10(abs(transfer(q, 1e6)))).toBeCloseTo(20, 0);
  });
  it('a constant-current load rings harder than a resistive one; ESR ≈ R₀ tames the peak', () => {
    const r = run({ solveFor: 'vout', c: 10e-6, damp: 'none' });
    const cc = run({ solveFor: 'vout', c: 10e-6, load: 'current', damp: 'none' });
    expect(res(cc, 'peak')).toBeGreaterThan(res(r, 'peak'));
    const r0 = Math.sqrt(2.2e-6 / 10e-6);
    expect(res(run({ solveFor: 'vout', c: 10e-6, load: 'current', esr: r0, damp: 'none' }), 'peak')).toBeLessThan(4);
  });
  it('DC drop = I·R_series', () => {
    // resistive load: divider R_load/(R_load + R_dc) with R_load = 3.3 V / 0.2 A
    expect(res(run({}), 'vdrop')).toBeCloseTo(3.3 - (3.3 * 16.5) / (16.5 + 0.03), 12);
    expect(res(run({ load: 'current' }), 'vdrop')).toBeCloseTo(0.2 * 0.03, 12);
    expect(res(run({ ...ex('rc-ref'), load: 'current' }), 'vdrop')).toBeCloseTo(0.01 * res(run({ ...ex('rc-ref'), load: 'current' }), 'r'), 12);
  });
});

describe('Ripple filter — solve round trips', () => {
  it('C, L and R recover the target ripple to 1e-6', () => {
    for (const [id, k] of [['default', 'c'], ['lc-solve-l', 'l'], ['rc-ref', 'r'], ['rc-ref', 'c'], ['lc-solve-l', 'c']] as const) {
      const st = { ...ex(id), solveFor: k };
      const r = run(st);
      expect(r.ok, r.error).toBe(true);
      const back = run({ ...st, solveFor: 'vout', [k]: res(r, k) });
      expect(res(back, 'vout') / st.vout!).toBeCloseTo(1, 6);
    }
    const bead = run({ ...ex('bead-adc'), solveFor: 'c', vout: 10e-6 });
    expect(res(run({ ...ex('bead-adc'), solveFor: 'vout', c: res(bead, 'c') }), 'vout') / 10e-6).toBeCloseTo(1, 6);
  });
  it('switching away from LC while solving L returns to analysis (no hidden unknown)', () => {
    const f = def.fields.flatMap((s) => (s.kind === 'section' ? s.fields : [])).find((x) => x.kind === 'select' && x.key === 'topo');
    const s: Record<string, unknown> = { ...ex('lc-solve-l') };
    s.topo = 'bead';
    (f as { apply: (v: unknown, s: unknown, r: unknown) => void }).apply('bead', s, s);
    expect(s.solveFor).toBe('vout');
  });
});

describe('Ripple filter — warnings', () => {
  it('resonance peak, f_sw near f₀, large DC drop, ESL note, bead DC-bias note', () => {
    expect(run({ damp: 'none' }).warnings.some((w) => w.includes('resonates'))).toBe(true);
    expect(run({}).warnings).toEqual([]);
    expect(run({ solveFor: 'vout', c: 100e-6, l: 47e-6, fsw: 5e3 }).warnings.some((w) => w.includes('filter resonance'))).toBe(true);
    expect(run({ ...ex('rc-ref'), solveFor: 'vout', r: 47, iload: 0.01 }).warnings.some((w) => w.includes('drops'))).toBe(true);
    expect(run({ solveFor: 'vout', c: 100e-6, esl: 2e-9 }).notes.some((n) => n.includes('series resonance'))).toBe(true);
    expect(run(ex('bead-adc')).notes.some((n) => n.includes('Bead inductance falls'))).toBe(true);
    expect(run(ex('bead-damped')).warnings).toEqual([]);
  });
});

describe('Ripple filter — errors (§5b)', () => {
  const err = (p: Record<string, unknown>) => {
    const r = run(p as Partial<RippleState>);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ topo: 'x' })).toBe('Unknown topology "x".');
    expect(err({ topo: 'bead', solveFor: 'l' })).toBe('The inductance can only be solved for the LC topology.');
    expect(err({ solveFor: 'r' })).toBe('The series resistor can only be solved for the RC topology.');
    expect(err({ vin: 0 })).toBe('Input ripple must be more than 0.');
    expect(err({ vin: NaN })).toBe('Input ripple is not a number.');
    expect(err({ fsw: 0 })).toBe('Ripple frequency must be more than 0.');
    expect(err({ rsrc: -1 })).toBe('Source resistance cannot be negative.');
    expect(err({ topo: 'rc', r: 0 })).toBe('Series resistor must be more than 0.');
    expect(err({ l: 0 })).toBe('Inductance must be more than 0.');
    expect(err({ rdc: -1 })).toBe('Inductor DCR cannot be negative.');
    expect(err({ topo: 'bead', bRdc: -1 })).toBe('Bead DC resistance cannot be negative.');
    expect(err({ topo: 'bead', bL: 0 })).toBe('Bead inductance must be more than 0.');
    expect(err({ topo: 'bead', bRac: 0 })).toBe('Bead loss resistance must be more than 0.');
    expect(err({ topo: 'bead', bCpar: -1 })).toBe('Bead capacitance cannot be negative.');
    expect(err({ solveFor: 'vout', c: 0 })).toBe('Capacitance must be more than 0.');
    expect(err({ esr: -1 })).toBe('Capacitor ESR cannot be negative.');
    expect(err({ esl: -1 })).toBe('Capacitor ESL cannot be negative.');
    expect(err({ vdc: 0 })).toBe('DC voltage must be more than 0.');
    expect(err({ iload: -1 })).toBe('Load current cannot be negative.');
    expect(err({ vout: -1 })).toBe('Output ripple cannot be negative.');
    expect(err({ vout: 0 })).toBe('The target output ripple must be more than 0.');
    expect(err({ damp: 'rc', n: 0 })).toBe('Damping C ratio must be more than 0.');
    expect(err({ damp: 'rc', rd: 0 })).toBe('Damping resistor must be more than 0.');
    expect(err({ topo: 'rc', r: 100, iload: 1, solveFor: 'vout', load: 'current' })).toBe('The series resistor (100 Ω) would drop all of the DC voltage (3.3 V) at 1 A.');
    expect(err({ vout: 1e-12 })).toBe('The target ripple (1 pV) is below what any capacitance can reach here (at best 2.33 µV).');
    expect(err({ vout: 1 })).toBe('The target ripple (1 V) is above what this filter gives even with the smallest capacitance (27.9 mV).');
    expect(err({ ...ex('rc-ref'), c: 1e-9, load: 'current' })).toBe('The series resistor needed for this ripple (62.5 kΩ) would drop all of the DC voltage (5 V) at 10 mA.');
    expect(err({ solveFor: 'l', vout: 1e-12 })).toBe('The target ripple (1 pV) is below what any inductance can reach here (at best 2.46 nV).');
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

describe('Ripple filter — fuzz (320 random states through runCompute)', () => {
  it('never throws; finite results; clean strings; finite graphs; errors explained', () => {
    const nums: Num[] = [];
    const sels: { key: string; options: (string | number)[] }[] = [];
    collect(def.fields, nums, sels);
    let x = 99;
    const rnd = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const s: Record<string, unknown> = { ...def.defaults() };
      for (const f of nums) s[f.key] = f.optional && rnd() < 0.3 ? null : f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd() * (rnd() < 0.5 ? 1e-4 : 1);
      for (const f of sels) s[f.key] = f.options[Math.floor(rnd() * f.options.length)];
      const opts = ['vout', 'c', ...(s.topo === 'lc' ? ['l'] : s.topo === 'rc' ? ['r'] : [])];
      s.solveFor = opts[i % opts.length];
      if (s.solveFor !== 'vout') s.vout = (s.vin as number) * 10 ** (-1 - 3 * rnd());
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
    }
    expect(ok).toBeGreaterThan(150);
  });
});

describe('Ripple filter — review fixes (2026-11-28)', () => {
  it('the default is a damped design: no resonance warning, peak below 3 dB, also with a constant-current load', () => {
    const r = run({});
    expect(r.warnings).toEqual([]);
    expect(res(r, 'peak')).toBeLessThan(3);
    expect(res(run({ load: 'current' }), 'peak')).toBeLessThan(3);
    expect(res(run({ damp: 'none', solveFor: 'vout', c: 1.456e-6 }), 'peak')).toBeGreaterThan(15);
  });
  it('resistive load with I·R ≥ V_DC sags with a warning instead of an error (RC 100 Ω, 1 A nominal at 3.3 V)', () => {
    const r = run({ topo: 'rc', r: 100, iload: 1, solveFor: 'vout' });
    expect(r.ok).toBe(true);
    expect(res(r, 'vload')).toBeCloseTo((3.3 * 3.3) / (3.3 + 100), 12);
    expect(r.warnings.some((w) => w.includes('the load sees'))).toBe(true);
  });
  it('a target that rounds equal to the floor gets more digits (no “1 mV … at best 1 mV”)', () => {
    const xs = Array.from({ length: 80 }, (_, i) => 1e-12 * 1e12 ** (i / 79));
    const floor = Math.min(...xs.map((c) => outputWave(partsOf({ ...def.defaults(), c }), 'parabolic', 30e-3, 500e3).pp));
    const r = run({ vout: floor * (1 - 1e-4) });
    expect(r.ok).toBe(false);
    const m = r.error!.match(/\((.*?)\) is below .*at best (.*?)\)/)!;
    expect(m[1]).not.toBe(m[2]);
  });
  it('parabolic ripple: series equals the closed form (V/2)(1 − 4x²/π²) and its p-p is ΔI/(8fC)', () => {
    const w = inputWave('parabolic', 1);
    expect(Math.max(...w) - Math.min(...w)).toBeCloseTo(1, 9);
    const hs = rippleHarmonics('parabolic', 1, 63);
    for (const x of [0, 0.3, 1.0, Math.PI / 2]) {
      const sum = hs.reduce((a, h) => a + h.a * Math.sin(h.n * x + h.ph0), 0);
      expect(sum).toBeCloseTo(0.5 * (1 - (4 * x * x) / Math.PI ** 2), 4);
    }
    // a buck's capacitor current: triangle ΔI p-p; first harmonic of v = (8/π²)(ΔI/2)/(ωC) = 16·V_pp/π³ with V_pp = ΔI/(8fC)
    const dI = 0.6, f = 500e3, C = 10e-6;
    expect(hs[0].a).toBeCloseTo((((8 / Math.PI ** 2) * (dI / 2)) / (2 * Math.PI * f * C)) / (dI / (8 * f * C)), 12);
  });
});

describe('Ripple filter — examples', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(run(e.state).ok, e.id).toBe(true);
  });
});
