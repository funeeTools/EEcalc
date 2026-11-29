import { describe, expect, it } from 'vitest';
import { def } from '@/calculators/5g-nr-band-lookup/def';
import { BANDS, CHANNEL_BW, NRB_FR1, NRB_FR2, RASTER, SS_RASTER } from '@/calculators/5g-nr-band-lookup/bands';
import { arfcnToMHz, bandsAt, gscnToMHz, mhzToArfcn, mhzToGscn, n263Gscn, rasterHits, ssHits } from '@/calculators/5g-nr-band-lookup/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { checkReport, res, rng } from './fuzz-gen3';

const run = (p: Record<string, unknown>) => def.compute({ ...def.defaults(), ...p } as any);
const band = (b: string) => BANDS.find((x) => x.band === b)!;

describe('NR band data — rows from TS 38.101-1 / 38.101-2 V20.1.0', () => {
  it('Table 5.2-1 spot rows (FR1 and FR2)', () => {
    expect(band('n1')).toMatchObject({ ul: [1920, 1980], dl: [2110, 2170], duplex: 'FDD' });
    expect(band('n78')).toMatchObject({ ul: [3300, 3800], dl: [3300, 3800], duplex: 'TDD' });
    expect(band('n71')).toMatchObject({ ul: [663, 698], dl: [617, 652] });
    expect(band('n75')).toMatchObject({ ul: null, dl: [1432, 1517], duplex: 'SDL' });
    expect(band('n80')).toMatchObject({ ul: [1710, 1785], dl: null, duplex: 'SUL' });
    expect(band('n257')).toMatchObject({ fr: 'FR2', ul: [26500, 29500], duplex: 'TDD' });
    expect(band('n263')).toMatchObject({ dl: [57000, 71000] });
    expect(BANDS.length).toBe(79);
    expect(band('n77').notes).toContain(12);
  });

  it('Table 5.3.2-1 N_RB, Table 5.3.5-1 bandwidths, Table 5.4.2.3-1 raster, Table 5.4.3.3-1 SS raster', () => {
    expect(NRB_FR1[30]['100']).toBe(273);
    expect(NRB_FR1[15]['20']).toBe(106);
    expect(NRB_FR2[120]['400']).toBe(264);
    expect(NRB_FR2[960]['2000']).toBe(148);
    expect(CHANNEL_BW.n78.find((r) => r.scs === 30)!.bw.map(([b]) => b)).toContain(100);
    expect(RASTER.n78).toEqual([{ raster: 15, ul: [620000, 1, 653333], dl: [620000, 1, 653333] }, { raster: 30, ul: [620000, 2, 653332], dl: [620000, 2, 653332] }]);
    expect(RASTER.n1[0]).toEqual({ raster: 100, ul: [384000, 20, 396000], dl: [422000, 20, 434000] });
    expect(SS_RASTER.n78).toEqual([{ scs: 30, pattern: 'C', ranges: [[7711, 1, 8051]] }]);
    expect(SS_RASTER.n46[0].allowed!.length).toBe(32);
  });
});

describe('NR raster formulas — TS 38.104 §5.4.2.1 and §5.4.3.1', () => {
  it('NR-ARFCN ↔ F_REF at the segment boundaries of Table 5.4.2.1-1', () => {
    expect(arfcnToMHz(0)).toBe(0);
    expect(arfcnToMHz(599999)).toBeCloseTo(2999.995, 9);
    expect(arfcnToMHz(600000)).toBe(3000);
    expect(arfcnToMHz(2016666)).toBeCloseTo(24249.99, 9);
    expect(arfcnToMHz(2016667)).toBeCloseTo(24250.08, 9);
    expect(arfcnToMHz(3279165)).toBeCloseTo(99999.96, 6);
    for (const n of [12345, 599999, 600000, 1234567, 2016666, 2016667, 3000000]) expect(mhzToArfcn(arfcnToMHz(n))).toMatchObject({ nearest: n, onRaster: true });
    expect(mhzToArfcn(3550)).toMatchObject({ nearest: 636667, onRaster: false });
  });

  it('GSCN ↔ SS_REF (Table 5.4.3.1-1/-2, n100 extras, n263 Table 5.4.3.3-2)', () => {
    expect(gscnToMHz(2)!.f).toBeCloseTo(1.25, 9); // N = 1, M = 1: 1200 kHz + 50 kHz
    expect(gscnToMHz(7498)!.f).toBeCloseTo(2499 * 1.2 + 0.25, 9);
    expect(gscnToMHz(7499)!.f).toBe(3000);
    expect(gscnToMHz(7929)!.f).toBeCloseTo(3619.2, 9);
    expect(gscnToMHz(22256)!.f).toBeCloseTo(24250.08, 9);
    expect(gscnToMHz(26639)!.f).toBeCloseTo(24250.08 + 4383 * 17.28, 6);
    expect(gscnToMHz(26640)!.f).toBeCloseTo(0.6 + 0.05 + 0.3, 9);
    expect(gscnToMHz(41638)!.f).toBe(921.45);
    expect(gscnToMHz(31700)).toBeNull();
    for (const g of [5, 4000, 7499, 9000, 22300]) expect(mhzToGscn(gscnToMHz(g)!.f).gscn).toBe(g);
    expect(n263Gscn(120)[0]).toBe(24156);
    expect(n263Gscn(120).length).toBe(138);
    expect(n263Gscn(480)[33]).toBe(24162 + 24 * 33 - 12 * Math.floor(37 / 18));
  });

  it('per-band checks: n41 15/30 kHz raster, n46 allowed list, n78 SS raster, enhanced raster', () => {
    expect(rasterHits('n41', 520110).map((h) => h.rasterKhz)).toContain(15);
    expect(rasterHits('n41', 520111)).toEqual([]);
    expect(rasterHits('n46', 744000).length).toBeGreaterThan(0);
    expect(rasterHits('n46', 744001)).toEqual([]);
    expect(rasterHits('n1', 428002).some((h) => h.rasterKhz === 10)).toBe(true);
    expect(ssHits('n78', 7929).length).toBe(1);
    expect(ssHits('n78', 8052)).toEqual([]);
    expect(bandsAt(2140).map((x) => x.band.band).sort()).toEqual(['n1', 'n65', 'n66']);
  });
});

describe('NR band lookup — page', () => {
  it('examples: n78 → 273 RB / 98.28 MHz; 2140 MHz at 15 kHz × 20 MHz → 106 RB / 19.08 MHz', () => {
    const r = run({});
    expect(res(r, 'nrb')).toBe(273);
    expect(res(r, 'btx')).toBeCloseTo(98.28e6, 0);
    const f = run(def.examples!.find((e) => e.id === 'f-2140')!.state);
    expect(res(f, 'nrb')).toBe(106);
    expect(res(f, 'btx')).toBeCloseTo(19.08e6, 0);
    expect(res(f, 'arfcn')).toBe(428000);
    expect(run({ mode: 'arfcn', arfcn: 520110 }).results.find((x) => x.key === 'nBands')!.display).toContain('n41');
  });

  it('a pair the table does not define is reported, not an error; an unsupported band bandwidth warns', () => {
    const r = run({ scs: 15, bw: 100 });
    expect(r.ok).toBe(true);
    expect(r.results.find((x) => x.key === 'nrb')!.value).toBeNull();
    expect(r.warnings.some((w) => w.includes('not defined'))).toBe(true);
    const u = run({ band: 'n5', scs: 30, bw: 40 });
    expect(u.warnings.some((w) => w.includes('does not list'))).toBe(true);
  });

  it('each failure path has its own message', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ band: 'n6' }, 'There is no NR band "n6" in TS 38.101-1 or TS 38.101-2 (V20.1.0).'],
      [{ mode: 'gscn', gscn: 31700 }, 'GSCN 31700 is not a number on the synchronization raster.'],
      [{ mode: 'arfcn', arfcn: 1.5 }, 'NR-ARFCN must be a whole number from 0 to 3 279 165.'],
      [{ mode: 'freq', f: 200e9 }, 'Frequency must be between 0 and 100 GHz.'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    }
    expect(run({ band: '78' }).ok).toBe(true);
    expect(run({ band: ' N257 ' }).ok).toBe(true);
  });

  it('frequency outside every band and in the FR3 gap warns', () => {
    const r = run({ mode: 'freq', f: 10e9 });
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.includes('not inside any NR operating band'))).toBe(true);
  });

  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, normalizeState(def, { ...def.defaults(), ...e.state })).ok, e.id).toBe(true);
  });

  it('fuzz: 400 random lookups never throw and stay finite', () => {
    const rnd = rng(31);
    const modes = ['band', 'freq', 'arfcn', 'gscn', 'list'];
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st = {
        ...def.defaults(),
        mode: modes[Math.floor(rnd() * 5)],
        band: rnd() < 0.8 ? BANDS[Math.floor(rnd() * BANDS.length)].band : `n${Math.floor(rnd() * 300)}`,
        f: 100e9 * rnd() ** 2,
        arfcn: Math.floor(rnd() * 3279166),
        gscn: 2 + Math.floor(rnd() * 41637),
        duplex: ['all', 'FDD', 'TDD', 'SDL', 'SUL'][Math.floor(rnd() * 5)],
        fr: ['all', 'FR1', 'FR2'][Math.floor(rnd() * 3)],
        scs: [15, 30, 60, 120, 480, 960][Math.floor(rnd() * 6)],
        bw: [3, 5, 10, 20, 40, 100, 200, 400, 2000][Math.floor(rnd() * 9)],
      };
      const r = runCompute(def, normalizeState(def, st));
      if (!r.ok) {
        expect(r.error).toBeTruthy();
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      checkReport(r);
    }
    expect(ok).toBeGreaterThan(300);
  });
});

describe('NR band lookup — review regressions (2026-11-29)', () => {
  it('a band or mode switch snaps a stale SCS × bandwidth to one the band supports', () => {
    const st: any = normalizeState(def, { ...def.defaults(), band: 'n257', scs: 120, bw: 400 });
    st.band = 'n1';
    const r = runCompute(def, st);
    expect([st.scs, st.bw]).toEqual([60, 50]);
    expect(r.warnings.some((w) => w.includes('not defined') || w.includes('does not list'))).toBe(false);
    const f: any = normalizeState(def, { ...def.defaults(), mode: 'freq', f: 28e9, scs: 30, bw: 100 });
    runCompute(def, f);
    expect([f.scs, f.bw]).toEqual([60, 100]);
  });

  it('FR2 ends at 71 GHz: 100 GHz is in no frequency range', () => {
    const r = run({ mode: 'freq', f: 100e9 });
    expect(r.ok).toBe(true);
    expect(r.results.some((x) => x.key === 'nrb')).toBe(false);
    expect(r.notes.some((n) => n.startsWith('Above 71 GHz'))).toBe(true);
  });
});

