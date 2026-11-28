/**
 * EMC emission limit lines, shared by the EMI margin budget, conducted emissions filter and radiated
 * emission estimate pages. Pure data + lookup, SI frequency (Hz), levels in dBµV (conducted) or dBµV/m
 * (radiated).
 *
 * Sources (see NOTES.md for what was checked against which document):
 *  - FCC 47 CFR §15.107 (conducted, 50 µH/50 Ω LISN) and §15.109 (radiated: Class B at 3 m, Class A at
 *    10 m, µV/m), §15.35 (QP below 1 GHz, average above with a peak limit 20 dB higher), §15.31(f)(1)
 *    (distance extrapolation at 20 dB/decade). Text of §15.107/§15.109 checked on the eCFR mirror.
 *  - CISPR 32:2015 Tables A.4/A.5 (radiated, 10 m and 3 m columns) and A.10/A.11 (AC mains conducted);
 *    CISPR 11 Group 1 (Class A ≤ 20 kVA, Class B) mains limits — identical numbers. Conducted tables
 *    checked against the Tekbox pre-compliance limit summary; radiated against TI SSZT671 fig. 3/4.
 *  - CISPR 25:2016 (ed. 4) Table 5, conducted voltage method, broadcast bands LW/MW/SW/FM/TV-I, classes
 *    1–5, peak/QP/average, as reproduced in Rohde & Schwarz application note 1EE29 (fig. 7); class-5 peak
 *    values also match TI SLLA569 table 3.
 */

export type Det = 'pk' | 'qp' | 'av';
export type Port = 'conducted' | 'radiated';

/** One frequency segment; levels at f0 and f1, linear in log10(f) between them (CISPR "decreasing linearly with the logarithm of frequency"). */
interface Seg {
  f0: number;
  f1: number;
  qp?: [number, number];
  av?: [number, number];
  pk?: [number, number];
  /** short band name (CISPR 25) */
  band?: string;
}

export interface LimitTable {
  id: string;
  label: string;
  port: Port;
  /** Reference measurement distance of a radiated table (m) */
  dist?: number;
  /** Artificial network the conducted limits assume */
  lisn?: '50uH' | '5uH';
  segs: Seg[];
}

const M = 1e6;
const flat = (v: number): [number, number] => [v, v];
const dbuv = (uvPerM: number) => 20 * Math.log10(uvPerM);

// ── conducted, mains port (CISPR 32 = CISPR 22 = FCC 15.107 = CISPR 11 Group 1 for these classes)
const COND_B: Seg[] = [
  { f0: 0.15 * M, f1: 0.5 * M, qp: [66, 56], av: [56, 46] },
  { f0: 0.5 * M, f1: 5 * M, qp: flat(56), av: flat(46) },
  { f0: 5 * M, f1: 30 * M, qp: flat(60), av: flat(50) },
];
const COND_A: Seg[] = [
  { f0: 0.15 * M, f1: 0.5 * M, qp: flat(79), av: flat(66) },
  { f0: 0.5 * M, f1: 30 * M, qp: flat(73), av: flat(60) },
];

// ── CISPR 25 ed. 4 Table 5, voltage method, broadcast bands. [peak, QP, AV] per class 1…5 (QP absent for TV band I).
const C25: { band: string; f0: number; f1: number; lv: [number, number | null, number][] }[] = [
  { band: 'LW', f0: 0.15 * M, f1: 0.3 * M, lv: [[110, 97, 90], [100, 87, 80], [90, 77, 70], [80, 67, 60], [70, 57, 50]] },
  { band: 'MW', f0: 0.53 * M, f1: 1.8 * M, lv: [[86, 73, 66], [78, 65, 58], [70, 57, 50], [62, 49, 42], [54, 41, 34]] },
  { band: 'SW', f0: 5.9 * M, f1: 6.2 * M, lv: [[77, 64, 57], [71, 58, 51], [65, 52, 45], [59, 46, 39], [53, 40, 33]] },
  { band: 'TV I', f0: 41 * M, f1: 88 * M, lv: [[58, null, 48], [52, null, 42], [46, null, 36], [40, null, 30], [34, null, 24]] },
  { band: 'FM', f0: 76 * M, f1: 108 * M, lv: [[62, 49, 42], [56, 43, 36], [50, 37, 30], [44, 31, 24], [38, 25, 18]] },
];
function cispr25(cls: number): Seg[] {
  return C25.map((b) => {
    const [pk, qp, av] = b.lv[cls - 1];
    return { f0: b.f0, f1: b.f1, band: b.band, pk: flat(pk), av: flat(av), ...(qp != null ? { qp: flat(qp) } : {}) };
  });
}

// ── radiated
const CISPR32_RAD = (a: number, b: number): Seg[] => [
  { f0: 30 * M, f1: 230 * M, qp: flat(a) },
  { f0: 230 * M, f1: 1000 * M, qp: flat(b) },
];
/** CISPR 32 above 1 GHz, 3 m: average and peak */
const CISPR32_GHZ = (av1: number, av2: number): Seg[] => [
  { f0: 1000 * M, f1: 3000 * M, av: flat(av1), pk: flat(av1 + 20) },
  { f0: 3000 * M, f1: 6000 * M, av: flat(av2), pk: flat(av2 + 20) },
];
const FCC_RAD = (u: [number, number, number, number]): Seg[] => [
  { f0: 30 * M, f1: 88 * M, qp: flat(dbuv(u[0])) },
  { f0: 88 * M, f1: 216 * M, qp: flat(dbuv(u[1])) },
  { f0: 216 * M, f1: 960 * M, qp: flat(dbuv(u[2])) },
  { f0: 960 * M, f1: 1000 * M, qp: flat(dbuv(u[3])) },
  // §15.35(b): above 1 GHz average limit = the table value, peak limit 20 dB above it
  { f0: 1000 * M, f1: 40000 * M, av: flat(dbuv(u[3])), pk: flat(dbuv(u[3]) + 20) },
];

export const TABLES: Record<string, LimitTable> = {
  'cispr32-b-cond': { id: 'cispr32-b-cond', label: 'CISPR 32 Class B', port: 'conducted', lisn: '50uH', segs: COND_B },
  'cispr32-a-cond': { id: 'cispr32-a-cond', label: 'CISPR 32 Class A', port: 'conducted', lisn: '50uH', segs: COND_A },
  'cispr11-b-cond': { id: 'cispr11-b-cond', label: 'CISPR 11 Group 1 Class B', port: 'conducted', lisn: '50uH', segs: COND_B },
  'cispr11-a-cond': { id: 'cispr11-a-cond', label: 'CISPR 11 Group 1 Class A (≤ 20 kVA)', port: 'conducted', lisn: '50uH', segs: COND_A },
  'fcc-b-cond': { id: 'fcc-b-cond', label: 'FCC 15.107 Class B', port: 'conducted', lisn: '50uH', segs: COND_B },
  'fcc-a-cond': { id: 'fcc-a-cond', label: 'FCC 15.107 Class A', port: 'conducted', lisn: '50uH', segs: COND_A },
  ...Object.fromEntries([1, 2, 3, 4, 5].map((c) => [`cispr25-${c}-cond`, { id: `cispr25-${c}-cond`, label: `CISPR 25 Class ${c}`, port: 'conducted', lisn: '5uH', segs: cispr25(c) } as LimitTable])),
  'cispr32-b-10': { id: 'cispr32-b-10', label: 'CISPR 32 Class B, 10 m', port: 'radiated', dist: 10, segs: CISPR32_RAD(30, 37) },
  'cispr32-b-3': { id: 'cispr32-b-3', label: 'CISPR 32 Class B, 3 m', port: 'radiated', dist: 3, segs: [...CISPR32_RAD(40, 47), ...CISPR32_GHZ(50, 54)] },
  'cispr32-a-10': { id: 'cispr32-a-10', label: 'CISPR 32 Class A, 10 m', port: 'radiated', dist: 10, segs: CISPR32_RAD(40, 47) },
  'cispr32-a-3': { id: 'cispr32-a-3', label: 'CISPR 32 Class A, 3 m', port: 'radiated', dist: 3, segs: [...CISPR32_RAD(50, 57), ...CISPR32_GHZ(56, 60)] },
  'fcc-b-rad': { id: 'fcc-b-rad', label: 'FCC 15.109 Class B, 3 m', port: 'radiated', dist: 3, segs: FCC_RAD([100, 150, 200, 500]) },
  'fcc-a-rad': { id: 'fcc-a-rad', label: 'FCC 15.109 Class A, 10 m', port: 'radiated', dist: 10, segs: FCC_RAD([90, 150, 210, 300]) },
};

/** Conducted standards offered in the dropdowns: label → table id */
export const CONDUCTED_STDS: Record<string, string> = Object.fromEntries(Object.values(TABLES).filter((t) => t.port === 'conducted').map((t) => [t.label, t.id]));
/** Radiated standards (the distance is chosen separately): label → [3 m table, 10 m table] */
export const RADIATED_STDS: Record<string, string> = {
  'CISPR 32 Class B': 'cispr32-b',
  'CISPR 32 Class A': 'cispr32-a',
  'FCC 15.109 Class B': 'fcc-b',
  'FCC 15.109 Class A': 'fcc-a',
};

export const DET_LABEL: Record<Det, string> = { pk: 'Peak', qp: 'Quasi-peak', av: 'Average' };

function segLevel(s: Seg, f: number, det: Det): number | null {
  const v = s[det];
  if (!v) return null;
  if (v[0] === v[1]) return v[0];
  const t = Math.log10(f / s.f0) / Math.log10(s.f1 / s.f0);
  return v[0] + (v[1] - v[0]) * t;
}

/**
 * Limit of `table` at f for detector `det`, or null where the table sets none (outside its range, in a
 * CISPR 25 gap, or no such detector there). At a boundary between segments the lower limit applies
 * (FCC 15.107 note, CISPR 32 table notes); overlapping CISPR 25 bands both apply, so the lower one counts.
 */
export function limitAt(table: LimitTable, f: number, det: Det): number | null {
  let best: number | null = null;
  const eps = 1e-9 * f;
  for (const s of table.segs) {
    if (f < s.f0 - eps || f > s.f1 + eps) continue;
    const v = segLevel(s, Math.min(Math.max(f, s.f0), s.f1), det);
    if (v != null && (best == null || v < best)) best = v;
  }
  return best;
}

/**
 * The governing (lowest) limit at f over all detectors the table defines there. A standard requires every
 * detector's limit to be met; a steady narrowband signal reads the same on each detector, so the lowest
 * limit is the one it must meet.
 */
export function governingAt(table: LimitTable, f: number): { lim: number; det: Det } | null {
  let best: { lim: number; det: Det } | null = null;
  for (const det of ['av', 'qp', 'pk'] as Det[]) {
    const v = limitAt(table, f, det);
    if (v != null && (best == null || v < best.lim - 1e-12)) best = { lim: v, det };
  }
  return best;
}

/**
 * CISPR 25 voltage-method mobile-service bands up to 108 MHz (band edges as listed in TI SLLA569 table 3).
 * Their limits are not included in this module (not verified for all classes and detectors), so pages
 * warn when a frequency falls in one of them.
 */
export const C25_MOBILE: { band: string; f0: number; f1: number }[] = [
  { band: 'CB 26–28 MHz', f0: 26 * M, f1: 28 * M },
  { band: 'VHF 30–54 MHz', f0: 30 * M, f1: 54 * M },
  { band: 'VHF 68–87 MHz', f0: 68 * M, f1: 87 * M },
];
export const c25MobileBand = (f: number) => C25_MOBILE.find((b) => f >= b.f0 * (1 - 1e-9) && f <= b.f1 * (1 + 1e-9))?.band ?? '';

/** Band name at f (CISPR 25), or '' */
export function bandAt(table: LimitTable, f: number): string {
  const eps = 1e-9 * f;
  return table.segs.filter((s) => f >= s.f0 - eps && f <= s.f1 + eps && s.band).map((s) => s.band).join(' + ');
}

/** Frequency span covered by a table's segments that have `det` */
export function spanOf(table: LimitTable, det?: Det): [number, number] {
  const segs = table.segs.filter((s) => !det || s[det]);
  const use = segs.length ? segs : table.segs;
  return [Math.min(...use.map((s) => s.f0)), Math.max(...use.map((s) => s.f1))];
}

export interface RadLimit {
  /** Limit at the reference distance of the table used (dBµV/m) */
  value: number;
  table: LimitTable;
  /** Distance of the table used (m) */
  refDist: number;
}

/**
 * Radiated limit for a measurement at distance d. CISPR 32 gives both a 10 m and a 3 m column below 1 GHz:
 * the column equal to d is used, otherwise the 10 m column (3 m above 1 GHz, where only 3 m is given).
 * FCC tables have one distance (Class B 3 m, Class A 10 m). The caller scales the measured level from d to
 * refDist at 20 dB/decade (FCC §15.31(f)(1); inverse distance in the far field).
 */
export function radiatedLimit(std: string, f: number, det: Det, d: number): RadLimit | null {
  let ids: string[];
  if (std.startsWith('cispr32')) {
    const near = Math.abs(d - 3) < 1e-9;
    const far = Math.abs(d - 10) < 1e-9;
    ids = f > 1000 * M + 1e-3 ? [`${std}-3`] : near ? [`${std}-3`] : far ? [`${std}-10`] : [`${std}-10`];
  } else ids = [`${std}-rad`];
  const table = TABLES[ids[0]];
  if (!table) return null;
  const v = limitAt(table, f, det);
  return v == null ? null : { value: v, table, refDist: table.dist! };
}

/**
 * Fast version of radiatedLimit for many frequencies: the limit referred to the measurement distance d
 * (dBµV/m at d), QP up to 1 GHz and average above, or null where no limit applies.
 */
export function radiatedLimitFn(std: string, d: number): (f: number) => number | null {
  const pick = (f: number, det: Det) => radiatedLimit(std, f, det, d);
  const lo = pick(100e6, 'qp');
  const hi = pick(2e9, 'av');
  const shiftLo = lo ? -distCorr(d, lo.refDist) : 0;
  const shiftHi = hi ? -distCorr(d, hi.refDist) : 0;
  // flatten to plain arrays once: the radiated tables are piecewise constant, the lower value wins at an edge
  const flatSegs = (t: LimitTable | undefined, det: Det, shift: number) =>
    (t?.segs ?? []).filter((x) => x[det]).map((x) => [x.f0, x.f1, x[det]![0] + shift] as [number, number, number]);
  const sLo = flatSegs(lo?.table, 'qp', shiftLo);
  const sHi = flatSegs(hi?.table, 'av', shiftHi);
  const look = (segs: [number, number, number][], f: number) => {
    let best: number | null = null;
    const eps = 1e-9 * f;
    for (const [a, b, v] of segs) if (f >= a - eps && f <= b + eps && (best == null || v < best)) best = v;
    return best;
  };
  return (f: number) => (f <= 1e9 * (1 + 1e-9) ? look(sLo, f) : look(sHi, f));
}

/** Distance correction (dB) added to a level measured at d to refer it to refDist: 20·log10(d/refDist). */
export const distCorr = (d: number, refDist: number) => 20 * Math.log10(d / refDist);

/**
 * Points for drawing a limit line over [fa, fb] (log f), shifted by `shift` dB. Steps are vertical at
 * segment edges; gaps (no limit) get a NaN point, which the plot draws as a break. Overlapping bands
 * (CISPR 25 TV I and FM) show the lower limit, as limitAt does.
 */
export function limitLine(table: LimitTable, det: Det | 'gov', fa: number, fb: number, shift = 0): { x: number[]; y: number[] } {
  const look = (f: number) => (det === 'gov' ? governingAt(table, f)?.lim ?? null : limitAt(table, f, det));
  const edges = [...new Set([fa, fb, ...table.segs.flatMap((s) => [s.f0, s.f1])].filter((f) => f >= fa && f <= fb))].sort((a, b) => a - b);
  const x: number[] = [];
  const y: number[] = [];
  const d = 1e-7;
  for (let i = 0; i + 1 < edges.length; i++) {
    const a = edges[i];
    const b = edges[i + 1];
    const mid = Math.sqrt(a * b);
    const vm = look(mid);
    if (vm == null) {
      if (x.length && Number.isFinite(y[y.length - 1])) {
        x.push(mid);
        y.push(NaN);
      }
      continue;
    }
    const lo = a * (1 + d);
    const hi = b * (1 - d);
    const sloped = Math.abs(look(lo)! - look(hi)!) > 1e-9;
    const k = sloped ? 16 : 1;
    for (let j = 0; j <= k; j++) {
      const f = lo * (hi / lo) ** (j / k);
      x.push(f);
      y.push(look(f)! + shift);
    }
  }
  while (x.length && !Number.isFinite(y[y.length - 1])) {
    x.pop();
    y.pop();
  }
  return { x, y };
}
