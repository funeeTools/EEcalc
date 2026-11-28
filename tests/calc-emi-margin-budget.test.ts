import { describe, expect, it } from 'vitest';
import { def, type BudgetState, type RowOut } from '@/calculators/emi-margin-budget/def';
import { CONDUCTED_STDS, RADIATED_STDS, TABLES, limitAt, limitLine, radiatedLimit } from '@/calculators/emi-margin-budget/limits';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { rng } from './fuzz-gen3';

const run = (p: Partial<BudgetState>) => def.compute({ ...def.defaults(), ...p });
const rows = (r: CalcReport) => r.details!.rows as RowOut[];
const BAD = /NaN|undefined|Infinity|\[object/;

function check(r: CalcReport) {
  const bad: string[] = [];
  for (const x of r.results) {
    if (typeof x.value === 'number' && !Number.isFinite(x.value)) bad.push(`value ${x.key}`);
    if (BAD.test(x.display) || BAD.test(x.note ?? '')) bad.push(`display ${x.key}: ${x.display}`);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const c of Object.values(row)) if (BAD.test(c)) bad.push(`${t.id}: ${c}`);
  for (const s of [r.summary ?? '', r.error ?? '', ...r.warnings, ...r.notes]) if (BAD.test(s)) bad.push(s);
  for (const g of r.graphs) {
    for (const s of g.series ?? []) if (!s.x.every(Number.isFinite) || !s.y.some(Number.isFinite)) bad.push(`${g.id}/${s.label}`);
    for (const m of g.markers ?? []) if (!(Number.isFinite(m.x) && Number.isFinite(m.y))) bad.push(`${g.id} marker`);
  }
  if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
  expect(bad).toEqual([]);
}

describe('EMI margin budget — limit tables (standards)', () => {
  it('FCC §15.109: Class B 100/150/200/500 µV/m at 3 m, Class A 90/150/210/300 µV/m at 10 m', () => {
    const b = TABLES['fcc-b-rad'];
    expect(limitAt(b, 50e6, 'qp')).toBeCloseTo(40, 12);
    expect(limitAt(b, 100e6, 'qp')).toBeCloseTo(20 * Math.log10(150), 12);
    expect(limitAt(b, 500e6, 'qp')).toBeCloseTo(20 * Math.log10(200), 12);
    expect(limitAt(b, 2e9, 'av')).toBeCloseTo(20 * Math.log10(500), 12);
    expect(limitAt(b, 2e9, 'pk')).toBeCloseTo(20 * Math.log10(500) + 20, 12); // §15.35(b)
    const a = TABLES['fcc-a-rad'];
    expect(limitAt(a, 50e6, 'qp')).toBeCloseTo(20 * Math.log10(90), 12);
    expect(limitAt(a, 500e6, 'qp')).toBeCloseTo(20 * Math.log10(210), 12);
    // the lower limit applies at a boundary
    expect(limitAt(b, 88e6, 'qp')).toBeCloseTo(40, 12);
    expect(limitAt(b, 960e6, 'qp')).toBeCloseTo(20 * Math.log10(200), 12);
  });
  it('FCC §15.107 / CISPR 32 Class B mains: QP 66→56 dBµV log-linear over 150–500 kHz (60.24 at 300 kHz, Python), 56, 60', () => {
    const t = TABLES[CONDUCTED_STDS['CISPR 32 Class B']];
    expect(limitAt(t, 150e3, 'qp')).toBeCloseTo(66, 12);
    expect(limitAt(t, 300e3, 'qp')).toBeCloseTo(60.24283357506555, 10);
    expect(limitAt(t, 500e3, 'qp')).toBeCloseTo(56, 12);
    expect(limitAt(t, 5e6, 'qp')).toBeCloseTo(56, 12); // lower limit at the 5 MHz boundary
    expect(limitAt(t, 10e6, 'av')).toBeCloseTo(50, 12);
    const a = TABLES[CONDUCTED_STDS['FCC 15.107 Class A']];
    expect(limitAt(a, 200e3, 'qp')).toBe(79);
    expect(limitAt(a, 500e3, 'av')).toBe(60);
    expect(limitAt(a, 31e6, 'qp')).toBeNull();
  });
  it('CISPR 25 ed. 4 Table 5 (R&S 1EE29 fig. 7; class-5 peak also TI SLLA569 table 3)', () => {
    const c5 = TABLES[CONDUCTED_STDS['CISPR 25 Class 5']];
    expect([limitAt(c5, 0.2e6, 'pk'), limitAt(c5, 0.2e6, 'qp'), limitAt(c5, 0.2e6, 'av')]).toEqual([70, 57, 50]);
    expect([limitAt(c5, 1e6, 'pk'), limitAt(c5, 6e6, 'pk'), limitAt(c5, 100e6, 'pk')]).toEqual([54, 53, 38]);
    expect(limitAt(c5, 100e6, 'av')).toBe(18);
    expect(limitAt(c5, 50e6, 'qp')).toBeNull(); // TV band I has no QP limit
    expect(limitAt(c5, 80e6, 'pk')).toBe(34); // TV I and FM overlap: the lower applies
    expect(limitAt(c5, 2e6, 'pk')).toBeNull(); // gap between bands
    const c1 = TABLES[CONDUCTED_STDS['CISPR 25 Class 1']];
    expect([limitAt(c1, 0.2e6, 'pk'), limitAt(c1, 1e6, 'qp'), limitAt(c1, 6e6, 'av'), limitAt(c1, 50e6, 'av')]).toEqual([110, 73, 57, 48]);
  });
  it('CISPR 32 radiated: 3 m column 10 dB above 10 m; above 1 GHz only 3 m', () => {
    expect(radiatedLimit('cispr32-b', 100e6, 'qp', 10)!.value).toBe(30);
    expect(radiatedLimit('cispr32-b', 300e6, 'qp', 3)!.value).toBe(47);
    expect(radiatedLimit('cispr32-a', 300e6, 'qp', 10)!.value).toBe(47);
    expect(radiatedLimit('cispr32-b', 2e9, 'av', 10)!.refDist).toBe(3);
    expect(radiatedLimit('cispr32-b', 4e9, 'av', 3)!.value).toBe(54);
    expect(radiatedLimit('cispr32-b', 100e6, 'qp', 5)!.refDist).toBe(10);
  });
  it('a limit line has a gap (NaN) between CISPR 25 bands and none inside a continuous table', () => {
    const l = limitLine(TABLES[CONDUCTED_STDS['CISPR 25 Class 5']], 'pk', 150e3, 108e6);
    expect(l.y.some((v) => Number.isNaN(v))).toBe(true);
    const m = limitLine(TABLES[CONDUCTED_STDS['CISPR 32 Class B']], 'qp', 150e3, 30e6);
    expect(m.y.every(Number.isFinite)).toBe(true);
  });
});

describe('EMI margin budget — Python reference values', () => {
  it('defaults (CISPR 32 B at 3 m, U 4 dB + 2 dB): raw and remaining margins', () => {
    const want = [[9.4, 3.4], [4.1, -1.9], [10.9, 4.9], [11.1, 5.1], [11.3, 5.3]];
    rows(run({})).forEach((o, i) => {
      expect(o.raw!).toBeCloseTo(want[i][0], 9);
      expect(o.left!).toBeCloseTo(want[i][1], 9);
    });
  });
  it('FCC Class B measured at 1 m: 20·log(1/3) distance correction (FCC §15.31(f)), GHz rows on the average limit', () => {
    const r = run(def.examples!.find((e) => e.id === 'fcc-b-ghz')!.state);
    const want = [29.364250275507, 19.463025007673, 9.321825181114, 18.621825181114];
    rows(r).forEach((o, i) => expect(o.raw!).toBeCloseTo(want[i], 9));
    expect(rows(r)[0].dc).toBeCloseTo(20 * Math.log10(1 / 3), 12);
    expect(r.results.find((x) => x.key === 'w_dist')).toBeDefined();
  });
  it('highest reading keeps exactly the target margin', () => {
    const r = run({});
    const o = rows(r).find((x) => x.f === 125e6)!;
    const s = def.defaults();
    s.rows[1].read = o.readMax!;
    const back = rows(run(s)).find((x) => x.f === 125e6)!;
    expect(back.left!).toBeCloseTo(3, 9);
  });
});

describe('EMI margin budget — behaviour and warnings', () => {
  it('verdicts: fail over the limit, marginal under it but short of the target, pass otherwise', () => {
    expect(run({}).status?.text).toBe('MARGINAL');
    const s = def.defaults();
    s.rows[1].read = 48;
    expect(run(s).status?.text).toBe('FAIL');
    expect(run({ u: 0, allowances: [], target: 0 }).status?.text).toBe('PASS');
  });
  it('an average reading against a QP limit is flagged as not conservative', () => {
    expect(run({ readDet: 'av' }).warnings.some((w) => w.includes('not conservative'))).toBe(true);
    expect(run({ readDet: 'pk' }).warnings.some((w) => w.includes('not conservative'))).toBe(false);
  });
  it('a negative detector correction is warned about', () => {
    expect(run({ detCorr: -6 }).warnings.some((w) => w.includes('lowers every level'))).toBe(true);
  });
  it('rows without a limit are skipped and named', () => {
    const r = run(def.examples!.find((e) => e.id === 'cispr25-c5')!.state);
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.includes('2.1 MHz has no CISPR 25 Class 5 limit'))).toBe(true);
    expect(r.tables[0].rowTones![0]).toBe('');
  });
  it('regression (harness): switching the test type keeps a list of rows for each port, so no error', () => {
    expect(run({ port: 'conducted' }).ok).toBe(true);
    expect(run({ ...def.examples!.find((e) => e.id === 'mains-ce')!.state, port: 'radiated' }).ok).toBe(true);
  });
  it('regression (harness): a peak limit for a standard without one falls back to quasi-peak with a warning', () => {
    const r = run({ port: 'conducted', detCond: 'pk' });
    expect(r.ok).toBe(true);
    expect(r.warnings).toContain('CISPR 32 Class B has no peak limit; the rows are compared with its quasi-peak limit.');
    expect(rows(r)[0].det).toBe('qp');
  });
  it('review: rows closer than λ/2π are flagged as near field', () => {
    const r = run({ dist: 0.5 });
    expect(r.warnings.some((w) => w.startsWith('At 0.5 m the antenna is in the near field (closer than λ/2π) at 48 MHz'))).toBe(true);
    expect(run({}).warnings.some((w) => w.includes('near field'))).toBe(false);
  });
  it('review: CISPR 25 rows in a mobile-service band (not included) are flagged', () => {
    const r = run({ port: 'conducted', stdCond: 'CISPR 25 Class 5', detCond: 'pk', input: 'level', rowsCond: [{ f: 27e6, fUnit: 'MHz', read: 0, lvl: 30, af: 0, vdf: 0, cable: 0, atten: 0, preamp: 0 }, { f: 1e6, fUnit: 'MHz', read: 0, lvl: 30, af: 0, vdf: 0, cable: 0, atten: 0, preamp: 0 }] });
    expect(r.warnings).toContain('27 MHz (CB 26–28 MHz) is in a CISPR 25 mobile-service band, whose limits this page does not include: check it against the standard’s table.');
  });
  it('predicted levels skip the chain corrections', () => {
    const s: Partial<BudgetState> = { input: 'level', rows: [{ f: 100e6, fUnit: 'MHz', read: 0, lvl: 30, af: 99, vdf: 0, cable: 99, atten: 0, preamp: 0 }] };
    expect(rows(run(s))[0].raw).toBeCloseTo(10, 12);
  });
  it('units never change a result: the stored frequency is in Hz', () => {
    const s = def.defaults();
    s.rows[0].fUnit = 'GHz';
    expect(rows(run(s))[0].raw).toBeCloseTo(rows(run({}))[0].raw!, 12);
  });
});

describe('EMI margin budget — errors', () => {
  it('no frequency has a limit: not an error, the rows are shown unjudged with a warning', () => {
    const r = run({ rows: [{ f: 10e6, fUnit: 'MHz', read: 40, lvl: 0, af: 10, vdf: 0, cable: 1, atten: 0, preamp: 0 }] });
    expect(r.ok).toBe(true);
    expect(r.status?.text).toBe('NOT JUDGED');
    expect(r.warnings[0]).toMatch(/^None of the frequencies has a CISPR 32 Class B limit: /);
    check(r);
    const c = run({ port: 'conducted', detCond: 'av', rowsCond: [{ f: 50e6, fUnit: 'MHz', read: 40, lvl: 0, af: 0, vdf: 0, cable: 0, atten: 0, preamp: 0 }] });
    expect(c.warnings[0]).toMatch(/^None of the frequencies has a CISPR 32 Class B average limit: /);
  });
  it('no rows', () => {
    expect(run({ rows: [] }).error).toBe('The budget has no frequencies.');
    expect(run({ port: 'conducted', rowsCond: [] }).error).toBe('The budget has no frequencies.');
  });
  it('non-numbers and a zero distance', () => {
    expect(run({ u: NaN }).error).toBe('Measurement uncertainty is not a number.');
    expect(run({ dist: 0 }).error).toBe('Antenna distance must be more than 0.');
    const s = def.defaults();
    s.rows[2].af = NaN;
    expect(run(s).error).toBe('Antenna factor in row 3 is not a number.');
    s.rows[2].af = 10;
    s.rows[2].f = 0;
    expect(run(s).error).toBe('Frequency in row 3 must be more than 0.');
  });
});

describe('EMI margin budget — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      check(r);
    }
  });
  it('320 random budgets through runCompute: no throw, finite text, stable', () => {
    const rnd = rng(9);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const rad = rnd() < 0.5;
      const st: BudgetState = {
        ...def.defaults(),
        port: rad ? 'radiated' : 'conducted',
        stdRad: pick(Object.keys(RADIATED_STDS)),
        stdCond: pick(Object.keys(CONDUCTED_STDS)),
        detHi: pick(['av', 'pk'] as const),
        detCond: pick(['qp', 'av', 'pk'] as const),
        input: pick(['reading', 'level'] as const),
        readDet: pick(['pk', 'qp', 'av'] as const),
        detCorr: -40 + 80 * rnd(),
        dist: 0.5 + 29.5 * rnd(),
        u: 30 * rnd(),
        target: 30 * rnd(),
        allowances: Array.from({ length: Math.floor(rnd() * 4) }, () => ({ name: 'Other', db: 30 * rnd() })),
        rows: [],
        rowsCond: [],
      };
      const mk = () => Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({ f: 9e3 * (40e9 / 9e3) ** rnd(), fUnit: 'MHz', read: -50 + 250 * rnd(), lvl: -50 + 250 * rnd(), af: -20 + 100 * rnd(), vdf: -20 + 100 * rnd(), cable: 60 * rnd(), atten: 60 * rnd(), preamp: -10 + 90 * rnd() }));
      st.rows = mk();
      st.rowsCond = mk();
      const r = runCompute(def, st);
      check(r);
      if (r.ok) {
        ok++;
        expect(rows(runCompute(def, structuredClone(st))).map((o) => o.left)).toEqual(rows(r).map((o) => o.left));
      } else expect.fail(`refused a valid budget: ${r.error}`);
    }
    expect(ok).toBe(320);
  });
});
