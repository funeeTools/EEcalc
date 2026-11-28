import { describe, expect, it } from 'vitest';
import { def, type CefState } from '@/calculators/conducted-emissions-filter/def';
import { type Net, cmTransfer, cornerFreq, dmTransfer, insertionLoss, lcProduct, leakage, trapezoid, triangle, zLisn } from '@/calculators/conducted-emissions-filter/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { randomState, rng } from './fuzz-gen3';

const run = (p: Partial<CefState>) => def.compute({ ...def.defaults(), ...p });
const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const solvedVal = (r: CalcReport) => r.results.find((x) => x.solved)!.value as number;
const BAD = /NaN|undefined|Infinity|\[object/;

function check(r: CalcReport) {
  const bad: string[] = [];
  for (const x of r.results) {
    if (typeof x.value === 'number' && !Number.isFinite(x.value)) bad.push(`value ${x.key}`);
    if (BAD.test(x.display) || BAD.test(x.note ?? '')) bad.push(`display ${x.key}: ${x.display}`);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const c of Object.values(row)) if (BAD.test(c)) bad.push(`${t.id}: ${c}`);
  for (const s of [r.summary ?? '', r.error ?? '', ...r.warnings, ...r.notes]) if (BAD.test(s)) bad.push(s);
  for (const g of r.graphs) for (const s of g.series ?? []) if (!s.x.every(Number.isFinite) || !s.y.some(Number.isFinite)) bad.push(`${g.id}/${s.label}`);
  if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
  expect(bad).toEqual([]);
}

const bare = (p: Partial<Net> = {}): Net => ({ lisnL: 50e-6, lisnR: 5, cin: 20e-6, esr: 0, esl: 0, cp: 20e-12, lCm: 0, cw: 0, rp: 0, cY: 0, lDm: 0, cX: 0, capEsl: 0, ...p });

describe('Conducted emissions filter — published worked example', () => {
  it('TI AN-2162 example 1 (LMZ23605: 3 A, D = 3.3/30, 800 kHz, C_IN 2 × 10 µF): first-harmonic ripple 6.44 mV ≈ 76 dBµV, C_f = 2.5 µF for 36 dB with L_f = 1 µH', () => {
    const D = 3.3 / 30;
    const i1 = 3 * trapezoid(1, D, 1e-12, 800e3, 'exact');
    expect(i1).toBeCloseTo((2 * 3 * Math.sin(Math.PI * D)) / Math.PI, 6);
    const zc = 1 / (2 * Math.PI * 800e3 * 20e-6);
    const vRipple = i1 * zc; // AN-2162 eq. 3: I·sin(πD)/(π² f_s C_IN)
    expect(vRipple).toBeCloseTo((3 * Math.sin(Math.PI * D)) / (Math.PI ** 2 * 800e3 * 20e-6), 12);
    expect(20 * Math.log10(vRipple / 1e-6)).toBeCloseTo(76.17, 2);
    // the page measures it as a LISN does: half the ripple on each line (2·Z_LISN ≫ Z_C), rms
    expect(dmTransfer(2 * Math.PI * 800e3, bare()) / (zc / 2)).toBeCloseTo(1, 4);
    // eq. 5: C_fb = (10^(A/40) / 2π f_s)² / L_f, i.e. the 40 dB/decade corner rule
    const cf = lcProduct(cornerFreq(20 * Math.log10(vRipple / 1e-6) - 40, 800e3)) / 1e-6;
    expect(cf).toBeCloseTo(2.5e-6, 7);
  });
});

describe('Conducted emissions filter — model pieces', () => {
  it('LISN: |50 Ω ∥ (5 Ω + jω·50 µH)| → 50 Ω at high frequency, 34.6 Ω at 150 kHz; 5 µH network much lower', () => {
    const z = (f: number, L: number, rs = 0) => Math.hypot(...zLisn(2 * Math.PI * f, L, rs));
    expect(z(30e6, 50e-6, 5)).toBeCloseTo(50, 1);
    expect(z(150e3, 50e-6, 5)).toBeCloseTo(Math.hypot(...([5, 2 * Math.PI * 150e3 * 50e-6] as const)) * 50 / Math.hypot(55, 2 * Math.PI * 150e3 * 50e-6), 9);
    expect(z(150e3, 5e-6)).toBeLessThan(5);
  });
  it('unfiltered CM: V_n·(Z_LISN/2)/(1/jωC_p + Z_LISN/2)', () => {
    const w = 2 * Math.PI * 1e6;
    const zl = zLisn(w, 50e-6, 5);
    const re = zl[0] / 2;
    const im = zl[1] / 2 - 1 / (w * 20e-12);
    expect(cmTransfer(w, bare())).toBeCloseTo(Math.hypot(zl[0] / 2, zl[1] / 2) / Math.hypot(re, im), 12);
  });
  it('an ideal LC section rolls off at 40 dB/decade well above its corner', () => {
    const n = bare({ esr: 0.05, lDm: 100e-6, cX: 1e-6 });
    const a = insertionLoss(2 * Math.PI * 300e3, n, 'dm');
    const b = insertionLoss(2 * Math.PI * 3e6, n, 'dm');
    expect(b - a).toBeCloseTo(40, 0);
  });
  it('triangle harmonics: 4ΔI/(π²n²) for a symmetric triangle', () => {
    expect(triangle(1, 0.5, 'exact')).toBeCloseTo(4 / Math.PI ** 2, 12);
    expect(triangle(3, 0.5, 'exact')).toBeCloseTo(4 / (9 * Math.PI ** 2), 12);
    expect(triangle(2, 0.5, 'exact')).toBeCloseTo(0, 12);
    expect(triangle(2, 0.5, 'envelope')).toBeGreaterThan(0);
  });
  it('Y-cap leakage 2πf·V·2C_Y: 2 × 4.7 nF at 264 V 60 Hz = 0.94 mA', () => {
    expect(leakage(264, 60, 4.7e-9)).toBeCloseTo(0.9355e-3, 6);
  });
});

describe('Conducted emissions filter — Python reference values', () => {
  it('“check” example (22 mH, 2 × 2.2 nF, 2 × 330 µH, 470 nF): DM 9.600 dB, CM 2.656 dB, in-phase sum 1.074 dB', () => {
    const r = run(def.examples!.find((e) => e.id === 'check')!.state);
    expect(val(r, 'mDm')).toBeCloseTo(9.599680182195918, 9);
    expect(val(r, 'mCm')).toBeCloseTo(2.6563004520352393, 9);
    expect(val(r, 'mTot')).toBeCloseTo(1.0735913635262335, 9);
    expect(solvedVal(r)).toBeCloseTo(2.6563004520352393, 9);
  });
  it('no filter: DM −43.591 dB, CM −45.308 dB', () => {
    const r = run({ solveFor: 'margin', lCm: 0, cY: 0, lDm: 0, cX: 0 });
    expect(val(r, 'mDm')).toBeCloseTo(-43.59076506436692, 9);
    expect(val(r, 'mCm')).toBeCloseTo(-45.30765493525571, 9);
  });
  it('PFC boost (triangle ripple, CISPR 11 A): margins 21.057 / 7.252 dB with C_X = 1 µF', () => {
    const ex = def.examples!.find((e) => e.id === 'pfc-boost')!;
    const r = run({ ...ex.state, solveFor: 'margin' });
    expect(val(r, 'mDm')).toBeCloseTo(21.057292544001044, 9);
    expect(val(r, 'mCm')).toBeCloseTo(7.251985350363768, 9);
  });
  it('automotive buck, CISPR 25 class 5 (5 µH network, average limit governs), DM only: 6.771 dB with 1 µH', () => {
    const ex = def.examples!.find((e) => e.id === 'auto-buck')!;
    const r = run({ ...ex.state, solveFor: 'margin' });
    expect(val(r, 'mDm')).toBeCloseTo(6.770790048363551, 9);
    expect(val(r, 'mCm')).toBeUndefined();
  });
});

describe('Conducted emissions filter — solve round trips', () => {
  for (const k of ['lCm', 'cY', 'lDm', 'cX'] as const) {
    it(`${k}: the solved part gives the target margin in its mode, and solving again returns it`, () => {
      const r = run({ solveFor: k, margin: 5 });
      expect(r.ok, r.error).toBe(true);
      const x = solvedVal(r);
      expect(x).toBeGreaterThan(0);
      const back = run({ [k]: x, solveFor: 'margin', margin: 0 });
      expect(val(back, k === 'lCm' || k === 'cY' ? 'mCm' : 'mDm')).toBeCloseTo(5, 6);
      expect(solvedVal(run({ [k]: x, solveFor: k, margin: 5 })) / x).toBeCloseTo(1, 9);
      // the smallest such part: 0.1 % less misses the target
      const less = run({ [k]: x * 0.999, solveFor: 'margin' });
      expect(val(less, k === 'lCm' || k === 'cY' ? 'mCm' : 'mDm')).toBeLessThan(5);
    });
  }
  it('a part that is not needed solves to 0', () => {
    const r = run({ solveFor: 'cX', margin: -60 });
    expect(solvedVal(r)).toBe(0);
    expect(r.results.find((x) => x.solved)!.note).toMatch(/not needed/);
  });
});

describe('Conducted emissions filter — physics sanity and warnings', () => {
  it('more CM inductance or a lower C_p never worsens CM below the choke resonance region', () => {
    const m = (p: Partial<CefState>) => val(run({ solveFor: 'margin', ...p }), 'mCm');
    expect(m({ cp: 10e-12 })).toBeGreaterThan(m({ cp: 20e-12 }));
    expect(m({ cY: 4.7e-9 })).toBeGreaterThan(m({ cY: 1e-9 }));
  });
  it('lower input-capacitor ESR lowers the DM noise', () => {
    expect(val(run({ solveFor: 'margin', esr: 0.2 }), 'mDm')).toBeGreaterThan(val(run({ solveFor: 'margin', esr: 1 }), 'mDm'));
  });
  it('the leakage limit is checked and the largest Y cap reported', () => {
    const ex = def.examples!.find((e) => e.id === 'medical')!;
    const r = run(ex.state);
    expect(r.results.find((x) => x.key === 'iLeak')!.tone).toBe('fail');
    expect(val(r, 'cYmax')).toBeCloseTo(0.1e-3 / (2 * Math.PI * 60 * 264 * 2), 15);
    expect(r.warnings.some((w) => w.includes('over the 100 µA limit'))).toBe(true);
    expect(run({ supply: 'dc' }).results.find((x) => x.key === 'iLeak')).toBeUndefined();
  });
  it('failing modes and similar DM/CM levels are warned about', () => {
    const r = run({ solveFor: 'margin', lCm: 0, cY: 0 });
    expect(r.warnings.some((w) => w.startsWith('CM noise is'))).toBe(true);
    expect(run({}).warnings.some((w) => w.includes('DM and CM noise are similar'))).toBe(true);
  });
  it('preset sync falls back to Custom on edit', () => {
    const s = { ...def.defaults(), leakMax: 1e-3 };
    def.sync!(s);
    expect(s.leakPreset).toBe('Custom');
  });
  it('the governing (lowest-detector) limit is shown', () => {
    expect(run({}).results.find((x) => x.key === 'govDet')!.display).toBe('average');
  });
  it('review regression: auto-buck (CISPR 25 class 5) was sized to the peak limit (176 nH) and failed the average limit by 8.3 dB; now sized to the governing limit', () => {
    const r = run(def.examples!.find((e) => e.id === 'auto-buck')!.state);
    expect(val(r, 'mDm')).toBeCloseTo(6, 6);
    expect(solvedVal(r)).toBeGreaterThan(176.1e-9 * 1.5);
    expect(r.status?.text).toBe('PASS');
  });
  it('review regression: a negative design margin (−5 dB) no longer shows PASS while DM is over the limit', () => {
    const r = run({ solveFor: 'lDm', margin: -5 });
    expect(val(r, 'mDm')).toBeCloseTo(-5, 6);
    expect(r.status?.text).toBe('FAIL');
    expect(r.results.find((x) => x.key === 'mDm')!.tone).toBe('fail');
  });
  it('review regression (§5a): CISPR 11 → CISPR 25 → CISPR 11 restores the AC supply and its leakage check', () => {
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'std');
    const s: any = def.defaults();
    s.std = 'CISPR 25 Class 5';
    f.apply(s.std, s, s);
    expect(s.supply).toBe('dc');
    s.std = 'CISPR 11 Group 1 Class B';
    f.apply(s.std, s, s);
    expect(s.supply).toBe('ac');
    expect(run(s).results.find((x) => x.key === 'iLeak')).toBeDefined();
  });
  it('review: CISPR 25 warns about unchecked mobile-service bands and about the 120 kHz bandwidth summing harmonics', () => {
    const r = run({ std: 'CISPR 25 Class 5', supply: 'dc', fsw: 2.1e6, tr: 5e-9 });
    expect(r.warnings.some((w) => w.startsWith('Harmonics also fall in CISPR 25 mobile-service bands'))).toBe(true);
    const q = run({ std: 'CISPR 25 Class 5', supply: 'dc', fsw: 40e3 });
    expect(q.warnings.some((w) => w.startsWith('Above 30 MHz the receiver bandwidth is 120 kHz, which holds 3 harmonics'))).toBe(true);
  });
});

describe('Conducted emissions filter — errors', () => {
  it('no part value meets the target', () => {
    const r = run({ solveFor: 'cY', margin: 30 });
    expect(r.error).toMatch(/^No Y capacitors give the 30\.0 dB CM margin: the best is -?[\d.]+ dB at [\d.]+ [kM]Hz\.$/);
  });
  it('no noise in the solved mode is not an error: the part solves to 0', () => {
    const r = run({ solveFor: 'lDm', ipk: 0 });
    expect(r.ok).toBe(true);
    expect(solvedVal(r)).toBe(0);
    expect(solvedVal(run({ solveFor: 'lCm', vsw: 0 }))).toBe(0);
  });
  it('both sources zero', () => {
    expect(run({ solveFor: 'margin', ipk: 0, vsw: 0 }).error).toBe('Both noise sources are 0, so there is nothing to filter.');
  });
  it('rise time longer than the on- or off-time', () => {
    expect(run({ tr: 10e-6 }).error).toBe('The rise time (10 µs) is longer than the shorter part of the switching period (6.15 µs).');
  });
  it('no harmonic under the limit range', () => {
    expect(run({ fsw: 40e6, tr: 1e-9 }).error).toBe('No harmonic of 40 MHz falls where this page checks the CISPR 32 Class B limits.');
  });
  it('impossible typed values', () => {
    expect(run({ cin: 0 }).error).toBe('Input capacitor must be more than 0.');
    expect(run({ cp: 0 }).error).toBe('Switch-node to earth capacitance must be more than 0.');
    expect(run({ fsw: 0 }).error).toBe('Switching frequency must be more than 0.');
    expect(run({ duty: 100 }).error).toBe('Duty cycle must be between 0 and 100 %.');
    expect(run({ tr: 0 }).error).toBe('Rise time must be more than 0.');
    expect(run({ esr: NaN }).error).toBe('Input capacitor ESR is not a number.');
  });
});

describe('Conducted emissions filter — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      check(r);
    }
  });
  it('320 random states through runCompute: no throw, finite, stable', () => {
    const rnd = rng(17);
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const st = randomState(def, rnd);
      if (rnd() < 0.85) st.tr = Math.min(st.tr, (0.5 * Math.min(st.duty, 100 - st.duty)) / 100 / st.fsw);
      const r = runCompute(def, st);
      check(r);
      if (r.ok) {
        ok++;
        const again = runCompute(def, { ...st });
        expect(solvedVal(again)).toBeCloseTo(solvedVal(r), 6);
      } else expect(r.error, JSON.stringify(st)).toMatch(/rise time|gives? the|No harmonic|nothing to filter|would have to be/);
    }
    expect(ok).toBeGreaterThan(150);
  }, 60000);
});
