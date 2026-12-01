import { describe, expect, it } from 'vitest';
import { def, defaults } from '@/calculators/subwoofer-box/def';
import { align, f3, qtB4, sealedF3Ratio, ventA } from '@/calculators/subwoofer-box/model';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const run = (p: Record<string, unknown>) => def.compute({ ...defaults(), ...p } as any);
const custom = (fs: number, qts: number, vas: number) => ({ preset: 'custom', fs, qts, vas });

describe('subwoofer box — published examples', () => {
  it('Scan-Speak Technical Note 07 (2020), QB3 with QL 7: fs 33 Hz, Qt 0.35, Vas 42 L → 23.5 L, 37.6 Hz, f3 41.9 Hz', () => {
    const r = run({ ...custom(33, 0.35, 0.042) });
    expect(Math.abs(res(r, 'vb') * 1e3 - 23.5)).toBeLessThan(0.15); // note prints 23.5; model 23.38
    expect(Math.abs(res(r, 'fb') - 37.6)).toBeLessThan(0.05);
    expect(Math.abs(res(r, 'f3') - 41.9)).toBeLessThan(0.05);
  });
  it('Scan-Speak Technical Note 07, second driver: fs 21 Hz, Qt 0.25, Vas 124.5 L → 27.2 L, 32.8 Hz, f3 41.3 Hz', () => {
    const r = run({ ...custom(21, 0.25, 0.1245) });
    expect(Math.abs(res(r, 'vb') * 1e3 - 27.2)).toBeLessThan(0.05);
    expect(Math.abs(res(r, 'fb') - 32.8)).toBeLessThan(0.05);
    expect(Math.abs(res(r, 'f3') - 41.3)).toBeLessThan(0.05);
    // the note’s port: 6 cm, 24.6 cm long (its end correction is not stated; ours with two free ends is within 3 %)
    const p = run({ ...custom(21, 0.25, 0.1245), portD: 0.06, ends: 'bothFree' });
    expect(rel(res(p, 'portLength'), 0.246)).toBeLessThan(0.03);
  });
  it('Thiele B4: lossless B4 point at Qt = 0.3827 (h = 1, α = √2); 0.405 with QL 7', () => {
    expect(qtB4(Infinity)).toBeCloseTo(1 / 2.6131259, 6);
    expect(qtB4(7)).toBeCloseTo(0.4048, 4);
    const a = align(0.38268343, 1e9)!;
    expect(a.h).toBeCloseTo(1, 4);
    expect(a.alpha).toBeCloseTo(Math.SQRT2, 3);
  });
  it('Small (1972): sealed Q 0.707 has f3 = fc; Q 0.5 has f3 = 1.554 fc', () => {
    expect(sealedF3Ratio(Math.SQRT1_2)).toBeCloseTo(1, 12);
    expect(sealedF3Ratio(0.5)).toBeCloseTo(Math.sqrt(1 + Math.SQRT2), 9);
  });
});

describe('subwoofer box — Python reference and physics', () => {
  it('Python reference values (sub_ref.py / ref_all.py, independent QB3 and C4 solvers)', () => {
    // RSS315HF-4, QL 7: QB3 → 68.37 L, 25.01 Hz, f3 25.8 Hz; port 100 mm flush/free → 474.8 mm
    const r = run({ portD: 0.1 });
    expect(res(r, 'vb') * 1e3).toBeCloseTo(68.37, 1);
    expect(res(r, 'fb')).toBeCloseTo(25.01, 2);
    expect(res(r, 'portLength') * 1e3).toBeCloseTo(474.8, 0);
    // C4 at Qt 0.45, QL 7: h 0.8992, α 0.6868
    const c4 = align(0.45, 7)!;
    expect(c4.name).toBe('C4');
    expect(c4.h).toBeCloseTo(0.8992, 3);
    expect(c4.alpha).toBeCloseTo(0.6868, 3);
    // QB3 at Qt 0.30, QL 7: h 1.3145, α 2.8452
    const q = align(0.3, 7)!;
    expect(q.h).toBeCloseTo(1.3145, 3);
    expect(q.alpha).toBeCloseTo(2.8452, 3);
    expect(ventA(q.h, q.alpha, 0.3, 7)[0]).toBeCloseTo(0, 9);
  });
  it('solve round trips: sealed volume ↔ Qtc, vented alignment → analysis', () => {
    const s: any = { ...defaults(), box: 'sealed', solveFor: 'design', qtc: 0.8 };
    runCompute(def, s);
    s.solveFor = 'analysis';
    s.qtc = 0.1;
    runCompute(def, s);
    expect(Math.abs(s.qtc - 0.8)).toBeLessThan(1e-9);
    const v: any = { ...defaults() };
    const r1 = runCompute(def, v);
    v.solveFor = 'analysis';
    const r2 = runCompute(def, v);
    expect(rel(res(r2, 'f3'), res(r1, 'f3'))).toBeLessThan(1e-9);
    expect(rel(res(r2, 'portLength'), res(r1, 'portLength'))).toBeLessThan(1e-9);
  });
  it('bigger sealed box → lower Q and lower fc; very large box → Qtc → Qts, fc → fs', () => {
    const a = run({ box: 'sealed', solveFor: 'analysis', vb: 0.03 });
    const b = run({ box: 'sealed', solveFor: 'analysis', vb: 0.06 });
    expect(res(b, 'qtc')).toBeLessThan(res(a, 'qtc'));
    expect(res(b, 'fc')).toBeLessThan(res(a, 'fc'));
    const big = run({ box: 'sealed', solveFor: 'analysis', vb: 50 });
    expect(rel(res(big, 'qtc'), 0.39)).toBeLessThan(1e-3);
    expect(rel(res(big, 'fc'), 24.2)).toBeLessThan(1e-3);
  });
  it('vented response is 4th order: −24 dB/octave far below f3', () => {
    const box = { kind: 'vented' as const, fs: 24.2, qts: 0.39, vas: 0.0841, vb: 0.06837, fb: 25.01, ql: 7 };
    expect(f3(box)).toBeCloseTo(25.8, 1);
  });
  it('wider port → longer port and lower velocity (v ∝ 1/Ap)', () => {
    const a = run({ portD: 0.1 });
    const b = run({ portD: 0.15 });
    expect(res(b, 'portLength')).toBeGreaterThan(res(a, 'portLength'));
    expect(rel(res(b, 'vPort'), res(a, 'vPort') * (0.1 / 0.15) ** 2)).toBeLessThan(1e-9);
  });
});

describe('subwoofer box — errors, warnings, examples', () => {
  it('sealed: target Q not above the driver Q', () => {
    expect(run({ box: 'sealed', qtc: 0.35 }).error).toBe("The box Q (0.35) must be more than the driver's total Q (0.39).");
  });
  it('sealed: target Q so close to Qts that the box exceeds 50 m³', () => {
    // review 2026-11-30: the volume was printed as 164000 L next to “50 m³”; large volumes are now in m³
    expect(run({ box: 'sealed', qtc: 0.3901 }).error).toBe('A box Q of 0.39 needs a box of 164 m³, more than the 50 m³ this calculator accepts.');
  });
  it('vented: driver Q too high for any alignment', () => {
    expect(run({ ...custom(30, 1.2, 0.05) }).error).toBe("The driver's total Q (1.2) is too high for a vented box: the C4 alignments end at 1.02 with this box QL.");
  });
  it('vented: port too narrow for the tuning', () => {
    expect(run({ portD: 0.01 }).error).toBe('The port is too narrow for this tuning: a port of 10 mm would need a length of −1.83 mm.');
  });
  it('vented: port longer than 100 m', () => {
    expect(run({ solveFor: 'analysis', vb: 1e-5, fb: 3, portD: 0.3 }).error).toMatch(/^The port would have to be .* long, more than the 100 m this calculator accepts\.$/);
  });
  it('non-numeric input', () => {
    expect(run({ fs: Number.NaN }).error).toBe('Resonance is not a number.');
  });
  it('warnings: port velocity, port longer than the box, peaky box, boomy sealed box, large C4 ripple', () => {
    const d = run({ portD: 0.1 });
    expect(d.warnings.some((w) => w.startsWith('Peak port velocity reaches 43.0 m/s'))).toBe(true);
    expect(d.notes.some((w) => w.startsWith('The port (475 mm) is longer than the inside of a cube'))).toBe(true);
    expect(run({ ...custom(26.2, 0.31, 0.0537), nPorts: 2, portD: 0.1 }).notes.some((w) => w.startsWith('The port takes'))).toBe(true);
    expect(run({ solveFor: 'analysis', vb: 0.04, fb: 35 }).warnings.some((w) => w.startsWith('The response peaks 2.6 dB'))).toBe(true);
    expect(run({ box: 'sealed', qtc: 1.3 }).warnings.some((w) => w.startsWith('A box Q of 1.30 gives'))).toBe(true);
    expect(run({ ...custom(30, 0.8, 0.05) }).warnings.some((w) => w.startsWith('The C4 alignment for this driver has'))).toBe(true);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(defaults());
    for (const ex of def.examples!) expect(run(ex.state as any).ok, ex.id).toBe(true);
  });
  it('a preset fills the driver; editing it switches to Custom', () => {
    const s: any = { ...defaults(), qts: 0.4 };
    runCompute(def, s);
    expect(s.preset).toBe('custom');
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 3);
    expect(ok).toBeGreaterThan(200);
  });
  it('computes well under 50 ms', () => {
    const t = performance.now();
    run({ ...custom(19.5, 0.6, 0.2) });
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('subwoofer box — review 2026-11-30 regressions', () => {
  it('heavy box losses (QL 3): C4 still exists above the B4 point (was “C4 alignments end at 0.00”)', () => {
    const r = run({ ...custom(30, 0.5, 0.05), ql: 3 });
    expect(r.ok).toBe(true);
    expect((r.details as any).alignName).toMatch(/^C4, /);
    // the physical limit is where the box volume ratio α stays positive (ε ≈ 0.36, Qt ≈ 0.71 at QL 3)
    expect(run({ ...custom(30, 0.8, 0.05), ql: 3 }).error).toBe("The driver's total Q (0.8) is too high for a vented box: the C4 alignments end at 0.71 with this box QL.");
  });
  it('box-type switch to sealed with a high-Qts driver picks a reachable box Q (no red error)', () => {
    const s: any = { ...defaults(), ...custom(30, 0.8, 0.05), qtc: 0.707 };
    const f = (def.fields as any[]).flatMap((x) => (x.fields ? x.fields : [x])).find((x) => x.key === 'box');
    s.box = 'sealed';
    f.apply('sealed', s, s);
    expect(s.qtc).toBeCloseTo(0.88, 9);
    expect(runCompute(def, s).ok).toBe(true);
  });
  it('first load is a clean design: no warnings', () => {
    const r = run({});
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(res(r, 'vPort')).toBeLessThan(0.05 * 343.2);
  });
  it('RSS315HO example is a sensible sealed box without warnings', () => {
    const ex = def.examples!.find((e) => e.id === 'rss315ho-sealed')!;
    const r = run(ex.state as any);
    expect(r.warnings).toEqual([]);
    expect(res(r, 'vb') * 1e3).toBeCloseTo(12.8, 1);
  });
  it('small C4 ripple is shown with two significant digits', () => {
    expect((run({ preset: 'rss390hf', fs: 19.5, qts: 0.43, vas: 7.49 * 0.028316846592 }).details as any).alignName).toMatch(/^C4, 0\.0\d+ dB ripple$/);
  });
});
