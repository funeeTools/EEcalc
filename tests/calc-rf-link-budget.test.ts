import { describe, expect, it } from 'vitest';
import { def } from '@/calculators/rf-link-budget/def';
import { KT0_DBM_HZ, crossover, pathLoss, planeEarthDb } from '@/calculators/rf-link-budget/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Record<string, unknown>) => def.compute({ ...def.defaults(), ...p } as any);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;

describe('RF link budget — sources', () => {
  it('ITU-R P.525-4: free-space loss 32.45 + 20 log f(MHz) + 20 log d(km); kT₀ = −173.98 dBm/Hz', () => {
    const p = { model: 'fs' as const, f: 2440e6, n: 2, d0: 1, ht: 1, hr: 1 };
    expect(pathLoss(2000, p)).toBeCloseTo(32.4478 + 20 * Math.log10(2440) + 20 * Math.log10(2), 3);
    expect(KT0_DBM_HZ).toBeCloseTo(-173.975, 3);
  });

  it('Rappaport eq. 4.52 plane earth: 40 log d − 20 log(h_t h_r), equal to free space at 4π h_t h_r / λ', () => {
    expect(planeEarthDb(10e3, 30, 1.5)).toBeCloseTo(40 * 4 - 20 * Math.log10(45), 9); // 126.94 dB
    const p = { model: 'tworay' as const, f: 900e6, n: 2, d0: 1, ht: 50, hr: 1.5 };
    const dc = crossover(900e6, 50, 1.5);
    expect(pathLoss(dc * 0.999999, p)).toBeCloseTo(pathLoss(dc * 1.000001, p), 3);
  });

  it('Rappaport eq. 4.68 log-distance: L(d₀) + 10 n log(d/d₀), free space below d₀', () => {
    const p = { model: 'logd' as const, f: 868e6, n: 3.5, d0: 100, ht: 1, hr: 1 };
    const fs = (d: number) => pathLoss(d, { ...p, model: 'fs' });
    expect(pathLoss(1000, p)).toBeCloseTo(fs(100) + 35, 9);
    expect(pathLoss(50, p)).toBeCloseTo(fs(50), 9);
  });

  it('matches an independent Python budget (defaults, LoRa range, plane earth)', () => {
    const r = run({});
    // values from the builder's Python reference (scratchpad R3/py/lb_ref.py)
    expect(res(r, 'pl')).toBeCloseTo(106.216180, 5);
    expect(res(r, 'pr')).toBeCloseTo(-61.716180, 5);
    expect(res(r, 'noise')).toBeCloseTo(-94.964887, 5);
    expect(res(r, 'margin')).toBeCloseTo(23.248708, 5);
    expect(res(run(ex('lora-urban')), 'd')).toBeCloseTo(12252.536, 2);
    expect(res(run(ex('plane-earth')), 'margin')).toBeCloseTo(35.466113, 5);
    expect(r.status?.text).toBe('LINK OK');
  });
});

describe('RF link budget — solve round trips', () => {
  for (const k of ['d', 'pt', 'gt', 'gr'] as const) {
    it(`solve ${k} for a 12 dB margin and feed it back`, () => {
      for (const model of ['fs', 'logd', 'tworay']) {
        const st = { ...def.defaults(), model, solveFor: k, margin: 12 } as any;
        const r = run(st);
        expect(r.ok, `${model}`).toBe(true);
        const back = run({ ...st, solveFor: 'margin', [k]: res(r, k) });
        expect(Math.abs(res(back, 'margin') - 12)).toBeLessThan(1e-6);
      }
    });
  }
});

describe('RF link budget — errors and warnings', () => {
  it('each failure path has its own message', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ d: 0 }, 'Distance must be more than 0.'],
      [{ f: 0 }, 'Frequency must be more than 0.'],
      [{ bw: 0 }, 'Noise bandwidth must be more than 0.'],
      [{ model: 'logd', d0: 0 }, 'Reference distance must be more than 0.'],
      [{ model: 'tworay', ht: 0 }, 'Both antenna heights must be more than 0.'],
      [{ pt: NaN }, 'Transmit power is not a number.'],
      [{ solveFor: 'd', margin: 400 }, 'Even at 1 mm the link margin would be only 149.3 dB, below the target (400 dB).'],
      [{ solveFor: 'd', margin: -200, pt: 100, gt: 80, gr: 80 }, 'The link keeps more than the target margin (−200 dB) beyond 10⁶ km.'],
      [{ solveFor: 'pt', margin: 300 }, 'The target margin (300 dB) would need a transmit power of 296.8 dBm, outside the range this page accepts (−150 to 100 dBm).'],
      [{ solveFor: 'gr', margin: -300 }, 'The target margin (−300 dB) would need a Rx antenna gain of −309.2 dBi, outside the range this page accepts (−60 to 80 dBi).'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
  });

  it('validity warnings: near field, inside d₀, inside the crossover, beyond the horizon, no link', () => {
    expect(run({ d: 0.2 }).warnings.some((w) => w.includes('far field'))).toBe(true);
    expect(run({ model: 'logd', d: 50 }).warnings.some((w) => w.includes('inside the reference distance'))).toBe(true);
    expect(run({ model: 'tworay', d: 500 }).warnings.some((w) => w.includes('inside the last two-ray peak'))).toBe(true);
    expect(run({ model: 'tworay', d: 200e3 }).warnings.some((w) => w.includes('radio horizon'))).toBe(true);
    const nl = run({ d: 100e3 });
    expect(nl.status?.text).toBe('NO LINK');
    expect(nl.warnings.some((w) => w.includes('does not close'))).toBe(true);
    expect(run({ d: 15e3 }).status?.text).toBe('LOW MARGIN');
  });

  it('physics: margin falls with distance and with NF, rises 1:1 with power and gains', () => {
    const m = (p: Record<string, unknown>) => res(run(p), 'margin');
    expect(m({ d: 4000 })).toBeLessThan(m({ d: 2000 }));
    expect(m({ d: 4000 }) - m({ d: 2000 })).toBeCloseTo(-6.0206, 3);
    expect(m({ model: 'tworay', ht: 10, hr: 2, d: 40e3 }) - m({ model: 'tworay', ht: 10, hr: 2, d: 20e3 })).toBeCloseTo(-12.0412, 3);
    expect(m({ pt: 21 }) - m({})).toBeCloseTo(1, 9);
    expect(m({ nf: 7 }) - m({})).toBeCloseTo(-1, 9);
    expect(m({ bw: 40e6 }) - m({})).toBeCloseTo(-3.0103, 3);
  });
});

describe('RF link budget — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, normalizeState(def, { ...def.defaults(), ...e.state }));
      expect(r.ok, e.id).toBe(true);
      expect(r.tables[0].rows.length).toBeGreaterThan(8);
    }
  });

  it('fuzz: 400 random states never throw, stay finite and in range', () => {
    // targets inside −20…60 dB, as a designer would type them (the box accepts ±10⁴ dB for solved margins)
    const ok = fuzz(def, 400, 9137, (st, rnd) => {
      st.margin = -20 + 80 * rnd();
    });
    expect(ok).toBeGreaterThan(200);
  });

  it('compute stays fast (< 50 ms)', () => {
    const t0 = performance.now();
    for (const e of def.examples!) run(e.state);
    expect((performance.now() - t0) / def.examples!.length).toBeLessThan(50);
  });
});

describe('RF link budget — review regressions (2026-11-29)', () => {
  it('targets are printed rounded, and ◎ from the analysis rounds the margin to 0.01 dB', () => {
    expect(run({ solveFor: 'pt', margin: 300.123456 }).error).toMatch(/^The target margin \(300\.12 dB\)/);
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'pt');
    const st: any = { ...def.defaults(), margin: 23.248707575 };
    f.onSolve(st, st);
    expect([st.solveFor, st.margin]).toEqual(['pt', 23.25]);
  });

  it('two-ray: between the last peak 4h_t·h_r/λ and the crossover the warning says free space over-states the loss', () => {
    const p = { model: 'tworay', ht: 30, hr: 10 };
    const dPeak = (4 * 30 * 10 * 2.44e9) / 299792458;
    const w = run({ ...p, d: dPeak * 1.5 }).warnings;
    expect(w.some((x) => x.includes('up to 6 dB below free space'))).toBe(true);
    expect(w.some((x) => x.includes('oscillates'))).toBe(false);
  });

  it('a maximum range beyond the radio horizon is flagged (plane-earth example: 77 km vs ≈ 34 km)', () => {
    const r = run(ex('plane-earth'));
    expect(res(r, 'dMax')).toBeGreaterThan(70e3);
    expect(r.warnings.some((w) => w.includes('beyond the radio horizon'))).toBe(true);
  });
});

