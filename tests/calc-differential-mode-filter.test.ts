import { describe, expect, it } from 'vitest';
import { def, type DmState, filterOf, operating } from '@/calculators/differential-mode-filter/def';
import { an2162Cfa, an2162Vin, boostWave, buckWave, harmonic, limitAt, limitBands, lisnPerAmp, zLisn } from '@/calculators/differential-mode-filter/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<DmState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;

describe('DM filter — TI AN-2162 (SNVA489C) worked examples', () => {
  it('eq. 4: C_fa = 4.9 µF for example 1 (C_in 2 × 10 µF, L_f 1 µH, 800 kHz) and 8.3 µF for example 2 (11 µF, 3.9 µH, 370 kHz)', () => {
    expect(an2162Cfa(20e-6, 1e-6, 800e3)! * 1e6).toBeCloseTo(4.9, 1);
    expect(an2162Cfa(11e-6, 3.9e-6, 370e3)! * 1e6).toBeCloseTo(8.3, 1);
    expect(res(run(ex('an2162-ex1')), 'cfa') * 1e6).toBeCloseTo(4.93, 2);
  });
  it('eq. 3: example 1 (3 A, D = 0.11, 800 kHz, 20 µF) estimates about 76 dBµV, the note’s “≈ 80 dBµV” order', () => {
    const v = an2162Vin(3, 3.3 / 30, 800e3, 20e-6);
    expect(20 * Math.log10(v / 1e-6)).toBeCloseTo(76.2, 1);
  });
  it('the exact Fourier series reproduces the AN-2162 square-wave first harmonic 2I·sin(πD)/π', () => {
    const w = buckWave(3, 0, 0.11, 800e3, 0);
    expect(harmonic(w, 1)).toBeCloseTo(((2 * 3) / Math.PI) * Math.sin(Math.PI * 0.11), 12);
    expect(harmonic(w, 3)).toBeCloseTo(((2 * 3) / (3 * Math.PI)) * Math.abs(Math.sin(3 * Math.PI * 0.11)), 12);
  });
});

describe('DM filter — Python reference (numerical Fourier integral + nodal analysis, dm_ref.py)', () => {
  it('default: L_DM for 6 dB margin to CISPR 32 Class B AV', () => {
    expect(res(run({}), 'ldm')).toBeCloseTo(5.93643964698068e-6, 10);
  });
  it('AN-2162 example 1 on an ideal 50 Ω LISN, flat 40 dBµV: margin', () => {
    expect(res(run(ex('an2162-ex1')), 'margin')).toBeCloseTo(15.306933612755692, 3);
  });
  it('boost 48 → 200 V with CMC leakage, CISPR 32 Class A: margin', () => {
    expect(res(run(ex('boost-pfc')), 'margin')).toBeCloseTo(15.095380362231644, 3);
  });
});

describe('DM filter — model checks', () => {
  it('triangle (boost) harmonics: 4ΔI/π² at D = 0.5 and ΔI·sin(nπD)/(n²π²D(1−D)) in general', () => {
    expect(harmonic(boostWave(5, 2, 0.5, 100e3), 1)).toBeCloseTo((4 * 2) / Math.PI ** 2, 12);
    const d = 0.3;
    for (const n of [1, 2, 5]) expect(harmonic(boostWave(5, 2, d, 100e3), n)).toBeCloseTo((2 * Math.abs(Math.sin(n * Math.PI * d))) / (n * n * Math.PI ** 2 * d * (1 - d)), 12);
  });
  it('edge time multiplies high harmonics by about sinc(nπt_r/T)', () => {
    const T = 1 / 500e3;
    const tr = 100e-9;
    const n = 9;
    const ratio = harmonic(buckWave(3, 0, 0.4, 500e3, tr), n) / harmonic(buckWave(3, 0, 0.4, 500e3, 0), n);
    const x = (n * Math.PI * tr) / T;
    expect(ratio).toBeCloseTo(Math.sin(x) / x, 3);
  });
  it('LISN impedances: 50 µH network ≈ 33 Ω at 150 kHz, → 50 Ω at 30 MHz; 5 µH network ≈ 4.7 Ω at 150 kHz', () => {
    expect(abs(zLisn('amn50', 150e3))).toBeCloseTo(32.71, 1);
    expect(abs(zLisn('amn50', 30e6))).toBeCloseTo(50, 0);
    expect(abs(zLisn('an5', 150e3))).toBeCloseTo(4.69, 1);
  });
  it('limits: CISPR 32 B AV 56 → 46 dBµV (log f) to 0.5 MHz; A QP 79/73; CISPR 25 class steps', () => {
    const b = limitBands('CISPR 32 Class B', 'av', 0);
    expect(limitAt(b, 150e3)).toBeCloseTo(56, 9);
    expect(limitAt(b, 0.5e6)).toBeCloseTo(46, 9);
    expect(limitAt(b, Math.sqrt(0.15e6 * 0.5e6))).toBeCloseTo(51, 9);
    expect(limitAt(b, 10e6)).toBe(50);
    expect(limitAt(limitBands('CISPR 32 Class A', 'qp', 0), 0.2e6)).toBe(79);
    expect(limitAt(limitBands('CISPR 32 Class A', 'pk', 0), 1e6)).toBe(73);
    expect(limitAt(limitBands('CISPR 25 Class 5', 'av', 0), 1e6)).toBe(34);
    expect(limitAt(limitBands('CISPR 25 Class 3', 'pk', 0), 0.2e6)).toBe(90);
    expect(limitAt(limitBands('CISPR 25 Class 1', 'qp', 0), 27e6)).toBe(55);
    expect(limitAt(limitBands('CISPR 25 Class 5', 'av', 0), 0.4e6)).toBeNull();
  });
  it('more L_DM or C_x lowers the receiver level above resonance; no filter = bare', () => {
    const p = filterOf(def.defaults());
    expect(lisnPerAmp({ ...p, lt: 10e-6 }, 1e6)).toBeLessThan(lisnPerAmp({ ...p, lt: 5e-6 }, 1e6));
    expect(lisnPerAmp({ ...p, cx: 4.7e-6 }, 1e6)).toBeLessThan(lisnPerAmp({ ...p, cx: 1e-6 }, 1e6));
  });
  it('negative input resistance −V²/P with P = V_out·I_out/η', () => {
    const op = operating(def.defaults());
    expect(op.rn).toBeCloseTo((24 * 24) / ((5 * 3) / 0.9), 12);
    expect(res(run({}), 'rn')).toBeCloseTo(-op.rn, 12);
  });
});

describe('DM filter — solve round trips', () => {
  it('L_DM and C_x recover the target margin to 1e-6 dB', () => {
    for (const [id, m] of [['default', 6], ['cispr25-auto', 3], ['default', 12]] as const) {
      const base = { ...ex(id), margin: m };
      const rl = run({ ...base, solveFor: 'ldm' });
      expect(rl.ok, rl.error).toBe(true);
      expect(res(run({ ...base, solveFor: 'margin', ldm: res(rl, 'ldm') }), 'margin')).toBeCloseTo(m, 6);
      const rc = run({ ...base, solveFor: 'cx', ldm: 4.7e-6 });
      expect(rc.ok, rc.error).toBe(true);
      expect(res(run({ ...base, solveFor: 'margin', ldm: 4.7e-6, cx: res(rc, 'cx') }), 'margin')).toBeCloseTo(m, 6);
    }
  });
});

describe('DM filter — warnings and status', () => {
  it('over the limit, unstable, resonance close to f_sw, clipped edge time', () => {
    const u = run(ex('unstable'));
    expect(u.warnings.some((w) => w.includes('exceeds the limit'))).toBe(true);
    expect(u.warnings.some((w) => w.includes('can oscillate'))).toBe(true);
    expect(u.status?.text).toBe('FAILS LIMIT');
    const marginal = run({ solveFor: 'margin', damp: 'none', ldm: 4.7e-6, vin: 12, iout: 6, esrIn: 0.01 });
    expect(marginal.warnings.some((w) => w.includes('aim for at least 6 dB') || w.includes('can oscillate'))).toBe(true);
    expect(run({ solveFor: 'margin', ldm: 0.05e-6, cin: 1e-6, fsw: 2e6 }).warnings.some((w) => w.includes('close to the switching frequency'))).toBe(true);
    expect(run({ solveFor: 'margin', tr: 5e-6 }).notes.some((n) => n.includes('edge time was shortened'))).toBe(true);
    expect(run({}).warnings).toEqual([]);
    expect(run({}).status?.text).toBe('PASS');
  });
});

describe('DM filter — errors (§5b)', () => {
  const err = (p: Record<string, unknown>) => {
    const r = run(p as Partial<DmState>);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has a short message and an explanation', () => {
    expect(err({ topo: 'x' })).toBe('Unknown converter type "x".');
    expect(err({ std: 'x' })).toBe('Unknown standard "x".');
    expect(err({ vin: 0 })).toBe('Input voltage must be more than 0.');
    expect(err({ vout: 0 })).toBe('Output voltage must be more than 0.');
    expect(err({ iout: 0 })).toBe('Output current must be more than 0.');
    expect(err({ eff: 0 })).toBe('Efficiency must be more than 0.');
    expect(err({ eff: 120 })).toBe('Efficiency (120 %) cannot be more than 100 %.');
    expect(err({ fsw: 0 })).toBe('Switching frequency must be more than 0.');
    expect(err({ fsw: NaN })).toBe('Switching frequency is not a number.');
    expect(err({ ripple: -1 })).toBe('Inductor ripple cannot be negative.');
    expect(err({ tr: -1 })).toBe('Current edge time cannot be negative.');
    expect(err({ cin: 0 })).toBe('Converter input C must be more than 0.');
    expect(err({ esrIn: -1 })).toBe('Input C ESR cannot be negative.');
    expect(err({ solveFor: 'margin', ldm: -1 })).toBe('DM inductance cannot be negative.');
    expect(err({ lleak: -1 })).toBe('CMC leakage cannot be negative.');
    expect(err({ rdc: -1 })).toBe('Total DCR cannot be negative.');
    expect(err({ cp: -1 })).toBe('Winding capacitance cannot be negative.');
    expect(err({ cx: -1 })).toBe('X capacitor cannot be negative.');
    expect(err({ eslX: -1 })).toBe('X capacitor ESL cannot be negative.');
    expect(err({ cd: 0 })).toBe('Damping capacitor must be more than 0.');
    expect(err({ rd: 0 })).toBe('Damping resistor must be more than 0.');
    expect(err({ std: 'Flat limit', flat: NaN })).toBe('Flat limit is not a number.');
    expect(err({ margin: NaN })).toBe('Margin to the limit is not a number.');
    expect(err({ vout: 30 })).toBe('For a buck converter the output voltage (30 V) must be below the input voltage (24 V).');
    expect(err({ topo: 'boost' })).toBe('For a boost converter the output voltage (5 V) must be above the input voltage (24 V).');
    expect(err({ solveFor: 'ldm', margin: 0, lleak: 100e-6 })).toBe('Without any DM inductance the margin is already 30.5 dB, more than the target (0.0 dB).');
    expect(err({ margin: 200 })).toBe('The target margin (200.0 dB) cannot be reached by changing the DM inductance alone (at best 95.9 dB).');
    expect(err({ solveFor: 'cx', margin: 200 })).toBe('The target margin (200.0 dB) cannot be reached by changing the X capacitor alone (at best 49.9 dB).');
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

describe('DM filter — fuzz (330 random states through runCompute)', () => {
  it('never throws; finite results; clean strings; finite graphs; errors explained', () => {
    const nums: Num[] = [];
    const sels: { key: string; options: (string | number)[] }[] = [];
    collect(def.fields, nums, sels);
    let x = 777;
    const rnd = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let ok = 0;
    for (let i = 0; i < 330; i++) {
      const s: Record<string, unknown> = { ...def.defaults() };
      for (const f of nums) s[f.key] = f.optional && rnd() < 0.4 ? null : f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd() * (rnd() < 0.5 ? 1e-3 : 1);
      for (const f of sels) s[f.key] = f.options[Math.floor(rnd() * f.options.length)];
      // keep the converter physical half the time so the filter paths are exercised
      if (rnd() < 0.5) Object.assign(s, { vin: 24, vout: s.topo === 'buck' ? 5 : 48, iout: 1 + 5 * rnd(), fsw: 1e5 + 2e6 * rnd(), cin: 1e-6 + 2e-5 * rnd() });
      s.solveFor = def.solve!.options[i % 3].key;
      if (s.solveFor !== 'margin') s.margin = 15 * rnd();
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
      for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(v).not.toMatch(BAD);
      for (const g of r.graphs) for (const sr of g.series ?? []) for (const y of sr.y) expect(Number.isFinite(y), g.id).toBe(true);
    }
    expect(ok).toBeGreaterThan(100);
  });
});

describe('DM filter — mode switches (harness regressions)', () => {
  it('Buck → Boost on the default swaps V_in and V_out and keeps the output power: no red error', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [])).find((x) => x.kind === 'select' && x.key === 'topo') as { apply: (v: unknown, s: unknown, r: unknown) => void };
    const s = { ...def.defaults(), topo: 'boost' } as DmState;
    f.apply('boost', s, s);
    expect([s.vin, s.vout, s.iout]).toEqual([5, 24, 0.625]);
    expect(runCompute(def, s as never).ok).toBe(true);
    const b = { ...s, topo: 'buck' } as DmState;
    f.apply('buck', b, b);
    expect([b.vin, b.vout]).toEqual([24, 5]);
    expect(b.iout).toBeCloseTo(3, 12);
  });
});

describe('DM filter — review fixes (2026-11-28)', () => {
  it('no in-band harmonic (default → f_sw 2.561 MHz → CISPR 25 Class 5) passes and keeps the stability check', () => {
    const st = { ...def.defaults(), solveFor: 'margin', fsw: 2.561e6, std: 'CISPR 25 Class 5', lisn: 'an5' } as DmState;
    const r = runCompute(def, st as never);
    expect(r.ok, r.error).toBe(true);
    expect(r.status?.text).toBe('PASS');
    expect(r.results.find((x) => x.key === 'margin')!.display).toBe('no in-band harmonic');
    expect(res(r, 'stab')).toBeGreaterThan(6);
    expect(r.tables).toEqual([]);
  });
  it('no in-band harmonic while sizing (default → f_sw 2.561 MHz → CISPR 25 Class 5): L_DM = 0 H, C_x = 0 F, stability kept', () => {
    for (const k of ['ldm', 'cx'] as const) {
      const st = { ...def.defaults(), solveFor: k, fsw: 2.561e6, std: 'CISPR 25 Class 5', lisn: 'an5' } as DmState;
      const r = runCompute(def, st as never);
      expect(r.ok, r.error).toBe(true);
      expect(res(r, k)).toBe(0);
      expect(st[k]).toBe(0);
      expect(r.results.find((x) => x.key === k)!.note).toBe('no in-band harmonic: none needed for the limit');
      expect(r.results.find((x) => x.key === 'margin')!.display).toBe('no in-band harmonic');
      expect(Number.isFinite(res(r, 'stab'))).toBe(true);
    }
  });
  it('negative margin target: "no X capacitor needed" says the noise is over the limit, not "−41.9 dB below"', () => {
    const r = run({ ...ex('unstable'), topo: 'boost', vin: 5, vout: 12, iout: 5, solveFor: 'cx', margin: -60 });
    expect(r.error).toBe('Without any X capacitor the margin is already −43.3 dB, more than the target (−60.0 dB).');
    expect(String(r.errorDetail?.[0])).toContain('leaves the noise 43.3 dB over the limit, which already meets the target of −60.0 dB');
    expect(String(r.errorDetail?.[0])).not.toContain('below the limit');
  });
  it('the unstable example says 60 W out (the input is 66.7 W)', () => {
    expect(def.examples!.find((e) => e.id === 'unstable')!.label).toContain('60 W out');
    expect(res(run(ex('unstable')), 'pin')).toBeCloseTo(66.67, 2);
  });
});

describe('DM filter — examples', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(run(e.state).ok, e.id).toBe(true);
  });
  it('defaults are consistent: the stored L_DM is close to the solved one', () => {
    expect(res(run({}), 'ldm') / def.defaults().ldm).toBeCloseTo(1, 2);
  });
});
