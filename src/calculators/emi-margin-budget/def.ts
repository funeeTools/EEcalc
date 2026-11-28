/** EMI margin budget — calculator definition (inputs, report). DOM-free. No solve-for: see NOTES.md. */

import type { CalcDef, CalcReport, GraphMarker, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { CONDUCTED_STDS, DET_LABEL, type Det, RADIATED_STDS, TABLES, bandAt, c25MobileBand, limitAt, limitLine, radiatedLimit } from './limits';
import { DET_RANK, chainLevel, distanceCorrection } from './model';

export const ID = 'emc/emi-margin-budget';

export interface Row {
  f: number;
  fUnit: string;
  read: number;
  lvl: number;
  af: number;
  vdf: number;
  cable: number;
  atten: number;
  preamp: number;
}

export interface Allowance {
  name: string;
  db: number;
}

export interface BudgetState {
  port: 'radiated' | 'conducted';
  stdRad: string;
  stdCond: string;
  detHi: 'av' | 'pk';
  detCond: Det;
  input: 'reading' | 'level';
  readDet: Det;
  detCorr: number;
  dist: number;
  u: number;
  target: number;
  allowances: Allowance[];
  /** radiated rows */
  rows: Row[];
  /** conducted rows (kept separately so switching the test type keeps both lists) */
  rowsCond: Row[];
}

const row = (f: number, read: number, af: number, cable: number, preamp: number): Row => ({ f, fUnit: 'MHz', read, lvl: 0, af, vdf: 0, cable, atten: 0, preamp });
const crow = (f: number, fUnit: string, read: number, vdf: number, atten: number, cable: number): Row => ({ f, fUnit, read, lvl: 0, af: 0, vdf, cable, atten, preamp: 0 });
const lrow = (f: number, lvl: number): Row => ({ f, fUnit: 'MHz', read: 0, lvl, af: 0, vdf: 0, cable: 0, atten: 0, preamp: 0 });

export const defaults = (): BudgetState => ({
  port: 'radiated',
  stdRad: 'CISPR 32 Class B',
  stdCond: 'CISPR 32 Class B',
  detHi: 'av',
  detCond: 'qp',
  input: 'reading',
  readDet: 'pk',
  detCorr: 0,
  dist: 3,
  u: 4,
  target: 3,
  allowances: [{ name: 'Unit-to-unit spread', db: 2 }],
  rows: [row(48e6, 40.0, 9.5, 1.1, 20), row(125e6, 41.8, 12.4, 1.7, 20), row(250e6, 41.6, 12.1, 2.4, 20), row(480e6, 35.4, 17.3, 3.2, 20), row(750e6, 31.1, 20.6, 4.0, 20)],
  rowsCond: [crow(195e3, 'kHz', 36.2, 0.4, 10, 0.1), crow(650e3, 'kHz', 25.8, 0.1, 10, 0.1), crow(3.9e6, 'MHz', 22.0, 0.1, 10, 0.2), crow(18e6, 'MHz', 27.5, 0.2, 10, 0.3)],
});

/** The rows of the selected test type */
export const activeRows = (s: BudgetState): Row[] => (s.port === 'radiated' ? s.rows : s.rowsCond);

const isRad = (_s: unknown, r: Record<string, any>) => r.port === 'radiated';
const isCond = (_s: unknown, r: Record<string, any>) => r.port === 'conducted';
const isReading = (_s: unknown, r: Record<string, any>) => r.input === 'reading';
const DETS = (keys: Det[]) => keys.map((k) => ({ value: k, label: DET_LABEL[k] }));

const rowFields: FieldSpec[] = [
  { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: { MHz: 1e6, kHz: 1e3, GHz: 1e9, Hz: 1 }, unitKey: 'fUnit', unitFamily: 'none', min: 9e3, max: 40e9, limitNote: 'CISPR and FCC emission limits run from 9 kHz to 40 GHz.' },
  { kind: 'number', key: 'read', symbol: 'V_r', label: 'Receiver reading', suffix: 'dBµV', min: -50, max: 200, visible: isReading, help: 'Level the receiver or spectrum analyser shows, in dBµV at its input (dBm + 107 for 50 Ω).' },
  { kind: 'number', key: 'lvl', symbol: 'E', label: 'Predicted level', suffix: 'dBµV(/m)', min: -50, max: 200, visible: (_s, r) => r.input === 'level', help: 'Field strength (dBµV/m) or terminal voltage (dBµV) already in the limit’s unit, e.g. from a simulation or the radiated-emission estimate, at the measurement distance.' },
  { kind: 'number', key: 'af', symbol: 'AF', label: 'Antenna factor', suffix: 'dB/m', min: -20, max: 80, visible: (s, r) => isRad(s, r) && isReading(s, r), help: 'From the antenna’s calibration table at this frequency: about 8–14 dB/m for a biconical antenna at 30–200 MHz and 13–22 dB/m for a log-periodic at 200 MHz – 1 GHz.' },
  { kind: 'number', key: 'vdf', symbol: 'VDF', label: 'LISN / AN factor', suffix: 'dB', min: -20, max: 80, visible: (s, r) => isCond(s, r) && isReading(s, r), help: 'Voltage-division factor of the LISN (or, for CISPR 25, the artificial network AN) from its calibration: near 0 dB above 1 MHz, a few dB at 150 kHz.' },
  { kind: 'number', key: 'atten', symbol: 'a', label: 'Limiter / attenuator', suffix: 'dB', min: 0, max: 60, visible: (s, r) => isCond(s, r) && isReading(s, r), help: 'Transient limiter or pad between LISN and receiver (often 10 dB).' },
  { kind: 'number', key: 'cable', symbol: 'CL', label: 'Cable loss', suffix: 'dB', min: 0, max: 60, visible: isReading, help: 'Loss of the cables between the antenna (or LISN) and the receiver at this frequency.' },
  { kind: 'number', key: 'preamp', symbol: 'G', label: 'Preamplifier gain', suffix: 'dB', min: -10, max: 80, visible: isReading, help: 'Gain of a preamplifier in the chain (0 if none). It is subtracted: the receiver saw the amplified signal.' },
];

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Limit',
    fields: [
      {
        kind: 'select',
        key: 'port',
        label: 'Test',
        options: [{ value: 'radiated', label: 'Radiated (dBµV/m)' }, { value: 'conducted', label: 'Conducted (dBµV)' }],
        structural: true,
        help: 'Radiated: field strength with an antenna at a distance. Conducted: voltage at the mains or supply terminals through a LISN.',
      },
      { kind: 'select', key: 'stdRad', label: 'Standard', options: Object.keys(RADIATED_STDS), visible: isRad, help: 'CISPR 32 (EN 55032) or FCC Part 15.109. Below 1 GHz the limit is quasi-peak. CISPR 32 limits for open-area sites / semi-anechoic chambers (OATS/SAC) are used; its fully-anechoic-room (FAR) rows are not included.' },
      { kind: 'select', key: 'stdCond', label: 'Standard', options: Object.keys(CONDUCTED_STDS), visible: isCond, help: 'Mains-port limits of CISPR 32, CISPR 11 Group 1 and FCC 15.107 (50 µH LISN), or the CISPR 25 voltage-method limits for vehicle components (5 µH artificial network, AN). For CISPR 25 only the broadcast bands (LW, MW, SW, TV band I, FM) are included; rows in the mobile-service bands are flagged, not judged.' },
      { kind: 'select', key: 'detHi', label: 'Limit above 1 GHz', options: DETS(['av', 'pk']), visible: isRad, help: 'Above 1 GHz CISPR 32 and FCC give an average limit and a peak limit 20 dB higher; both must be met.' },
      { kind: 'select', key: 'detCond', label: 'Limit detector', options: DETS(['qp', 'av', 'pk']), visible: isCond, help: 'CISPR 32, CISPR 11 and FCC give quasi-peak and average limits (both must be met); CISPR 25 also gives peak.' },
      { kind: 'number', key: 'dist', symbol: 'd', label: 'Antenna distance', suffix: 'm', min: 0.5, max: 30, visible: isRad, limitNote: 'Pre-compliance scans are rarely made closer than 0.5 m, and 30 m is the largest test-site distance. Inverse-distance scaling needs the far field: below about λ/2π (1.6 m at 30 MHz) the page warns that the scaled level is unreliable.', help: 'Distance at which the readings were taken. CISPR 32 has 3 m and 10 m columns; any other distance (and the FCC distance not tabled) is scaled at 20 dB/decade.' },
    ],
  },
  {
    kind: 'section',
    title: 'Measurement',
    fields: [
      { kind: 'select', key: 'input', label: 'Values are', options: [{ value: 'reading', label: 'Receiver readings' }, { value: 'level', label: 'Predicted levels' }], help: 'Receiver readings get the antenna/LISN factor, cable loss and preamp gain added. Predicted levels are already field strength or terminal voltage.' },
      { kind: 'select', key: 'readDet', label: 'Reading detector', options: DETS(['pk', 'qp', 'av']), help: 'Detector the readings (or prediction) correspond to. Peak ≥ quasi-peak ≥ average, so a peak reading against a QP or average limit is on the safe side.' },
      { kind: 'number', key: 'detCorr', symbol: 'Δ_det', label: 'Detector correction', suffix: 'dB', min: -40, max: 40, help: 'Added to every level. 0 for steady narrowband signals (clock and switching harmonics), where all detectors agree. A negative value converts a peak scan of broadband noise to the expected QP or average reading — only if you have measured that difference.' },
    ],
  },
  {
    kind: 'section',
    title: 'Allowances',
    note: 'Subtracted from every margin: what the reading does not show.',
    fields: [
      { kind: 'number', key: 'u', symbol: 'U', label: 'Measurement uncertainty', suffix: 'dB', min: 0, max: 30, help: 'Expanded uncertainty of your setup as a guard band. An accredited lab whose uncertainty is within CISPR 16-4-2’s U_cispr judges compliance on the reading itself; a pre-compliance setup is usually allowed 3–6 dB.' },
      {
        kind: 'list',
        key: 'allowances',
        addLabel: 'Add allowance',
        maxItems: 8,
        minItems: 0,
        variant: 'sub',
        itemTitle: (a) => a.name || 'Allowance',
        create: (prev) => ({ name: prev ? 'Cable layout' : 'Unit-to-unit spread', db: 2 }),
        fields: [
          { kind: 'select', key: 'name', label: 'For', options: ['Unit-to-unit spread', 'Cable layout', 'Site correlation', 'Temperature & ageing', 'Firmware / load state', 'Other'] },
          { kind: 'number', key: 'db', symbol: 'A', label: 'Allowance', suffix: 'dB', min: 0, max: 30 },
        ],
      },
      { kind: 'number', key: 'target', symbol: 'M_t', label: 'Design target margin', suffix: 'dB', min: 0, max: 30, help: 'Margin you want left after the uncertainty and allowances. A row passes the budget when its remaining margin is at least this.' },
    ],
  },
  {
    kind: 'section',
    title: 'Frequencies',
    fields: [
      {
        kind: 'list',
        key: 'rows',
        visible: isRad,
        addLabel: 'Add frequency',
        minItems: 1,
        maxItems: 30,
        itemTitle: (r) => si(r.f, 'Hz', 4),
        create: (prev) => (prev ? { ...structuredClone(prev), f: Math.min(prev.f * 2, 40e9) } : row(100e6, 40, 12, 2, 0)),
        fields: [{ kind: 'group', fields: rowFields }],
      },
      {
        kind: 'list',
        key: 'rowsCond',
        visible: isCond,
        addLabel: 'Add frequency',
        minItems: 1,
        maxItems: 30,
        itemTitle: (r) => si(r.f, 'Hz', 4),
        create: (prev) => (prev ? { ...structuredClone(prev), f: Math.min(prev.f * 2, 40e9) } : crow(1e6, 'MHz', 40, 0.1, 10, 0.1)),
        fields: [{ kind: 'group', fields: rowFields }],
      },
    ],
  },
];

const fdb = (v: number, d = 1) => `${v.toFixed(d)} dB`;
const fF = (f: number) => si(f, 'Hz', 4);

export interface RowOut {
  i: number;
  f: number;
  meas: number;
  det: Det | null;
  dRef: number | null;
  dc: number;
  level: number;
  limit: number | null;
  raw: number | null;
  left: number | null;
  readMax: number | null;
  band: string;
}

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 40, 12.5 or −3.`]);
  return v;
}

/** The conducted limit detector in use: the chosen one, or quasi-peak when the standard has no such limit (peak outside CISPR 25). */
export function condDet(s: BudgetState): Det {
  const tbl = TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond'];
  return tbl.segs.some((x) => x[s.detCond]) ? s.detCond : 'qp';
}

export function evalRows(s: BudgetState): RowOut[] {
  const rad = s.port === 'radiated';
  const stdR = RADIATED_STDS[s.stdRad] ?? 'cispr32-b';
  const tbl = TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond'];
  const guard = s.u + s.allowances.reduce((a, x) => a + x.db, 0);
  return activeRows(s).map((r, i) => {
    const meas = s.input === 'reading' ? chainLevel({ read: r.read, tf: rad ? r.af : r.vdf, cable: r.cable, atten: rad ? 0 : r.atten, preamp: r.preamp }) : r.lvl;
    let det: Det | null;
    let limit: number | null;
    let dRef: number | null = null;
    let dc = 0;
    if (rad) {
      det = r.f > 1e9 * (1 + 1e-9) ? s.detHi : 'qp';
      const L = radiatedLimit(stdR, r.f, det, s.dist);
      limit = L?.value ?? null;
      if (L) {
        dRef = L.refDist;
        dc = distanceCorrection(s.dist, L.refDist);
      }
    } else {
      det = condDet(s);
      limit = limitAt(tbl, r.f, det);
    }
    if (limit == null) det = null;
    const level = meas + s.detCorr + dc;
    const raw = limit == null ? null : limit - level;
    const left = raw == null ? null : raw - guard;
    const readMax = left == null ? null : (s.input === 'reading' ? r.read : r.lvl) + left - s.target;
    return { i, f: r.f, meas, det, dRef, dc, level, limit, raw, left, readMax, band: rad ? '' : bandAt(tbl, r.f) };
  });
}

export function compute(st: BudgetState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return errorReport(ID, e);
  }
}

function run(st: BudgetState): CalcReport {
  const s: BudgetState = structuredClone(st);
  if (!Array.isArray(activeRows(s)) || !activeRows(s).length) throw new InputError('The budget has no frequencies.', ['Each row of the budget is one frequency with its reading and corrections, judged against the limit there. Click Add frequency and enter at least one.']);
  if (!Array.isArray(s.allowances)) s.allowances = [];
  num('Measurement uncertainty', s.u);
  num('Design target margin', s.target);
  num('Detector correction', s.detCorr);
  if (s.port === 'radiated' && !(num('Antenna distance', s.dist) > 0)) throw new InputError('Antenna distance must be more than 0.', ['The field strength falls as 1/distance, so the reading is referred to the limit’s distance by 20·log10(d / d_limit). That needs a real distance, such as 3 m.']);
  s.allowances.forEach((a, k) => num(`Allowance ${k + 1}`, a.db));
  activeRows(s).forEach((r, k) => {
    const n = `row ${k + 1}`;
    if (!(num(`Frequency in ${n}`, r.f) > 0)) throw new InputError(`Frequency in ${n} must be more than 0.`, ['Limits are tabulated against frequency, so each row needs a real frequency, such as 150 kHz or 230 MHz.']);
    const names = { read: 'Receiver reading', lvl: 'Predicted level', af: 'Antenna factor', vdf: 'LISN factor', cable: 'Cable loss', preamp: 'Preamplifier gain', atten: 'Limiter / attenuator' } as const;
    const keys = s.input === 'level' ? (['lvl'] as const) : s.port === 'radiated' ? (['read', 'af', 'cable', 'preamp'] as const) : (['read', 'vdf', 'atten', 'cable', 'preamp'] as const);
    for (const k2 of keys) num(`${names[k2]} in ${n}`, r[k2]);
  });

  const out = evalRows(s);
  const judged = out.filter((o) => o.raw != null);
  const rad = s.port === 'radiated';
  const stdLabel = rad ? s.stdRad : s.stdCond;
  if (!judged.length) {
    // Not an error: the rows are valid, the standard just sets no limit there (a CISPR 25 gap, a mains
    // frequency under a radiated test). Show the levels and say so, instead of a red error after a switch.
    const tbl = rad ? null : TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond'];
    const span = rad ? '30 MHz – 1 GHz (and above 1 GHz)' : tbl!.segs.some((x) => x.band) ? 'the LW, MW, SW, TV band I and FM bands' : '150 kHz – 30 MHz';
    const g = s.u + s.allowances.reduce((a, x) => a + x.db, 0);
    const rep: CalcReport = emptyReport(ID);
    rep.status = { text: 'NOT JUDGED', tone: 'warn' };
    const none = (key: string, label: string) => ({ key, label, value: null, unit: 'dB', display: '—', primary: true, note: 'no row has a limit' });
    rep.results = [none('marginLeft', 'Worst margin after allowances'), none('marginRaw', 'Worst margin to the limit')];
    rep.warnings.push(`None of the frequencies has a ${stdLabel} ${rad ? '' : `${DET_LABEL[condDet(s)].toLowerCase()} `}limit: ${stdLabel} sets limits over ${span}${rad ? '' : ` for this detector`}. Enter frequencies inside that range${rad ? '' : ' or pick another limit detector'} to judge them.`);
    rep.summary = `${stdLabel} · no frequency in the budget has a limit`;
    rep.details = { rows: out, guard: g };
    rep.tables = [budgetTable(s, out, g, rad ? 'dBµV/m' : 'dBµV')];
    rep.graphs = graphs(s, out, g);
    return rep;
  }
  const guard = s.u + s.allowances.reduce((a, x) => a + x.db, 0);
  const worst = judged.reduce((a, b) => (b.left! < a.left! ? b : a));
  const worstRaw = judged.reduce((a, b) => (b.raw! < a.raw! ? b : a));
  const nFail = judged.filter((o) => o.raw! < 0).length;
  const nShort = judged.filter((o) => o.raw! >= 0 && o.left! < s.target).length;
  const verdict = nFail ? 'fail' : nShort ? 'warn' : 'pass';
  const rep: CalcReport = emptyReport(ID);
  const { warnings, notes } = rep;
  const unit = rad ? 'dBµV/m' : 'dBµV';
  const lv = (v: number) => `${v.toFixed(1)} ${unit}`;
  const item = (key: string, label: string, value: number | string | null, u: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit: u, display, ...extra });
  const tone = (o: RowOut) => (o.raw! < 0 ? 'fail' : o.left! < s.target ? 'warn' : 'pass');
  rep.results = [
    item('marginLeft', 'Worst margin after allowances', worst.left, 'dB', fdb(worst.left!), { symbol: 'M', primary: true, tone: tone(worst), note: `at ${fF(worst.f)} · target ${fdb(s.target)}` }),
    item('marginRaw', 'Worst margin to the limit', worstRaw.raw, 'dB', fdb(worstRaw.raw!), { symbol: 'M_raw', primary: true, tone: worstRaw.raw! < 0 ? 'fail' : '', note: `at ${fF(worstRaw.f)}` }),
    item('rowsOk', 'Rows meeting the budget', judged.length - nFail - nShort, '', `${judged.length - nFail - nShort} of ${judged.length}`, { primary: true, note: nFail ? `${nFail} over the limit` : nShort ? `${nShort} short of the target` : 'all pass' }),
    item('readMax', s.input === 'reading' ? 'Highest reading at worst row' : 'Highest level at worst row', worst.readMax, 'dB', `${worst.readMax!.toFixed(1)} ${s.input === 'reading' ? 'dBµV' : unit}`, { primary: true, note: `for the ${fdb(s.target)} target at ${fF(worst.f)}` }),
  ];
  const g = `Budget at ${fF(worst.f)}`;
  const r0 = activeRows(s)[worst.i];
  const push = (key: string, label: string, v: number, note?: string) => rep.results.push(item(key, label, v, 'dB', `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} dB`, { group: g, note }));
  if (s.input === 'reading') {
    rep.results.push(item('w_read', 'Receiver reading', r0.read, 'dBµV', `${r0.read.toFixed(1)} dBµV`, { group: g, note: DET_LABEL[s.readDet].toLowerCase() }));
    push('w_tf', rad ? 'Antenna factor' : 'LISN factor', rad ? r0.af : r0.vdf);
    if (!rad) push('w_att', 'Limiter / attenuator', r0.atten);
    push('w_cl', 'Cable loss', r0.cable);
    push('w_pg', 'Preamplifier gain', -r0.preamp);
  } else rep.results.push(item('w_lvl', 'Predicted level', r0.lvl, unit, lv(r0.lvl), { group: g }));
  push('w_det', 'Detector correction', s.detCorr);
  if (rad) push('w_dist', 'Distance correction', worst.dc, `${s.dist} m → ${worst.dRef} m`);
  rep.results.push(
    item('w_level', 'Level at the limit distance', worst.level, unit, lv(worst.level), { group: g }),
    item('w_limit', 'Limit', worst.limit, unit, lv(worst.limit!), { group: g, note: `${stdLabel}, ${DET_LABEL[worst.det!].toLowerCase()}${rad ? `, ${worst.dRef} m` : worst.band ? `, ${worst.band}` : ''}` }),
    item('w_guard', 'Uncertainty + allowances', -guard, 'dB', `−${guard.toFixed(1)} dB`, { group: g, note: `U ${s.u} dB${s.allowances.length ? ` + ${s.allowances.map((a) => `${a.db}`).join(' + ')} dB` : ''}` }),
  );
  rep.status = { text: verdict === 'pass' ? 'PASS' : verdict === 'warn' ? 'MARGINAL' : 'FAIL', tone: verdict };

  // warnings
  if (!rad && condDet(s) !== s.detCond) warnings.push(`${s.stdCond} has no ${DET_LABEL[s.detCond].toLowerCase()} limit; the rows are compared with its quasi-peak limit.`);
  const skipped = out.filter((o) => o.raw == null);
  if (skipped.length) warnings.push(`${skipped.length === 1 ? `${fF(skipped[0].f)} has` : `${skipped.length} rows (${skipped.map((o) => fF(o.f)).join(', ')}) have`} no ${stdLabel} limit${rad ? '' : ` for the ${DET_LABEL[condDet(s)].toLowerCase()} detector`} and ${skipped.length === 1 ? 'is' : 'are'} not judged.`);
  const dets = new Set(judged.map((o) => o.det!));
  for (const d of dets)
    if (DET_RANK[s.readDet] < DET_RANK[d])
      warnings.push(`${DET_LABEL[s.readDet]} readings are compared with a ${DET_LABEL[d].toLowerCase()} limit. That is not conservative: a ${DET_LABEL[d].toLowerCase()} detector reads the same or higher, by up to tens of dB on pulsed noise. Re-measure with the ${DET_LABEL[d].toLowerCase()} detector at these frequencies.`);
  if (s.detCorr < 0) warnings.push(`The detector correction (${fdb(s.detCorr)}) lowers every level. Use it only with a measured peak-to-${rad ? 'QP' : 'QP/average'} difference for this signal; for steady harmonics all detectors read the same.`);
  if (nFail) warnings.push(`${nFail} frequenc${nFail === 1 ? 'y is' : 'ies are'} over the limit (worst ${fdb(-worstRaw.raw!)} over at ${fF(worstRaw.f)}). Fix the source before the test: filtering, layout or slower edges.`);
  else if (nShort) warnings.push(`Below the limit everywhere, but ${nShort} frequenc${nShort === 1 ? 'y' : 'ies'} leave${nShort === 1 ? 's' : ''} less than the ${fdb(s.target)} target after ${fdb(guard)} of uncertainty and allowances (worst at ${fF(worst.f)}).`);
  const near = rad ? judged.filter((o) => s.dist < 299792458 / o.f / (2 * Math.PI)) : [];
  if (near.length) warnings.push(`At ${s.dist} m the antenna is in the near field (closer than λ/2π) at ${near.map((o) => fF(o.f)).join(', ')}: the field does not yet fall as 1/distance, so the 20 dB/decade scaling to ${near[0].dRef} m can be off by several dB. Measure those frequencies at 3 m or more.`);
  if (!rad) {
    const mob = activeRows(s).filter((r) => TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond'].lisn === '5uH' && c25MobileBand(r.f));
    if (mob.length) warnings.push(`${mob.map((r) => `${fF(r.f)} (${c25MobileBand(r.f)})`).join(', ')} ${mob.length === 1 ? 'is' : 'are'} in a CISPR 25 mobile-service band, whose limits this page does not include: check ${mob.length === 1 ? 'it' : 'them'} against the standard’s table.`);
  }
  if (rad) notes.push('Distance scaling uses inverse distance (20 dB/decade, FCC §15.31(f)); CISPR 32’s own 3 m and 10 m columns are used when the distance is exactly 3 m or 10 m.');
  if (s.readDet === 'pk') notes.push('A peak reading at or below a quasi-peak or average limit passes for sure; above it, re-measure with the limit’s detector before concluding it fails.');
  notes.push('Margin = limit − (reading + corrections); the row passes the budget when the margin less the uncertainty and allowances is at least the target.');

  rep.summary = `${stdLabel}${rad ? ` at ${s.dist} m` : ''} · ${judged.length} frequenc${judged.length === 1 ? 'y' : 'ies'} · worst ${fdb(worst.left!)} after ${fdb(guard)} allowances at ${fF(worst.f)}`;
  rep.details = { rows: out, guard };
  rep.tables = [budgetTable(s, out, guard, unit)];
  rep.graphs = graphs(s, out, guard);
  return rep;
}

function budgetTable(s: BudgetState, out: RowOut[], guard: number, unit: string): TableSpec {
  const rad = s.port === 'radiated';
  const rd = s.input === 'reading';
  const rows = out.map((o) => {
    const r = activeRows(s)[o.i];
    return { f: o.f, read: rd ? r.read : r.lvl, corr: rd ? o.meas - r.read : 0, dc: o.dc, level: o.level, limit: o.limit, raw: o.raw, left: o.left, readMax: o.readMax };
  });
  const d1 = (v: number | null) => (v == null ? '—' : v.toFixed(1));
  const sg = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
  return {
    id: 'budget',
    title: 'Margin budget per frequency',
    columns: [
      { key: 'f', label: 'f', unit: 'Hz' },
      { key: 'read', label: rd ? 'Reading' : 'Level', unit: rd ? 'dBµV' : unit },
      ...(rd ? [{ key: 'corr', label: rad ? 'AF + CL − G' : 'VDF + a + CL − G', unit: 'dB' }] : []),
      ...(rad ? [{ key: 'dc', label: 'Distance', unit: 'dB' }] : []),
      { key: 'level', label: 'Level', unit },
      { key: 'limit', label: 'Limit', unit },
      { key: 'raw', label: 'Margin', unit: 'dB' },
      { key: 'left', label: `After −${guard.toFixed(1)} dB`, unit: 'dB' },
      { key: 'readMax', label: rd ? 'Max reading' : 'Max level', unit: rd ? 'dBµV' : unit },
    ],
    rows,
    display: rows.map((r) => ({ f: fF(r.f), read: d1(r.read), corr: sg(r.corr), dc: sg(r.dc), level: d1(r.level), limit: d1(r.limit), raw: d1(r.raw), left: d1(r.left), readMax: d1(r.readMax) })),
    rowTones: rows.map((r) => (r.raw == null ? '' : r.raw < 0 ? 'fail' : r.left! < s.target ? 'warn' : 'pass')),
    note: `Level includes the detector correction (${fdb(s.detCorr)}). Red: over the limit. Yellow: under the limit but less than the ${fdb(s.target)} target after uncertainty and allowances. Max reading keeps exactly the target. Rows without a limit are left uncoloured.`,
  };
}

function graphs(s: BudgetState, out: RowOut[], guard: number): GraphSpec[] {
  const rad = s.port === 'radiated';
  const fs = out.map((o) => o.f);
  const fmin = Math.min(...fs);
  const fmax = Math.max(...fs);
  let fa: number;
  let fb: number;
  const series: GraphSpec['series'] = [];
  // levels are plotted at the measurement distance; the limit is referred to it (limit − distance correction)
  const addLimit = (shift: number, label: string, color: string, dash: number[]) => {
    const x: number[] = [];
    const y: number[] = [];
    if (rad) {
      const std = RADIATED_STDS[s.stdRad] ?? 'cispr32-b';
      const parts: [number, number, Det][] = [];
      if (fa < 1e9) parts.push([fa, Math.min(fb, 1e9), 'qp']);
      if (fb > 1e9) parts.push([Math.max(fa, 1e9), fb, s.detHi]);
      for (const [a, b, det] of parts) {
        const p = radiatedLimit(std, Math.sqrt(a * b), det, s.dist) ?? radiatedLimit(std, a * 1.0001, det, s.dist);
        if (!p) continue;
        const l = limitLine(p.table, det, a, b, shift - distanceCorrection(s.dist, p.refDist));
        if (x.length && l.x.length) {
          x.push(Math.sqrt(x[x.length - 1] * l.x[0]));
          y.push(NaN);
        }
        x.push(...l.x);
        y.push(...l.y);
      }
    } else {
      const l = limitLine(TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond'], condDet(s), fa, fb, shift);
      x.push(...l.x);
      y.push(...l.y);
    }
    if (x.length) series!.push({ label, x, y, color, dash, width: 1.6 });
  };
  if (rad) {
    fa = Math.min(30e6, fmin);
    fb = Math.max(1e9, fmax);
  } else {
    const t = TABLES[CONDUCTED_STDS[s.stdCond] ?? 'cispr32-b-cond'];
    fa = Math.min(t.segs[0].f0, fmin);
    fb = Math.max(Math.max(...t.segs.map((x) => x.f1)), fmax);
  }
  addLimit(0, 'Limit', '#8b1e1e', [6, 4]);
  addLimit(-(guard + s.target), `Budget line (−${(guard + s.target).toFixed(1)} dB)`, '#c47b17', [3, 3]);
  const markers: GraphMarker[] = out
    .filter((o) => Number.isFinite(o.level))
    .map((o) => ({
      x: o.f,
      y: o.level - o.dc,
      axis: 'v',
      label: o.raw == null ? 'no limit' : fdb(o.left! - s.target, 1).replace('dB', ''),
      color: o.raw == null ? '#9a8f7a' : o.raw < 0 ? '#8b1e1e' : o.left! < s.target ? '#c47b17' : '#2f7d4f',
    }));
  // a thin trace through the points keeps the graph readable (and gives the readout) when there are many
  const sorted = out.filter((o) => Number.isFinite(o.level)).sort((a, b) => a.f - b.f);
  series!.push({ label: 'Corrected level', x: sorted.map((o) => o.f), y: sorted.map((o) => o.level - o.dc), color: '#1f4e5f', width: 1, dash: [1, 3] });
  return [
    {
      id: 'levels',
      title: 'Levels vs limit',
      subtitle: `${rad ? `${s.stdRad} referred to ${s.dist} m` : s.stdCond} · marker labels: dB left over the target`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'v', label: rad ? 'Field strength' : 'Voltage', unit: rad ? 'dBµV/m' : 'dBµV' }],
      series,
      markers,
      xRange: [fa / 1.05, fb * 1.05],
      legend: 'below',
    },
  ];
}

export const def: CalcDef<BudgetState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Level = receiver reading + antenna (or LISN) factor + cable loss + attenuator − preamplifier gain + detector correction + 20·log10(d/d_limit) (CISPR 16-2-1/-2-3; FCC §15.31(f)), compared with CISPR 32 (Tables A.4/A.5, A.10/A.11), CISPR 11 Group 1, CISPR 25 (Table 5) or FCC §15.107/§15.109 limits; margin less measurement uncertainty (CISPR 16-4-2) and allowances against a design target.',
  fields,
  defaults,
  compute,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const m = { ...d, ...(raw as object) } as BudgetState;
    if (!RADIATED_STDS[m.stdRad]) m.stdRad = d.stdRad;
    if (!CONDUCTED_STDS[m.stdCond]) m.stdCond = d.stdCond;
    if (!Array.isArray(m.rows) || !m.rows.length) m.rows = d.rows;
    if (!Array.isArray(m.rowsCond) || !m.rowsCond.length) m.rowsCond = d.rowsCond;
    m.rowsCond = m.rowsCond.map((r) => ({ ...row(1e6, 40, 0, 0, 0), ...r }));
    if (!Array.isArray(m.allowances)) m.allowances = d.allowances;
    m.rows = m.rows.map((r) => ({ ...row(100e6, 40, 0, 0, 0), ...r }));
    return m;
  },
  examples: [
    { id: 'precompliance-3m', label: 'Pre-compliance scan, CISPR 32 Class B at 3 m (peak readings)', state: defaults() },
    {
      id: 'lab-10m',
      label: 'Accredited lab, CISPR 32 Class A at 10 m (QP, no guard band)',
      state: { ...defaults(), stdRad: 'CISPR 32 Class A', dist: 10, readDet: 'qp', u: 0, allowances: [], target: 3, rows: [row(66e6, 22.4, 7.8, 1.8, 0), row(233e6, 24.1, 11.9, 3.0, 0), row(600e6, 17.5, 18.8, 4.6, 0)] },
    },
    {
      id: 'fcc-b-ghz',
      label: 'FCC Class B measured at 1 m, harmonics up to 2.4 GHz (distance scaling)',
      state: {
        ...defaults(),
        stdRad: 'FCC 15.109 Class B',
        dist: 1,
        detHi: 'av',
        readDet: 'pk',
        u: 5,
        allowances: [{ name: 'Cable layout', db: 3 }],
        target: 3,
        rows: [row(96e6, 38.5, 9.0, 1.2, 25), row(480e6, 41.0, 17.2, 2.9, 25), row(1.2e9, 55.3, 24.8, 4.1, 30), row(2.4e9, 40.2, 28.9, 5.8, 30)],
      },
    },
    {
      id: 'mains-ce',
      label: 'Mains conducted scan of a 65 W adapter, CISPR 32 Class B average',
      state: {
        ...defaults(),
        port: 'conducted',
        stdCond: 'CISPR 32 Class B',
        detCond: 'av',
        readDet: 'pk',
        u: 3.4,
        allowances: [{ name: 'Unit-to-unit spread', db: 2 }],
        target: 3,
        rowsCond: [
          crow(195e3, 'kHz', 36.2, 0.4, 10, 0.1),
          crow(650e3, 'kHz', 25.8, 0.1, 10, 0.1),
          crow(3.9e6, 'MHz', 22.0, 0.1, 10, 0.2),
          crow(18e6, 'MHz', 27.5, 0.2, 10, 0.3),
        ],
      },
    },
    {
      id: 'cispr25-c5',
      label: 'Automotive buck, CISPR 25 Class 5 peak (in and out of band)',
      state: {
        ...defaults(),
        port: 'conducted',
        stdCond: 'CISPR 25 Class 5',
        detCond: 'pk',
        readDet: 'pk',
        input: 'level',
        u: 3,
        allowances: [],
        target: 6,
        rowsCond: [
          lrow(2.1e6, 48),
          lrow(1.2e6, 38),
          lrow(6.0e6, 41),
          lrow(90e6, 27),
        ],
      },
    },
  ],
};
