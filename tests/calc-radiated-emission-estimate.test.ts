import { describe, expect, it } from 'vitest';
import { def, type RadState } from '@/calculators/radiated-emission-estimate/def';
import { K_CM, K_DM, eCable, eLoop, trapHarmonic } from '@/calculators/radiated-emission-estimate/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { randomState, rng } from './fuzz-gen3';

const run = (p: Partial<RadState>) => def.compute({ ...def.defaults(), ...p });
const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const solvedVal = (r: CalcReport) => r.results.find((x) => x.solved)!.value as number;
const BAD = /NaN|undefined|Infinity|\[object/;

/** Like fuzz-gen3's checkReport, but NaN y values are allowed in graph series: they are deliberate gaps. */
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

describe('Radiated emission estimate — constants and published examples', () => {
  it('loop constant η₀π/c² = 1.316×10⁻¹⁴ (Paul ch. 10, Ott ch. 12) and cable constant μ₀/2 = 6.283×10⁻⁷', () => {
    expect(K_DM).toBeCloseTo(1.3169e-14, 17);
    expect(K_CM).toBeCloseTo(2 * Math.PI * 1e-7, 13);
    // with the ground plane: Ott's 263×10⁻¹⁶ and 4π×10⁻⁷ = 1.257×10⁻⁶
    expect(2 * K_DM).toBeCloseTo(2.63e-14, 16);
    expect(2 * K_CM).toBeCloseTo(1.257e-6, 9);
  });
  it('Paul ch. 10: 8 µA per wire (16 µA net) on a 1 m cable at 30 MHz gives the FCC Class B limit, 100 µV/m at 3 m', () => {
    const e = eCable(16e-6, 1, 30e6, 3, 1);
    expect(e).toBeCloseTo(100.5e-6, 7);
    // the same field written with Paul’s per-wire current and his 1.257×10⁻⁶
    expect(e / ((1.257e-6 * 8e-6 * 30e6 * 1) / 3)).toBeCloseTo(1, 3); // 1.257 is rounded
  });
  it('small loop: 5 mA in 2 cm² at 300 MHz, 3 m, free space → 395 µV/m peak (η₀β²IA/4πr)', () => {
    const e = eLoop(5e-3, 2e-4, 300e6, 3, 1);
    expect(e).toBeCloseTo(395.1e-6, 7);
    const r = def.examples!.find((x) => x.id === 'single-300')!;
    const rep = run(r.state);
    // rms reading 395.1/√2 µV/m = 48.9 dBµV/m against CISPR 32 B 47 dBµV/m (3 m)
    expect(val(rep, 'eWorst')).toBeCloseTo(20 * Math.log10(395.06e-6 / Math.SQRT2 / 1e-6), 2);
    expect(solvedVal(rep)).toBeCloseTo(-1.9229058123719724, 9); // Python
  });
  it('trapezoid envelope: flat 2D, then corners at 1/(πτ) and 1/(πt_r) (Paul ch. 3)', () => {
    expect(trapHarmonic(1, 0.5, 1e-12, 1e6, 'envelope')).toBeCloseTo(2 / Math.PI, 12);
    expect(trapHarmonic(1, 0.5, 1e-12, 1e6, 'exact')).toBeCloseTo(2 / Math.PI, 9);
    expect(trapHarmonic(2, 0.5, 1e-12, 1e6, 'exact')).toBeCloseTo(0, 9);
    // above both corners: −40 dB/decade
    const a = trapHarmonic(100, 0.5, 1e-8, 1e6, 'envelope');
    const b = trapHarmonic(1000, 0.5, 1e-8, 1e6, 'envelope');
    expect(20 * Math.log10(a / b)).toBeCloseTo(40, 9);
    // duty D and 1 − D give the same spectrum
    expect(trapHarmonic(7, 0.2, 1e-9, 5e6, 'exact')).toBeCloseTo(trapHarmonic(7, 0.8, 1e-9, 5e6, 'exact'), 14);
  });
});

describe('Radiated emission estimate — Python reference values', () => {
  it('defaults: largest loop area 1.0213 cm² for 6 dB under CISPR 32 B at 3 m', () => {
    expect(solvedVal(run({}))).toBeCloseTo(0.00010212573127392832, 15);
  });
  it('3 ns edges, 2 cm²: margin 6.757 dB', () => {
    expect(solvedVal(run({ solveFor: 'margin', tr: 3e-9, area: 2e-4 }))).toBeCloseTo(6.757496496054102, 9);
  });
  it('FCC B, 48 MHz, 1.5 m cable: largest CM current 3.356 µA', () => {
    const ex = def.examples!.find((x) => x.id === 'cable-cm')!;
    expect(solvedVal(run(ex.state))).toBeCloseTo(3.3562574172042975e-6, 15);
  });
  it('exact spectrum, 33 MHz 40 % clock, CISPR 32 A at 10 m: margin 18.014 dB', () => {
    expect(solvedVal(run({ solveFor: 'margin', spectrum: 'exact', f0: 33e6, duty: 40, tr: 2e-9, dist: 10, std: 'CISPR 32 Class A' }))).toBeCloseTo(18.013859686742002, 9);
  });
});

describe('Radiated emission estimate — solve round trips', () => {
  const base: Partial<RadState> = { f0: 40e6, tr: 1.5e-9, duty: 45, iDm: 15e-3, area: 1.5e-4, iCm: 2e-6, len: 1.2, margin: 4, std: 'FCC 15.109 Class B', dist: 10, gnd: true };
  for (const k of ['area', 'iDm', 'iCm', 'len'] as const) {
    it(`${k} → margin gives back the target`, () => {
      const r = run({ ...base, solveFor: k });
      expect(r.ok, r.error).toBe(true);
      const x = solvedVal(r);
      const back = run({ ...base, [k]: x, solveFor: 'margin' });
      expect(solvedVal(back)).toBeCloseTo(4, 6);
      // and solving again from that state returns the same value
      expect(solvedVal(run({ ...base, [k]: x, solveFor: k }))).toBeCloseTo(x, 12);
    });
  }
  it('margin → each part returns the entered part', () => {
    const m = solvedVal(run({ ...base, solveFor: 'margin' }));
    for (const k of ['area', 'iDm', 'iCm', 'len'] as const) expect(solvedVal(run({ ...base, margin: m, solveFor: k })) / (base[k] as number)).toBeCloseTo(1, 9);
  });
});

describe('Radiated emission estimate — physics sanity', () => {
  it('ground reflection adds 6.02 dB; 10 m instead of 3 m under the same FCC table scales by 20·log(10/3)', () => {
    const a = solvedVal(run({ solveFor: 'margin', gnd: false }));
    const b = solvedVal(run({ solveFor: 'margin', gnd: true }));
    expect(a - b).toBeCloseTo(20 * Math.log10(2), 9);
    const c = solvedVal(run({ solveFor: 'margin', std: 'FCC 15.109 Class B', dist: 3 }));
    const d = solvedVal(run({ solveFor: 'margin', std: 'FCC 15.109 Class B', dist: 10 }));
    expect(d - c).toBeCloseTo(0, 9); // field and limit both scale as 1/r
  });
  it('slower edges never increase the field', () => {
    let last = -Infinity;
    for (const tr of [0.3e-9, 1e-9, 3e-9, 10e-9]) {
      const m = solvedVal(run({ solveFor: 'margin', tr }));
      expect(m).toBeGreaterThanOrEqual(last - 1e-9);
      last = m;
    }
  });
  it('largest area halves when the loop current doubles', () => {
    const a = solvedVal(run({ iCm: 0 }));
    const b = solvedVal(run({ iCm: 0, iDm: 40e-3 }));
    expect(a / b).toBeCloseTo(2, 12);
  });
  it('warns where the cable or loop is no longer electrically short', () => {
    expect(run({}).warnings.some((w) => w.includes('longer than λ/4 above'))).toBe(true);
    expect(run({ solveFor: 'margin', area: 0.02, iCm: 0 }).warnings.some((w) => w.includes('no longer small compared with a wavelength'))).toBe(true);
  });
  it('a failing design says which source dominates', () => {
    const r = run({ solveFor: 'margin', area: 5e-4 });
    expect(r.status?.text).toBe('FAIL');
    expect(r.warnings.some((w) => w.includes('The loop dominates there'))).toBe(true);
    const c = run({ solveFor: 'margin', area: 1e-6, iCm: 40e-6 });
    expect(c.warnings.some((w) => w.includes('The cable dominates there'))).toBe(true);
  });
  it('review regression: a negative design margin (−5 dB) with the area solved no longer shows PASS 5 dB over the limit', () => {
    const r = run({ margin: -5 });
    expect(val(r, 'mWorst')).toBeCloseTo(-5, 9);
    expect(r.status?.text).toBe('FAIL');
    expect(r.warnings.some((w) => w.startsWith('The estimate is 5.0 dB over the limit'))).toBe(true);
    // single-300 example → ◎ CM current: −1.9 dB is a FAIL too
    const ex = def.examples!.find((x) => x.id === 'single-300')!;
    const m = solvedVal(run(ex.state));
    expect(run({ ...ex.state, margin: m, solveFor: 'iCm' }).status?.text).toBe('FAIL');
  });
  it('review regression: in margin mode the all-limits table is judged against 0 dB, not the solved margin', () => {
    const r = run({ solveFor: 'margin', area: 5e-4 });
    const t = r.tables.find((x) => x.id === 'all-limits')!;
    t.rows.forEach((row, i) => expect(t.rowTones![i]).toBe((row.m as number) < 0 ? 'fail' : 'pass'));
  });
  it('analysis is judged against the limit itself, not the solved margin', () => {
    const r = run({ solveFor: 'margin', area: 5e-4 });
    expect(solvedVal(r)).toBeLessThan(0);
    expect(r.results.find((x) => x.solved)!.tone).toBe('fail');
  });
});

describe('Radiated emission estimate — errors', () => {
  it('rise time longer than the pulse', () => {
    const r = run({ f0: 100e6, tr: 6e-9 });
    expect(r.error).toBe('The rise time (6 ns) is longer than the shorter part of the clock period (5 ns).');
  });
  it('no harmonic in the band', () => {
    const r = run({ f0: 2e9, tr: 0.1e-9 });
    expect(r.error).toBe('The clock (2 GHz) has no harmonics between 30 MHz and 1 GHz.');
  });
  it('the other source alone uses up the limit', () => {
    const r = run({ iCm: 50e-6 });
    expect(r.error).toMatch(/^At [\d.]+ MHz the cable’s common-mode radiation alone \([\d.]+ dBµV\/m\) is already above the limit minus the margin \([\d.]+ dBµV\/m\)\.$/);
    expect(run({ solveFor: 'iCm', area: 1e-3 }).error).toMatch(/the loop’s differential-mode radiation alone/);
  });
  it('a zero factor is not an error: any value works, the entered one is kept', () => {
    const r = run({ solveFor: 'area', iDm: 0 });
    expect(r.ok).toBe(true);
    expect(solvedVal(r)).toBe(1e-4);
    expect(r.warnings[0]).toBe('With a loop current of 0 the loop area does not matter: any value meets the margin, so the entered one is kept.');
    expect(run({ solveFor: 'len', iCm: 0 }).warnings[0]).toBe('With a CM current of 0 the cable length does not matter: any value meets the margin, so the entered one is kept.');
  });
  it('regression (harness): the other source exactly at the target gives 0, not an error', () => {
    const ex = def.examples!.find((x) => x.id === 'single-300')!;
    const m = solvedVal(run(ex.state));
    const r = run({ ...ex.state, margin: m, solveFor: 'iCm' });
    expect(r.ok, r.error).toBe(true);
    expect(solvedVal(r)).toBe(0);
  });
  it('nothing radiates', () => {
    expect(run({ solveFor: 'margin', iDm: 0, iCm: 0 }).error).toBe('Both the loop and the cable are switched off, so nothing radiates.');
  });
  it('non-numbers', () => {
    expect(run({ f0: NaN }).error).toBe('Clock frequency is not a number.');
    expect(run({ dist: 0 }).error).toBe('Antenna distance must be more than 0.');
  });
});

describe('Radiated emission estimate — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      check(r);
    }
  });
  it('300+ random states through runCompute: no throw, finite, recompute stable', () => {
    const rnd = rng(42);
    let ok = 0;
    for (let i = 0; i < 360; i++) {
      const st = randomState(def, rnd);
      st.dist = rnd() < 0.5 ? 3 : 10;
      // keep the rise time inside the pulse most of the time (otherwise it is a typed-input error)
      if (rnd() < 0.85) st.tr = Math.min(st.tr, (0.5 * Math.min(st.duty, 100 - st.duty)) / 100 / st.f0);
      const r = runCompute(def, st);
      check(r);
      if (r.ok) {
        ok++;
        const again = runCompute(def, { ...st });
        expect(solvedVal(again)).toBeCloseTo(solvedVal(r), 6);
      } else expect(r.error, JSON.stringify(st)).toMatch(/rise time|no harmonics|alone|nothing radiates|would have to be/);
    }
    expect(ok).toBeGreaterThan(120); // the rest are legitimate refusals (wide random currents and areas)
  });
});
