import { describe, expect, it } from 'vitest';
import { def, INTERFACES, type JhState, PACKAGES, SOLVES } from '@/calculators/junction-heatsink/def';
import { normalizeState, runCompute } from '@/core/calc/page';
import { findField } from '@/core/calc/fields';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const run = (p: Partial<JhState>) => def.compute({ ...def.defaults(), ...p } as JhState);
const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)!;
const SINK: Partial<JhState> = { method: 'sink', pkg: 'Custom', thetaJA: 62, thetaJC: 1.0, thetaCS: 1.6, tim: 'TO-220, mica + grease', thetaSA: 5, p: 10, n: 1, ta: 40, tjMax: 150, board: false, layers: [] };

describe('Junction & heatsink — published worked examples', () => {
  it('TI SLVA118A example 3: 2.8 W at 50 °C, T_J 150 °C needs θJA ≤ 35.7 °C/W; the TO-263 at 32 °C/W meets it', () => {
    const r = run({ method: 'ja', pkg: 'Custom', thetaJA: 32, p: 2.8, ta: 50, tjMax: 150 });
    expect(val(r, 'tj')).toBeCloseTo(139.6, 9);
    expect(val(r, 'pMax')).toBeCloseTo(3.125, 9); // 100 °C / 32 °C/W > 2.8 W
    expect(r.status?.text).toBe('PASS');
    // the limit itself: at θJA = 100/2.8 the junction lands exactly on 150 °C
    expect(val(run({ method: 'ja', pkg: 'Custom', thetaJA: 100 / 2.8, p: 2.8, ta: 50, tjMax: 150 }), 'tj')).toBeCloseTo(150, 9);
  });
  it('LM317 SLVS044Z fig. 8-20 (SOT-223, T_J,max 125 °C): max power 1.68 W at 25 °C with 59.6 °C/W, 1.35 W with 74 °C/W', () => {
    const r = run({ solveFor: 'p', ta: 25, tj: 125 });
    expect(val(r, 'p')).toBeCloseTo(100 / 59.6, 9);
    expect(val(r, 'p')).toBeCloseTo(1.678, 3);
    expect(val(run({ solveFor: 'p', pkg: 'Custom', thetaJA: 74, ta: 25, tj: 125 }), 'p')).toBeCloseTo(1.351, 3);
  });
  it('SPRA953D eq. 5 vs eq. 6 (LM317 TO-220 legacy, 5 W at 50 °C, θCS 0.5, θSA 10): 103.0 °C series, 86.5 °C with the JEDEC θJA in parallel', () => {
    const p = PACKAGES['LM317 TO-220 (KCS), legacy chip']!;
    const base = { method: 'sink' as const, pkg: 'Custom', thetaJA: p.ja, thetaJC: p.jc, thetaCS: 0.5, tim: 'Custom', thetaSA: 10, p: 5, ta: 50 };
    expect(val(run({ ...base, board: false }), 'tj')).toBeCloseTo(103.0, 9);
    expect(val(run({ ...base, board: true }), 'tj')).toBeCloseTo(86.52492668621701, 9); // Python reference
  });
});

describe('Junction & heatsink — independent Python re-implementation', () => {
  it('defaults: LM317 SOT-223, 1 W at 50 °C → 109.6 °C', () => {
    const r = run({});
    expect(val(r, 'tj')).toBeCloseTo(109.6, 9);
    expect(val(r, 'pMax')).toBeCloseTo(75 / 59.6, 9);
    expect(r.status?.text).toBe('PASS');
  });
  it('four FETs on one heatsink (n = 4): 40 + 4·6·1 + 6·(0.8 + 1.6) = 78.4 °C', () => {
    const r = run({ ...SINK, thetaJC: 0.8, p: 6, n: 4, thetaSA: 1, tjMax: 175 });
    expect(val(r, 'tj')).toBeCloseTo(78.4, 9);
    expect(val(r, 'ts')).toBeCloseTo(64, 9);
    expect(val(r, 'tc')).toBeCloseTo(78.4 - 6 * 0.8, 9);
  });
  it('max power with an extra layer: 70 / (1 + 3.4 + 0.15 + 3) = 9.27152 W', () => {
    const r = run({ ...SINK, solveFor: 'p', thetaCS: 3.4, tim: 'TO-220, mica, dry', thetaSA: 3, ta: 55, tj: 125, layers: [{ name: 'Al spreader', theta: 0.15 }] });
    expect(val(r, 'p')).toBeCloseTo(9.271523178807946, 10);
  });
  it('required θSA with the board path and two devices: 22.3864 °C/W', () => {
    const r = run({ ...SINK, solveFor: 'thetaSA', thetaJA: 40, thetaJC: 2, thetaCS: 0.5, tim: 'Custom', p: 3, n: 2, ta: 45, tj: 110, board: true });
    expect(val(r, 'thetaSA')).toBeCloseTo(22.386363636363644, 10);
    expect(val(r, 'tj')).toBeCloseTo(110, 10);
  });
  it('SPRA953D eq. 6, LM317 TO-263 legacy (θJA 38, θJC 1.1), 4 W at 60 °C, θCS 0.5, target 110 °C → θSA 17.02745 °C/W', () => {
    const r = run({ method: 'sink', solveFor: 'thetaSA', pkg: 'Custom', thetaJA: 38, thetaJC: 1.1, thetaCS: 0.5, tim: 'Custom', p: 4, ta: 60, tj: 110, board: true });
    expect(val(r, 'thetaSA')).toBeCloseTo(1 / (1 / 12.5 - 1 / 38) - 1.6, 10);
    expect(val(r, 'thetaSA')).toBeCloseTo(17.02745, 5);
  });
  it('LM358 SOIC-8 example: 85 + 0.6 × 124.7 = 159.82 °C, TOO HOT', () => {
    const r = run(def.examples!.find((e) => e.id === 'lm358-too-hot')!.state);
    expect(val(r, 'tj')).toBeCloseTo(159.82, 9);
    expect(r.status?.text).toBe('TOO HOT');
  });
  it('required θSA, series stack: (125 − 40)/10 − 1 − 1.6 = 5.9 °C/W', () => {
    expect(val(run({ ...SINK, solveFor: 'thetaSA', tj: 125 }), 'thetaSA')).toBeCloseTo(5.9, 12);
  });
});

describe('Junction & heatsink — solve round trips', () => {
  const cases: [string, Partial<JhState>][] = [
    ['ja', { method: 'ja' }],
    ['sink', { ...SINK, layers: [{ name: 'pad', theta: 0.3 }], n: 3, p: 4 }],
    ['sink + board', { ...SINK, board: true, p: 3 }],
    ['jt', { method: 'jt', p: 0.5, tt: 60 }],
    ['jb', { method: 'jb', p: 0.5, tb: 60 }],
  ];
  for (const [name, base] of cases) {
    const m = base.method!;
    for (const key of SOLVES[m].filter((k) => k !== 'tj')) {
      it(`${name}: solve ${key} for T_J = 110 °C, feed back, analyse`, () => {
        const a = run({ ...base, solveFor: key, tj: 110 });
        expect(a.ok, a.error).toBe(true);
        const x = val(a, key);
        expect(Number.isFinite(x)).toBe(true);
        const b = run({ ...base, solveFor: 'tj', [key]: x });
        expect(Math.abs(val(b, 'tj') - 110)).toBeLessThan(1e-6);
      });
    }
  }
});

describe('Junction & heatsink — error messages', () => {
  const cases: [Partial<JhState>, string][] = [
    [{ method: 'xx' as never }, 'Unknown method “xx”.'],
    [{ ta: NaN }, 'Ambient temperature is not a number.'],
    [{ p: -1 }, 'Power dissipated cannot be negative.'],
    [{ ta: -300 }, 'Ambient temperature cannot be below absolute zero (−273.15 °C).'],
    [{ thetaJA: 0 }, 'Junction–ambient thermal resistance must be more than 0.'],
    [{ ...SINK, n: 1.5 }, 'Number of devices must be a whole number of at least 1.'],
    [{ ...SINK, thetaJC: -1 }, 'Junction–case thermal resistance cannot be negative.'],
    [{ ...SINK, thetaCS: -1 }, 'Case–heatsink thermal resistance cannot be negative.'],
    [{ ...SINK, thetaSA: 0 }, 'Heatsink thermal resistance must be more than 0.'],
    [{ ...SINK, layers: [{ name: 'x', theta: -1 }] }, 'Layer 1 thermal resistance cannot be negative.'],
    [{ ...SINK, layers: [{ name: 'x', theta: NaN }] }, 'Layer 1 thermal resistance is not a number.'],
    [{ ...SINK, layers: 3 as never }, 'The extra layers are not a list.'],
    [{ method: 'jt', psiJT: -1 }, 'Junction–top characterization parameter cannot be negative.'],
    [{ method: 'jb', psiJB: -1 }, 'Junction–board characterization parameter cannot be negative.'],
    [{ method: 'jt', solveFor: 'p' }, 'The method “ΨJT from measured top” cannot solve for max power.'],
    [{ solveFor: 'p', tj: 40 }, 'The target junction temperature (40.0 °C) is below the ambient temperature (50.0 °C).'],
    [{ ...SINK, solveFor: 'thetaSA', tj: 40 }, 'The target junction temperature (40.0 °C) is not above the ambient temperature (40.0 °C).'],
    [{ solveFor: 'ta', p: 100, tj: 125 }, 'The power (100 W) is too large for the target junction temperature (125.0 °C): the ambient would have to be −5835.0 °C, below absolute zero.'],
    [{ method: 'jt', solveFor: 'tt', p: 100, psiJT: 10, tj: 100 }, 'The power (100 W) is too large for the target junction temperature (100.0 °C): the top temperature would have to be −900.0 °C, below absolute zero.'],
    [{ ...SINK, solveFor: 'thetaSA', p: 60, tj: 125 }, 'Even an ideal heatsink (θSA = 0) leaves the junction at 196.0 °C, above the target junction temperature (125.0 °C).'],
  ];
  for (const [p, msg] of cases) {
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(2);
    });
  }
  it('no-θSA error explains the fixed part of the path and the power that would work', () => {
    const r = run({ ...SINK, solveFor: 'thetaSA', p: 60, tj: 125 });
    expect(r.errorDetail!.join(' ')).toMatch(/below 32\.69 W per device/);
  });
});

describe('Junction & heatsink — statuses and warnings', () => {
  it('TOO HOT: power, ambient above the rating, heatsink advice, no heatsink possible', () => {
    const a = run({ p: 2 });
    expect(a.status?.text).toBe('TOO HOT');
    expect(a.warnings[0]).toMatch(/Keep the power below 1\.258 W, lower θJA below 37\.5 °C\/W/);
    expect(run({ ta: 130 }).warnings[0]).toMatch(/^The ambient \(130\.0 °C\) is already at or above the junction rating/);
    const s = run({ ...SINK, thetaSA: 20 });
    expect(s.status?.text).toBe('TOO HOT');
    expect(s.warnings[0]).toMatch(/Use a heatsink of θSA ≤ 8\.4 °C\/W \(now 20 °C\/W\)/);
    expect(run({ ...SINK, p: 60 }).warnings[0]).toMatch(/no heatsink can bring it to the rating: even θSA → 0 leaves 196\.0 °C/);
    expect(run({ method: 'jt', p: 1, tt: 124, psiJT: 5 }).warnings[0]).toMatch(/package top reading must stay below 120\.0 °C/);
  });
  it('review: TOO HOT advice offers a smaller heatsink and “no heatsink at all” when they work', () => {
    const r = run({ ...SINK, thetaSA: 100, p: 1, tjMax: 125 });
    expect(val(r, 'tj')).toBeCloseTo(142.6, 9);
    expect(r.warnings[0]).toBe('T_J = 142.6 °C exceeds the 125.0 °C rating by 17.6 °C. Use a heatsink of θSA ≤ 82.4 °C/W (now 100 °C/W), or keep the power below 828.5 mW per device. Without any heatsink the part alone reaches 102.0 °C (θJA 62 °C/W).');
    expect(res(r, 'thetaSAMax').display).toBe('82.4 °C/W · or none at all');
    // no heatsink can reach the rating, but the part alone could: say so
    const n = run({ ...SINK, thetaJC: 100, thetaSA: 1, p: 1, tjMax: 125 });
    expect(n.warnings[0]).toMatch(/no heatsink can bring it to the rating: even θSA → 0 leaves 141\.6 °C\. .* Without any heatsink the part alone reaches 102\.0 °C \(θJA 62 °C\/W\)\. A heatsink should not make the part hotter/);
  });
  it('review: a huge eq.-5 θSA is not quoted in the no-heatsink note', () => {
    const r = run({ ...SINK, solveFor: 'thetaSA', p: 1e-9, tj: 125 });
    expect(r.notes.some((x) => x.includes('Any heatsink would also do.'))).toBe(true);
    expect(r.notes.join(' ')).not.toMatch(/e\+/);
  });
  it('MARGINAL within 10 °C, in analysis and for a target near the rating', () => {
    const r = run({ ta: 60 }); // 119.6 °C
    expect(r.status?.text).toBe('MARGINAL');
    expect(r.warnings[0]).toMatch(/^Only 5\.4 °C of margin/);
    const t = run({ solveFor: 'p', tj: 120 });
    expect(t.status?.text).toBe('MARGINAL');
    expect(t.warnings[0]).toMatch(/^The target \(120\.0 °C\) leaves only 5\.0 °C/);
    expect(run({ solveFor: 'p', tj: 130 }).warnings[0]).toMatch(/^The target junction temperature \(130\.0 °C\) is above the 125\.0 °C rating/);
  });
  it('NO HEATSINK NEEDED: the part alone meets the target (one rule, with or without the board path)', () => {
    for (const board of [false, true]) {
      const r = run({ ...SINK, solveFor: 'thetaSA', thetaJA: 62, p: 1, tj: 125, board });
      expect(r.ok).toBe(true);
      expect(r.status?.text).toBe('NO HEATSINK NEEDED');
      expect(res(r, 'thetaSA').display).toBe('—');
      expect(res(r, 'thetaSA').value).toBeNull();
      expect(val(r, 'tj')).toBeCloseTo(102, 9);
    }
    const z = run({ ...SINK, solveFor: 'thetaSA', p: 0, tj: 100 });
    expect(z.status?.text).toBe('NO HEATSINK NEEDED');
    expect(val(z, 'tj')).toBe(40);
  });
  it('almost no heatsink: required θSA beyond the field maximum is an answer, not a range error (review pitfall)', async () => {
    // board alone 0.01 °C over the target: θSA would be enormous
    const st = { ...def.defaults(), ...SINK, solveFor: 'thetaSA', board: true, thetaJA: 62, p: 1, ta: 40, tj: 101.99 } as JhState;
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    expect(r.status?.text).toBe('NO HEATSINK NEEDED');
    expect(r.warnings[0]).toMatch(/^Almost no heatsink is needed/);
  });
  it('NOT LIMITING when the answer lies beyond the input range', () => {
    const p = run({ solveFor: 'p', thetaJA: 1e-3, tj: 200, tjMax: 300 });
    expect(p.status?.text).toBe('NOT LIMITING');
    expect(res(p, 'p').display).toBe('> 100 kW');
    const a = run({ solveFor: 'ta', p: 0, tj: 600, tjMax: 1000 });
    expect(a.status?.text).toBe('NOT LIMITING');
    expect(res(a, 'ta').display).toBe('> 500 °C');
    expect(run({ method: 'jt', solveFor: 'tt', p: 0, tj: 2000, tjMax: 1000 }).status?.text).toBe('NOT LIMITING');
  });
  it('a required θSA below the field minimum is reported, never written back', () => {
    const st = { ...def.defaults(), ...SINK, solveFor: 'thetaSA', thetaJC: 0, thetaCS: 0, tim: 'Custom', p: 1000, tj: 40.5, thetaSA: 7 } as JhState;
    const r = runCompute(def, st);
    expect(r.ok).toBe(true);
    expect(res(r, 'thetaSA').display).toBe('5.000e−4 °C/W');
    expect(st.thetaSA).toBe(7);
    expect(r.warnings.some((w) => w.includes('beyond natural-convection'))).toBe(true);
  });
  it('heatsink warnings: forced air, preset θJA on the board path, board carrying most heat, stack worse than θJA, interface share, n > 1, hot heatsink', () => {
    expect(run({ ...SINK, solveFor: 'thetaSA', p: 70, tj: 125, thetaCS: 0.1, tim: 'TO-3, bare, grease' }).warnings.some((w) => w.includes('θSA ≤ 0.1143 °C/W: beyond natural-convection'))).toBe(true);
    const pre = run({ method: 'sink', pkg: 'LM317 TO-220 (KCS), legacy chip', thetaJA: 23.5, thetaJC: 0.1, psiJT: 3, psiJB: 7.8, board: true, thetaSA: 10, p: 5 });
    expect(pre.warnings.some((w) => w.startsWith('The board path uses θJA from the data-sheet preset (23.5 °C/W)') && w.includes('much cooler'))).toBe(true);
    expect(run({ ...SINK, board: true, thetaSA: 100, p: 1 }).warnings.some((w) => w.startsWith('The board carries'))).toBe(true);
    expect(run({ ...SINK, thetaSA: 80, p: 0.5 }).warnings.some((w) => w.startsWith('The heatsink stack (82.6 °C/W per device) is worse'))).toBe(true);
    expect(run({ ...SINK, thetaCS: 3.4, tim: 'TO-220, mica, dry', thetaSA: 2, p: 5 }).warnings.some((w) => w.startsWith('The interface and extra layers take'))).toBe(true);
    const n = run({ ...SINK, n: 3, p: 2, thetaSA: 2 });
    expect(n.notes.some((x) => x.startsWith('3 identical devices share the heatsink'))).toBe(true);
    expect(res(n, 'ts').note).toBeUndefined(); // 52 °C
    expect(res(run({ ...SINK }), 'ts').note).toBe('burn hazard to touch'); // 90 °C
  });
  it('the board path splits the heat and lowers T_J; with θJA → ∞ it tends to the series stack', () => {
    const on = run({ ...SINK, board: true, p: 2 });
    const off = run({ ...SINK, board: false, p: 2 });
    expect(val(on, 'tj')).toBeLessThan(val(off, 'tj'));
    expect(val(on, 'shareSink') + val(on, 'shareBoard')).toBeCloseTo(1, 12);
    expect(val(on, 'shareSink')).toBeCloseTo(62 / (62 + 7.6), 12);
    expect(val(run({ ...SINK, board: true, thetaJA: 1e4, p: 2 }), 'tj')).toBeCloseTo(val(off, 'tj'), 1);
  });
});

describe('Junction & heatsink — physics sanity', () => {
  it('T_J rises with power, θSA, θCS and devices; the θSA → 0 floor is θJC + θCS', () => {
    let last = -Infinity;
    for (const p of [0, 1, 5, 20]) {
      const t = val(run({ ...SINK, p }), 'tj');
      expect(t).toBeGreaterThan(last);
      last = t;
    }
    expect(val(run({ ...SINK, thetaSA: 2 }), 'tj')).toBeLessThan(val(run({ ...SINK, thetaSA: 4 }), 'tj'));
    expect(val(run({ ...SINK, n: 2 }), 'tj')).toBeGreaterThan(val(run({ ...SINK, n: 1 }), 'tj'));
    expect(val(run({ ...SINK, thetaSA: 1e-3 }), 'tj')).toBeCloseTo(40 + 10 * 2.6, 1);
    expect(run({ ...SINK }).graphs.find((g) => g.id === 'tj-vs-thetasa')!.subtitle).toBe('θSA → 0: T_J = 66.0 °C');
  });
  it('zero power: the junction sits at the reference temperature', () => {
    expect(val(run({ p: 0 }), 'tj')).toBe(50);
    expect(val(run({ method: 'jb', p: 0, tb: 33 }), 'tj')).toBe(33);
  });
  it('the stack table adds up to the total rise and is not row-toned', () => {
    const r = run({ ...SINK, layers: [{ name: 'pad', theta: 0.4 }], n: 2 });
    const t = r.tables[0];
    expect(t.rowTones).toBeUndefined();
    const sum = t.rows.reduce((a, x) => a + ((x.dT as number) ?? 0), 0);
    expect(sum).toBeCloseTo(val(r, 'tj') - 40, 9);
    expect(t.rows.map((x) => x.node)).toEqual(['Junction', 'Case', 'Into pad', 'Heatsink', 'Ambient']);
  });
});

describe('Junction & heatsink — presets and mode switches', () => {
  const allFields = (fs: FieldSpec[]): FieldSpec[] => fs.flatMap((f) => (f.kind === 'section' || f.kind === 'group' ? allFields(f.fields) : [f]));
  const sel = (k: string) => allFields(def.fields).find((f) => f.kind === 'select' && f.key === k) as Extract<FieldSpec, { kind: 'select' }>;
  it('data-sheet presets match the TI tables and switch the board path off', () => {
    expect(PACKAGES['LM317 SOT-223 (DCY), new chip']).toEqual({ ja: 59.6, jc: 39.3, jt: 1.8, jb: 8.3, tjMax: 125 });
    expect(PACKAGES['LM358 SOIC-8 (D)']).toEqual({ ja: 124.7, jc: 66.9, jt: 19.2, jb: 67.2, tjMax: 150 });
    expect(PACKAGES['TLV755P SOT-23-5 (DBV), TI EVM']).toEqual({ ja: 100.8, jc: 118.4, jt: 23.3, jb: 67.8, tjMax: 125 });
    const s = { ...def.defaults(), method: 'sink', board: true } as JhState;
    s.pkg = 'LM317 TO-263 (KTT), legacy chip';
    sel('pkg').apply!(s.pkg, s, s);
    expect([s.thetaJA, s.thetaJC, s.psiJT, s.psiJB, s.tjMax, s.board]).toEqual([38.0, 1.1, 6.9, 17.9, 125, false]);
    s.thetaJC = 2;
    def.sync!(s);
    expect(s.pkg).toBe('Custom');
  });
  it('interface presets are AN1040 Table 1 values; editing θCS switches to Custom', () => {
    expect([INTERFACES['TO-220, mica + grease'], INTERFACES['TO-3, mica + grease'], INTERFACES['TO-126, mica, dry']]).toEqual([1.6, 0.36, 4.3]);
    const s = { ...def.defaults(), tim: 'TO-3, bare, dry' } as JhState;
    sel('tim').apply!(s.tim, s, s);
    expect(s.thetaCS).toBe(0.5);
    s.thetaCS = 0.7;
    def.sync!(s);
    expect(s.tim).toBe('Custom');
  });
  it('a method switch keeps the unknown when still offered, else goes back to analysis', () => {
    const s = { ...def.defaults(), solveFor: 'p' } as JhState;
    s.method = 'sink';
    sel('method').apply!('sink', s, s);
    expect(s.solveFor).toBe('p');
    s.method = 'jt';
    sel('method').apply!('jt', s, s);
    expect(s.solveFor).toBe('tj');
  });
  it('load() repairs a solve-for the method does not offer and truncates the layer list', () => {
    const s = def.load!({ method: 'jb', solveFor: 'thetaSA', layers: Array.from({ length: 9 }, () => ({ name: 'x', theta: 1 })) });
    expect(s.solveFor).toBe('tj');
    expect(s.layers.length).toBe(6);
  });
  it('an absurdly hot analysed T_J is reported, not refused by the range guard', () => {
    const st = { ...def.defaults(), ...SINK, p: 1e5, n: 100, thetaSA: 1e4, thetaJC: 1e4 } as JhState;
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    expect(r.status?.text).toBe('TOO HOT');
  });
});

describe('Junction & heatsink — examples', () => {
  it('first example equals the defaults', () => {
    expect({ ...def.defaults(), ...def.examples![0].state }).toEqual(def.defaults());
  });
  for (const e of def.examples!) {
    it(`example computes: ${e.label}`, () => {
      const r = runCompute(def, normalizeState(def, structuredClone(e.state)));
      if (e.id === 'no-solution') {
        // deliberately shows the error (spec example 12)
        expect(r.error).toBe('Even an ideal heatsink (θSA = 0) leaves the junction at 196.0 °C, above the target junction temperature (125.0 °C).');
        return;
      }
      expect(r.ok, r.error).toBe(true);
      expect(r.graphs.length).toBeGreaterThan(0);
    });
  }
  it('example values: TO-3 141.5 °C (25 W × (1.5 + 0.36 + 2) + 45), ΨJB 83.3 °C, board path below the series stack', () => {
    const ex = (id: string) => def.compute({ ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state } as JhState);
    expect(val(ex('to3-analysis'), 'tj')).toBeCloseTo(141.5, 9);
    expect(val(ex('lm317-psi-board'), 'tj')).toBeCloseTo(83.3, 9);
    const b = ex('board-path');
    expect(val(b, 'tj')).toBeCloseTo(60 + 4 * ((45 * 21.6) / (45 + 21.6)), 9);
    expect(b.warnings.some((w) => w.startsWith('The board path uses θJA from the data-sheet preset'))).toBe(false);
  });
});

// ── fuzz through runCompute: random states over every field’s range and every option
function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}
function randomState(rnd: () => number): JhState {
  const st = def.defaults() as any;
  const pick = (fs: FieldSpec[]) => {
    for (const f of fs) {
      if (f.kind === 'section' || f.kind === 'group') pick(f.fields);
      else if (f.kind === 'select') {
        const o = f.options[Math.floor(rnd() * f.options.length)];
        st[f.key] = typeof o === 'string' ? o : o.value;
        f.apply?.(st[f.key], st, st);
      } else if (f.kind === 'toggle') st[f.key] = rnd() < 0.5;
      else if (f.kind === 'number') {
        const lo = f.min!;
        const hi = f.max!;
        let v: number;
        if (lo > 0) v = lo * (hi / lo) ** rnd();
        else if (lo === 0) v = rnd() < 0.05 ? 0 : hi * 1e-7 * 1e7 ** rnd();
        else v = rnd() < 0.7 ? -40 + 200 * rnd() : lo + (hi - lo) * rnd() ** 3;
        if (f.integer) v = Math.round(v);
        st[f.key] = v;
      }
    }
  };
  pick(def.fields);
  st.layers = Array.from({ length: Math.floor(rnd() * 7) }, (_, i) => ({ name: `L${i}`, theta: rnd() < 0.1 ? 0 : 1000 * 1e-6 * 1e6 ** rnd() }));
  const opts = SOLVES[st.method as JhState['method']];
  st.solveFor = opts[Math.floor(rnd() * opts.length)];
  if (rnd() < 0.5) st.tj = (st.method === 'jt' ? st.tt : st.method === 'jb' ? st.tb : st.ta) + 200 * rnd();
  return st;
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('Junction & heatsink — fuzz (runCompute)', () => {
  it('400 random states: no throw, finite values, clean text, errors explained, solved values in range, recompute stable', () => {
    const rnd = rng(7);
    let ok = 0;
    for (let k = 0; k < 400; k++) {
      const st = normalizeState(def, randomState(rnd)) as JhState;
      const snap = JSON.stringify(st);
      const r = runCompute(def, st);
      expect(r.error ?? '', snap).not.toMatch(/is outside the range this input accepts|could not be calculated/);
      if (!r.ok) {
        expect(r.error, snap).toBeTruthy();
        expect(r.errorDetail?.length, snap).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), `${x.key} ${snap}`).toBe(true);
        expect(x.display, `${x.key} ${snap}`).not.toMatch(BAD);
        if (x.solved && typeof x.value === 'number') {
          const f = findField(def.fields, x.key)?.field as { min?: number; max?: number } | undefined;
          if (f?.min != null) expect(x.value).toBeGreaterThanOrEqual(f.min - 1e-9 * Math.abs(x.value));
          if (f?.max != null) expect(x.value).toBeLessThanOrEqual(f.max + 1e-9 * Math.abs(x.value));
        }
      }
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w, snap).not.toMatch(BAD);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const v of [...s.x, ...s.y]) expect(Number.isFinite(v), `${g.id} ${snap}`).toBe(true);
      const again = runCompute(def, st);
      expect(again.results.map((x) => x.display)).toEqual(r.results.map((x) => x.display));
    }
    expect(ok).toBeGreaterThan(200);
  });
  it('valid analysis inputs are never refused', () => {
    const rnd = rng(11);
    for (let k = 0; k < 300; k++) {
      const st = randomState(rnd);
      st.solveFor = 'tj';
      const r = runCompute(def, normalizeState(def, st));
      expect(r.ok, `${r.error} ${JSON.stringify(st)}`).toBe(true);
    }
  });
});
