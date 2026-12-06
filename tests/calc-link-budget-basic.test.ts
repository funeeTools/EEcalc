import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { type BasicLinkState, def } from '@/calculators/link-budget/versions/basic/def';
import { distanceForLoss, fspl, frequencyForLoss } from '@/calculators/link-budget/versions/basic/model';

const run = (p: Partial<BasicLinkState>) => def.compute({ ...def.defaults(), ...p } as BasicLinkState);
const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const BAD = /NaN|undefined|Infinity|\[object/;

describe('link budget (Basic) — published values', () => {
  it('ITU-R P.525-4 eq. (4): 32.45 + 20 log f[MHz] + 20 log d[km]', () => {
    const r = run(def.examples!.find((e) => e.id === 'itu')!.state);
    expect(res(r, 'lfs')).toBeCloseTo(92.45, 2);
    for (const [fMHz, dkm] of [[100, 10], [2450, 0.1], [12e3, 35786], [868, 10]]) expect(fspl(dkm * 1e3, fMHz * 1e6)).toBeCloseTo(32.4478 + 20 * Math.log10(fMHz) + 20 * Math.log10(dkm), 3);
  });
  it('loss per doubling of distance is 20 log 2 = 6.02 dB; 0 dB at d = λ/4π', () => {
    expect(fspl(200, 1e9) - fspl(100, 1e9)).toBeCloseTo(6.0206, 4);
    expect(fspl(299792458 / 1e9 / (4 * Math.PI), 1e9)).toBeCloseTo(0, 10);
  });
});

describe('link budget (Basic) — independent Python reference (py/lb_ref.py)', () => {
  it('defaults: 80.23 dB, P_r, margin and the range at 15 dB', () => {
    const r = run({});
    expect(res(r, 'lfs')).toBeCloseTo(80.23, 2);
    expect(res(r, 'pr')).toBeCloseTo(20 + 2 + 2 - 2 - fspl(100, 2.45e9), 12);
    expect(res(r, 'margin')).toBeCloseTo(-82 * -1 + 20 + 2 + 2 - 2 - fspl(100, 2.45e9), 12);
    expect(res(r, 'range')).toBeCloseTo(distanceForLoss(20 + 2 + 2 - 2 + 82 - 15, 2.45e9), 6);
    // field strength from EIRP 22 dBm at 100 m: √(30·P_W)/d
    expect(res(r, 'eField')).toBeCloseTo(Math.sqrt(30 * 10 ** ((22 - 30) / 10)) / 100 * Math.sqrt((1.25663706212e-6 * 299792458) / (120 * Math.PI)), 8);
  });
});

describe('link budget (Basic) — solve round trips', () => {
  it('distance and frequency from the loss, including the field limits', () => {
    for (const [d, f] of [[100, 2.45e9], [3.2e7, 12e9], [0.37, 5.8e9], [1e-6, 1e15], [1e13, 1]]) {
      const L = fspl(d, f);
      const rd = run({ solveFor: 'd', lfs: L, f, d: 1 });
      expect(rd.ok, rd.error).toBe(true);
      expect(res(rd, 'd') / d).toBeCloseTo(1, 9);
      const rf = run({ solveFor: 'f', lfs: L, d, f: 1e9 });
      expect(rf.ok, rf.error).toBe(true);
      expect(res(rf, 'f') / f).toBeCloseTo(1, 9);
    }
    expect(frequencyForLoss(fspl(500, 3e9), 500) / 3e9).toBeCloseTo(1, 12);
  });
});

describe('link budget (Basic) — errors (style guide §5b)', () => {
  const cases: [Partial<BasicLinkState>, string][] = [
    [{ pt: NaN }, 'Tx power is not a number.'],
    [{ d: 0 }, 'Distance must be more than 0.'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ dAnt: -1 }, 'Antenna size cannot be negative.'],
    [{ lo: -1 }, 'Other losses cannot be negative.'],
    [{ mReq: -1 }, 'Required margin cannot be negative.'],
    [{ solveFor: 'd', lfs: 450, f: 1 }, 'A path loss of 450.00 dB at 1 Hz would need a distance of 7.544 × 10²⁹ m, outside the range this calculator accepts (1 µm to 10¹³ m).'],
    [{ solveFor: 'd', lfs: -300 }, 'A path loss of −300.00 dB at 2.45 GHz would need a distance of 9.737 × 10⁻¹⁸ m, outside the range this calculator accepts (1 µm to 10¹³ m).'],
    [{ solveFor: 'f', lfs: 450 }, 'A path loss of 450.00 dB over 100 m would need a frequency of 7.544 × 10²⁷ Hz, outside the range this calculator accepts (1 Hz to 1 PHz).'],
    [{ solveFor: 'f', lfs: -300 }, 'A path loss of −300.00 dB over 100 m would need a frequency of 2.386 × 10⁻¹⁰ Hz, outside the range this calculator accepts (1 Hz to 1 PHz).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('link budget (Basic) — warnings and status', () => {
  it('near field, far-field distance, link does not close, closes only in the near field, low margin', () => {
    const w = (p: Partial<BasicLinkState>) => run(p).warnings.join(' | ');
    expect(w({ d: 0.005 })).toMatch(/at or below 0 dB/);
    expect(run({ d: 0.005 }).status?.text).toBe('NEAR FIELD');
    expect(w({ d: 0.5 })).toMatch(/under 10 wavelengths/);
    expect(w({ d: 1, dAnt: 0.5, dAntUnit: 'm' })).toMatch(/inside the far-field distance/);
    expect(w({ d: 5000 })).toMatch(/does not close.* would close at/);
    expect(w({ d: 5000, pt: -100 })).toMatch(/cannot close in the far field/);
    expect(w({ d: 0.3, pt: -45, pmin: -80, mReq: 0 })).toMatch(/closes only inside the near field/);
    expect(w({ d: 400 })).toMatch(/below the required 15\.00 dB/);
    expect(run({}).status?.text).toBe('LINK OK');
    expect(run({ d: 400 }).status?.text).toBe('LOW MARGIN');
    expect(run({ d: 5000 }).status?.text).toBe('NO LINK');
    expect(run({ d: 5000, pt: -100 }).results.find((x) => x.key === 'range')!.display).toBe('no far-field link');
  });
});

describe('link budget (Basic) — regressions carried over from the old free-space page', () => {
  it('the path-loss field range holds every analysis result (−267.5 … 412.4 dB)', () => {
    expect(fspl(1e-6, 1)).toBeCloseTo(-267.55, 1);
    expect(fspl(1e13, 1e15)).toBeCloseTo(412.45, 1);
    expect(runCompute(def, { ...def.defaults(), d: 1e-6, f: 1 }).ok).toBe(true);
    expect(runCompute(def, { ...def.defaults(), d: 1e13, f: 1e15 }).ok).toBe(true);
  });
  it('LoRa 868 MHz example: free-space range at 20 dB margin 142.59 km (old page’s independent Python value)', () => {
    expect(res(run(def.examples!.find((e) => e.id === 'lora')!.state), 'range') / 1e3).toBeCloseTo(142.59, 2);
  });
});

describe('link budget (Basic) — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, { ...def.defaults(), ...ex.state }).ok, ex.id).toBe(true);
  });
  it('300 random states through runCompute: no throw, finite values, clean text, analysis never refused', () => {
    let x = 31;
    const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    let ok = 0;
    for (let i = 0; i < 300; i++) {
      const s: any = { ...def.defaults(), solveFor: ['lfs', 'd', 'f'][i % 3], lfs: -300 + 750 * rnd(), d: lu(1e-6, 1e13), f: lu(1, 1e15), dAnt: rnd() < 0.5 ? 0 : lu(1e-3, 1e4), link: rnd() < 0.7, pt: -200 + 320 * rnd(), gt: -100 + 200 * rnd(), gr: -100 + 200 * rnd(), lo: 300 * rnd() ** 3, pmin: -250 + 350 * rnd(), mReq: 200 * rnd() ** 3 };
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (!r.ok) {
        expect(s.solveFor).not.toBe('lfs');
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
      expect(r.graphs.flatMap((g) => (g.series ?? []).filter((se) => se.y.some((y) => !Number.isFinite(y))).map((se) => se.label))).toEqual([]);
      const again = runCompute(def, { ...s });
      expect(again.ok).toBe(true);
      expect(res(again, 'lfs')).toBeCloseTo(res(r, 'lfs'), 9);
    }
    expect(ok).toBeGreaterThan(150);
  });
});
