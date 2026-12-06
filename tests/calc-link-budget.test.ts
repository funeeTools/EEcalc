import { describe, expect, it } from 'vitest';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { def, type LinkState } from '@/calculators/link-budget/def';
import { crossover, fspl, pathDistance, pathLoss, radioHorizon, thermalNoiseDbm } from '@/calculators/link-budget/model';

const run = (p: Partial<LinkState>) => def.compute({ ...def.defaults(), ...p } as LinkState);
const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const BAD = /NaN|undefined|Infinity|\[object/;

describe('link budget — published values', () => {
  it('ITU-R P.525-4: free-space loss 32.45 + 20 log f[MHz] + 20 log d[km] → 92.45 dB at 1 GHz over 1 km', () => {
    expect(fspl(1000, 1e9)).toBeCloseTo(92.448, 3);
    expect(res(run({ d: 1000, f: 1e9 }), 'lPath')).toBeCloseTo(92.45, 2);
    // GEO slant range at 12 GHz: the familiar 205.1 dB
    expect(fspl(35786e3, 12e9)).toBeCloseTo(205.1, 1);
  });

  it('thermal noise kT₀ = −174 dBm/Hz at 290 K (k exact, SI 2019)', () => {
    expect(thermalNoiseDbm(1)).toBeCloseTo(-173.975, 3);
    expect(thermalNoiseDbm(20e6)).toBeCloseTo(-100.965, 3);
  });

  it('radio horizon at k = 4/3: about 4.12(√h_t + √h_r) km', () => {
    expect(radioHorizon(50, 1.5) / 1e3).toBeCloseTo(4.122 * (Math.sqrt(50) + Math.sqrt(1.5)), 1);
  });
});

describe('link budget — independent Python reference (py/lb_ref.py)', () => {
  it('defaults and the 900 MHz plane-earth example', () => {
    const d = run({});
    expect(res(d, 'margin')).toBeCloseTo(23.248707575650712, 10);
    expect(res(d, 'pr')).toBeCloseTo(-61.71617966193759, 10);
    expect(res(d, 'snr')).toBeCloseTo(33.24870757565071, 10);
    const pe = run(def.examples!.find((e) => e.id === 'pe-900')!.state);
    expect(res(pe, 'margin')).toBeCloseTo(35.4661125054223, 10);
    expect(res(pe, 'lPath')).toBeCloseTo(122.498774732166, 10);
    expect(res(pe, 'dHorizon')).toBeCloseTo(34193.77943233586, 6);
  });
});

describe('link budget — solve round trips', () => {
  for (const model of ['fs', 'logd', 'pe'] as const) {
    it(`${model}: range, Tx power, Tx gain and Rx gain for the required margin`, () => {
      // a closing link for each law (plane earth: beyond the 1.26 km crossover at 100 MHz)
      const base: Partial<LinkState> = model === 'pe' ? { model, d: 7300, f: 100e6, ht: 30, hr: 10 } : { model, d: 7300, n: 2.6, d0: 150, f: 900e6 };
      const a = run(base);
      const m0 = res(a, 'margin');
      for (const k of ['d', 'pt', 'gt', 'gr'] as const) {
        const target = { ...base, mReq: m0 };
        const r = run({ ...target, solveFor: k, [k]: k === 'd' ? 50 : 0 });
        expect(r.ok, `${k}: ${r.error}`).toBe(true);
        const want = k === 'd' ? 7300 : (def.defaults() as any)[k];
        expect(Math.abs(res(r, k) - want) / Math.abs(want)).toBeLessThan(1e-9);
        expect(res(r, 'margin')).toBeCloseTo(m0, 9);
      }
    });
  }

  it('path laws are continuous and exactly invertible', () => {
    const p = { model: 'pe' as const, f: 900e6, n: 3, d0: 100, ht: 50, hr: 1.5 };
    const dc = crossover(50, 1.5, 900e6);
    expect(pathLoss(dc * (1 + 1e-12), p) - pathLoss(dc * (1 - 1e-12), p)).toBeLessThan(1e-9);
    for (const m of ['fs', 'logd', 'pe'] as const) for (const d of [1, 120, 3e3, 4e5]) expect(pathDistance(pathLoss(d, { ...p, model: m }), { ...p, model: m }) / d).toBeCloseTo(1, 10);
    // slopes: 20 dB/decade free space, 10n beyond d₀, 40 dB/decade beyond the crossover
    expect(pathLoss(1e5, { ...p, model: 'logd' }) - pathLoss(1e4, { ...p, model: 'logd' })).toBeCloseTo(30, 9);
    expect(pathLoss(1e6, p) - pathLoss(1e5, p)).toBeCloseTo(40, 9);
  });
});

describe('link budget — errors (style guide §5b)', () => {
  const cases: [Partial<LinkState>, string][] = [
    [{ pt: NaN }, 'Tx power is not a number.'],
    [{ f: 0 }, 'Frequency must be more than 0.'],
    [{ d: 0 }, 'Distance must be more than 0.'],
    [{ B: 0 }, 'Noise bandwidth must be more than 0.'],
    [{ model: 'logd', d0: 0 }, 'Reference distance must be more than 0.'],
    [{ model: 'logd', n: 0 }, 'Path-loss exponent must be more than 0.'],
    [{ model: 'pe', ht: 0 }, 'Both antenna heights must be more than 0.'],
    [{ ltx: -1 }, 'Tx cable loss cannot be negative.'],
    [{ nf: -1 }, 'Noise figure cannot be negative.'],
    [{ mReq: -1 }, 'Required margin cannot be negative.'],
    [{ model: 'xx' as any }, 'Choose a path-loss model.'],
    [{ solveFor: 'd', pt: -150, gt: -60, gr: -60 }, 'The link does not reach the required margin (10.00 dB) even at 1 mm: the budget leaves only −198.54 dB for the path.'],
    [{ solveFor: 'd', pt: 100, gt: 80, gr: 80, f: 1e3, B: 1e-3, snrReq: -60, nf: 0, latm: 0, ltx: 0, lrx: 0, mReq: 0 }, 'The margin stays above the required 0.00 dB beyond 1 million km.'],
    [{ solveFor: 'pt', d: 1e9 }, 'The required margin (10.00 dB) would need a Tx power of 120.73 dBm, outside the range this calculator accepts (−150 to 100 dBm).'],
    [{ solveFor: 'gt', d: 1e9 }, 'The required margin (10.00 dB) would need a Tx antenna gain of 114.73 dBi, outside the range this calculator accepts (−60 to 80 dBi).'],
    [{ solveFor: 'gr', d: 1e-3 }, 'The required margin (10.00 dB) would need an Rx antenna gain of −125.27 dBi, outside the range this calculator accepts (−60 to 80 dBi).'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('link budget — warnings, status and physics', () => {
  it('each warning fires', () => {
    const w = (p: Partial<LinkState>) => run(p).warnings.join(' | ');
    expect(w({ d: 0.5 })).toMatch(/under 10 wavelengths/);
    expect(w({ model: 'logd', d: 50 })).toMatch(/inside the reference distance/);
    expect(w({ model: 'logd', d0: 0.5, d: 2000 })).toMatch(/reference distance d₀ .* under 10 wavelengths/);
    expect(w({ model: 'pe', d: 1000, ht: 30, hr: 10, f: 2.44e9 })).toMatch(/inside the last two-ray peak/);
    expect(w({ model: 'pe', d: 20e3, ht: 30, hr: 10, f: 2.44e9 })).toMatch(/between the last two-ray peak .* and the crossover/);
    expect(w({ model: 'pe', d: 100, ht: 30, hr: 10, f: 100e6 })).toMatch(/not much larger than the antenna heights/);
    expect(w({ model: 'pe', d: 60e3, ht: 30, hr: 10 })).toMatch(/beyond the radio horizon/);
    expect(w(def.examples!.find((e) => e.id === 'pe-900')!.state)).toMatch(/range at the required margin .* is beyond the radio horizon/);
    expect(w({ d: 100e3 })).toMatch(/does not close/);
    expect(w({ d: 15e3 })).toMatch(/below the required 10\.00 dB/);
  });

  it('status: LINK OK / LOW MARGIN / NO LINK in analysis only', () => {
    expect(run({}).status?.text).toBe('LINK OK');
    expect(run({ d: 15e3 }).status?.text).toBe('LOW MARGIN');
    expect(run({ d: 100e3 }).status?.text).toBe('NO LINK');
    expect(run({ solveFor: 'd' }).status).toBeUndefined();
  });

  it('received power falls with distance for every law; range at the required margin gives exactly that margin', () => {
    for (const model of ['fs', 'logd', 'pe'] as const) {
      const pr = [10, 100, 1e3, 1e4, 1e5].map((d) => res(run({ model, d }), 'pr'));
      for (let i = 1; i < pr.length; i++) expect(pr[i]).toBeLessThan(pr[i - 1]);
      const dmax = res(run({ model }), 'range');
      expect(res(run({ model, d: dmax }), 'margin')).toBeCloseTo(10, 9);
    }
  });

  it('the waterfall ends on the margin and its levels add up', () => {
    const t = run({ lbody: 3 }).tables[0];
    const last = t.rows[t.rows.length - 1];
    expect(last.item).toBe('Link margin');
    expect(last.change).toBeCloseTo(res(run({ lbody: 3 }), 'margin'), 9);
    expect(t.rows.some((r) => r.item === 'Body / hand')).toBe(true);
  });
});

describe('link budget — review fixes (2026-12-05)', () => {
  it('NEAR FIELD status closer than one wavelength (10 mm at 2.44 GHz)', () => {
    expect(run({ d: 0.01 }).status?.text).toBe('NEAR FIELD');
    expect(run({ d: 0.2 }).status?.text).toBe('LINK OK');
  });
  it('a path-law switch that makes the solve impossible returns to the analysis', () => {
    const sel = (def.fields.flatMap((f: any) => f.fields ?? []) as any[]).find((f) => f.key === 'model');
    const st: any = { ...def.defaults(), ...def.examples!.find((e) => e.id === 'geo-ku')!.state };
    st.model = 'logd';
    sel.apply('logd', st, st);
    expect(st.solveFor).toBe('margin');
    expect(runCompute(def, st).ok).toBe(true);
    const ok: any = { ...def.defaults(), solveFor: 'd' };
    ok.model = 'logd';
    sel.apply('logd', ok, ok);
    expect(ok.solveFor).toBe('d');
  });
  it('one horizon warning when the solved range is beyond the horizon', () => {
    const r = run({ solveFor: 'd', model: 'pe', ht: 5, hr: 2, f: 100e6, mReq: 0, pt: 60 });
    expect(r.warnings.filter((w) => /radio horizon/.test(w)).length).toBe(1);
  });
});

describe('link budget — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(runCompute(def, { ...def.defaults(), ...ex.state }).ok, ex.id).toBe(true);
  });

  it('320 random states through runCompute: no throw, finite values, clean text, analysis never refused', () => {
    let x = 777;
    const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const s: any = {
        ...def.defaults(),
        solveFor: pick(['margin', 'margin', 'd', 'pt', 'gt', 'gr']),
        model: pick(['fs', 'logd', 'pe']),
        pt: -150 + 250 * rnd(), ltx: 100 * rnd() ** 3, gt: -60 + 140 * rnd(), gr: -60 + 140 * rnd(), lrx: 100 * rnd() ** 3,
        f: lu(1e3, 3e12), d: lu(1e-3, 1e9), n: 1 + 7 * rnd(), d0: lu(1e-3, 1e6), ht: lu(0.01, 1e4), hr: lu(0.01, 1e4),
        lpol: 60 * rnd() ** 3, lbody: 60 * rnd() ** 3, latm: 300 * rnd() ** 4, lo: 300 * rnd() ** 4,
        nf: 60 * rnd() ** 2, B: lu(1e-3, 1e11), snrReq: -60 + 160 * rnd(), mReq: 200 * rnd() ** 3,
      };
      let r!: CalcReport;
      expect(() => (r = runCompute(def, s))).not.toThrow();
      if (!r.ok) {
        expect(s.solveFor).not.toBe('margin');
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
      const badY = r.graphs.flatMap((g) => (g.series ?? []).filter((se) => se.y.some((y) => !Number.isFinite(y))).map((se) => `${g.id}/${se.label}`));
      expect(badY).toEqual([]);
      expect(r.tables.flatMap((t) => (t.display ?? []).flatMap((row) => Object.values(row).filter((v) => BAD.test(v))))).toEqual([]);
      const again = runCompute(def, { ...s });
      expect(again.ok).toBe(true);
      expect(res(again, 'margin')).toBeCloseTo(res(r, 'margin'), 9);
    }
    expect(ok).toBeGreaterThan(120);
  });
});
