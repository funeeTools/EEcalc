/**
 * NR band lookup: global frequency raster, synchronization raster and per-band checks (pure functions).
 *
 *  - NR-ARFCN ↔ F_REF: F_REF = F_REF-Offs + ΔF_Global (N_REF − N_REF-Offs), TS 38.104 V20.1.0 §5.4.2.1,
 *    Table 5.4.2.1-1 (0–3000 MHz: 5 kHz, 0 MHz, 0; 3000–24250 MHz: 15 kHz, 3000 MHz, 600000;
 *    24250–100000 MHz: 60 kHz, 24250.08 MHz, 2016667; N_REF 0…3279165).
 *  - GSCN ↔ SS_REF: TS 38.104 §5.4.3.1, Table 5.4.3.1-1 (above 3 MHz channels): below 3000 MHz
 *    SS_REF = N·1200 kHz + M·50 kHz, GSCN = 3N + (M−3)/2, N = 1…2499, M ∈ {1, 3, 5}; 3000–24250 MHz
 *    SS_REF = 3000 MHz + N·1.44 MHz, GSCN = 7499 + N, N = 0…14756; 24250–100000 MHz SS_REF = 24250.08 MHz +
 *    N·17.28 MHz, GSCN = 22256 + N, N = 0…4383. Table 5.4.3.1-2 (3 MHz channels): SS_REF = N·600 kHz +
 *    M·50 kHz + 300 kHz, GSCN = 26638 + 3N + (M−3)/2 (N = 1…1665, and N = 2388 M ∈ {3, 5}, N = 2389 M = 1).
 *    TS 38.101-1 Table 5.4.3.1-3: GSCN 41637 = 920.73 MHz and 41638 = 921.45 MHz (band n100 only).
 *  - Band n263 GSCN (TS 38.101-2 Table 5.4.3.3-2): 120 kHz SSB 24156 + 6N − 3⌊(N+5)/18⌋, N = 0…137;
 *    480 kHz SSB 24162 + 24N − 12⌊(N+4)/18⌋, N = 0…33.
 *  - Band tables: see bands.ts (TS 38.101-1/-2 V20.1.0, cross-checked against TS 38.104 V20.1.0).
 */

import { ALLOWED_NREF, BANDS, type BandRow, CHANNEL_BW, ENHANCED, N263_NREF, NRB_FR1, NRB_FR2, RASTER, type Range, SS_RASTER, SS_RASTER_3MHZ } from './bands';

export const ARFCN_MAX = 3279165;

/** Global raster parameters (MHz, kHz, N offset, N range). */
const GLOBAL = [
  { fLo: 0, fHi: 3000, dfKhz: 5, fOffs: 0, nOffs: 0, nLo: 0, nHi: 599999 },
  { fLo: 3000, fHi: 24250, dfKhz: 15, fOffs: 3000, nOffs: 600000, nLo: 600000, nHi: 2016666 },
  { fLo: 24250, fHi: 100000, dfKhz: 60, fOffs: 24250.08, nOffs: 2016667, nLo: 2016667, nHi: 3279165 },
];

/** F_REF (MHz) of an NR-ARFCN. */
export function arfcnToMHz(n: number): number {
  const g = GLOBAL.find((x) => n >= x.nLo && n <= x.nHi) ?? GLOBAL[2];
  return g.fOffs + (g.dfKhz / 1000) * (n - g.nOffs);
}

/** Global raster step ΔF_Global (kHz) at an NR-ARFCN. */
export const globalStepKhz = (n: number) => (GLOBAL.find((x) => n >= x.nLo && n <= x.nHi) ?? GLOBAL[2]).dfKhz;

/** The (possibly fractional) NR-ARFCN of a frequency (MHz) on the global raster, and the nearest raster point. */
export function mhzToArfcn(f: number): { exact: number; nearest: number; onRaster: boolean } {
  // the 24250 boundary: 24249.99 MHz is the last 15 kHz point, 24250.08 the first 60 kHz point
  const g = f < 3000 ? GLOBAL[0] : f < 24250.08 - 0.045 ? GLOBAL[1] : GLOBAL[2];
  const exact = g.nOffs + (f - g.fOffs) / (g.dfKhz / 1000);
  let nearest = Math.round(exact);
  nearest = Math.min(Math.max(nearest, g.nLo), g.nHi);
  // a point just across a segment boundary can be nearer (e.g. 24249.995 MHz)
  for (const c of [nearest - 1, nearest + 1]) if (c >= 0 && c <= ARFCN_MAX && Math.abs(arfcnToMHz(c) - f) < Math.abs(arfcnToMHz(nearest) - f)) nearest = c;
  return { exact, nearest, onRaster: Math.abs(arfcnToMHz(nearest) - f) < 1e-7 };
}

export type GscnTable = 'above3' | '3MHz' | 'n100';

/** SS_REF (MHz) of a GSCN, or null when the number is not a valid GSCN. */
export function gscnToMHz(g: number): { f: number; table: GscnTable; n: number; m?: number } | null {
  if (!Number.isInteger(g)) return null;
  if (g >= 2 && g <= 7498) {
    const n = Math.round(g / 3);
    const m = 3 + 2 * (g - 3 * n);
    if (n < 1 || n > 2499) return null;
    return { f: n * 1.2 + m * 0.05, table: 'above3', n, m };
  }
  if (g >= 7499 && g <= 22255) return { f: 3000 + (g - 7499) * 1.44, table: 'above3', n: g - 7499 };
  if (g >= 22256 && g <= 26639) return { f: 24250.08 + (g - 22256) * 17.28, table: 'above3', n: g - 22256 };
  if (g >= 26640 && g <= 31634) {
    const r = g - 26638;
    const n = Math.round(r / 3);
    const m = 3 + 2 * (r - 3 * n);
    if (n < 1 || n > 1665) return null;
    return { f: n * 0.6 + m * 0.05 + 0.3, table: '3MHz', n, m };
  }
  if (g >= 33802 && g <= 33804) {
    const r = g - 26638;
    const n = Math.round(r / 3);
    const m = 3 + 2 * (r - 3 * n);
    if (!((n === 2388 && (m === 3 || m === 5)) || (n === 2389 && m === 1))) return null;
    return { f: n * 0.6 + m * 0.05 + 0.3, table: '3MHz', n, m };
  }
  if (g === 41637) return { f: 920.73, table: 'n100', n: 0 };
  if (g === 41638) return { f: 921.45, table: 'n100', n: 0 };
  return null;
}

/** Nearest GSCN (above-3-MHz table) to a frequency (MHz), with its SS_REF. */
export function mhzToGscn(f: number): { gscn: number; f: number } {
  let best = 2;
  if (f < 3000) {
    // candidates N·1.2 + M·0.05, M ∈ {1, 3, 5}
    const n = Math.min(Math.max(Math.round(f / 1.2), 1), 2499);
    let d = Infinity;
    for (const nn of [n - 1, n, n + 1]) {
      if (nn < 1 || nn > 2499) continue;
      for (const m of [1, 3, 5]) {
        const ff = nn * 1.2 + m * 0.05;
        if (Math.abs(ff - f) < d) {
          d = Math.abs(ff - f);
          best = 3 * nn + (m - 3) / 2;
        }
      }
    }
    // the first 3 GHz+ entry can be nearer just below 3000 MHz
    if (Math.abs(3000 - f) < d) best = 7499;
  } else if (f < 24250.08) {
    best = 7499 + Math.min(Math.max(Math.round((f - 3000) / 1.44), 0), 14756);
    if (best === 22255 && Math.abs(24250.08 - f) < Math.abs(gscnToMHz(best)!.f - f)) best = 22256;
  } else best = 22256 + Math.min(Math.max(Math.round((f - 24250.08) / 17.28), 0), 4383);
  return { gscn: best, f: gscnToMHz(best)!.f };
}

// ── per-band data access ──────────────────────────────────────────────────────

export const findBand = (name: string): BandRow | undefined => {
  const k = name.trim().toLowerCase().replace(/^band\s*/, '').replace(/^n?/, 'n');
  return BANDS.find((b) => b.band === k);
};

export const inRange = (r: Range, n: number) => n >= r[0] && n <= r[2] && (n - r[0]) % r[1] === 0;

export interface RasterHit {
  band: string;
  dir: 'UL' | 'DL';
  rasterKhz: number;
  how: string;
}

/** Channel-raster entries of a band that contain the NR-ARFCN n (normal, list-based and enhanced rasters). */
export function rasterHits(band: string, n: number): RasterHit[] {
  const hits: RasterHit[] = [];
  const rows = RASTER[band] ?? [];
  for (const r of rows) {
    for (const dir of ['UL', 'DL'] as const) {
      const rg = dir === 'UL' ? r.ul : r.dl;
      if (rg && rg !== 'list' && inRange(rg, n)) {
        // n46, n96 and n102 only allow the listed N_REF inside the range
        const lists = ALLOWED_NREF[band];
        if (lists) {
          const bws = Object.entries(lists).filter(([, v]) => v.some(([x, notes]) => x === n && (dir === 'DL' || !notes.includes(1))));
          if (bws.length) hits.push({ band, dir, rasterKhz: r.raster, how: `allowed for ${bws.map(([bw]) => bw).join('/')} MHz` });
        } else hits.push({ band, dir, rasterKhz: r.raster, how: `${rg[0]}–<${rg[1]}>–${rg[2]}` });
      }
      if (rg === 'list' && band === 'n263' && dir === 'DL') {
        const bws = N263_NREF.filter((e) => ((n - e.start) % e.step === 0 && n >= e.start && (n - e.start) / e.step <= e.nMax) || e.extra.includes(n)).map((e) => e.bw);
        if (bws.length) hits.push({ band, dir: 'DL', rasterKhz: r.raster, how: `${bws.join('/')} MHz channels` }, { band, dir: 'UL', rasterKhz: r.raster, how: `${bws.join('/')} MHz channels` });
      }
    }
  }
  const e = ENHANCED[band];
  if (e) {
    for (const dir of ['UL', 'DL'] as const) {
      const rg = dir === 'UL' ? e.ul : e.dl;
      if (rg && inRange(rg, n) && !hits.some((h) => h.dir === dir)) hits.push({ band, dir, rasterKhz: 10, how: `enhanced raster ${rg[0]}–<2>–${rg[2]}${e.mandatory ? '' : ' (UE capability)'}` });
    }
  }
  // de-duplicate (n263 adds one per raster row)
  return hits.filter((h, i) => hits.findIndex((x) => x.dir === h.dir && x.how === h.how) === i);
}

/** n263 120 / 480 kHz SSB GSCN lists (TS 38.101-2 Table 5.4.3.3-2). */
export function n263Gscn(scs: number): number[] {
  if (scs === 120) return Array.from({ length: 138 }, (_, N) => 24156 + 6 * N - 3 * Math.floor((N + 5) / 18));
  if (scs === 480) return Array.from({ length: 34 }, (_, N) => 24162 + 24 * N - 12 * Math.floor((N + 4) / 18));
  return [];
}

export interface SsHit {
  band: string;
  scs: number;
  pattern: string;
  how: string;
}

const SS_RANGE_NOTE: Record<number, string> = { 7: 'channels ≥ 40 MHz', 8: 'channels < 40 MHz', 10: 'channels ≥ 10 MHz', 11: '5 MHz channels' };

/** SS-raster entries of a band that contain GSCN g. */
export function ssHits(band: string, g: number): SsHit[] {
  const out: SsHit[] = [];
  for (const [tab, label] of [[SS_RASTER, ''], [SS_RASTER_3MHZ, '3 MHz channels']] as const) {
    for (const e of (tab as typeof SS_RASTER)[band] ?? []) {
      const why: string[] = [];
      e.ranges.forEach((r, i) => {
        if (inRange(r, g) && (!e.allowed || e.allowed.includes(g))) why.push([label, e.rangeNotes?.[i] ? SS_RANGE_NOTE[e.rangeNotes[i]] ?? '' : ''].filter(Boolean).join(', ') || `${r[0]}–<${r[1]}>–${r[2]}`);
      });
      if (e.list?.includes(g)) why.push(label || 'listed entry');
      if (e.formula && band === 'n263' && n263Gscn(e.scs).includes(g)) why.push('Table 5.4.3.3-2');
      if (why.length) out.push({ band, scs: e.scs, pattern: e.pattern, how: why.join('; ') });
    }
  }
  return out;
}

/** Text summary of a band's SS raster (for the band card). */
export function ssSummary(band: string): string[] {
  const out: string[] = [];
  for (const e of SS_RASTER[band] ?? []) {
    const parts = e.ranges.map((r, i) => `${r[0]}–<${r[1]}>–${r[2]}${e.rangeNotes?.[i] ? ` (${SS_RANGE_NOTE[e.rangeNotes[i]]})` : ''}`);
    if (e.allowed) parts.push(`${e.allowed.length} allowed values`);
    if (e.list) parts.push(e.list.join(', '));
    if (e.formula) parts.push(band === 'n263' ? `${n263Gscn(e.scs).length} values (${e.formula})` : e.formula);
    out.push(`${e.scs} kHz case ${e.pattern}: ${parts.join(', ') || '—'}`);
  }
  for (const e of SS_RASTER_3MHZ[band] ?? []) out.push(`${e.scs} kHz case ${e.pattern}, 3 MHz channels: ${[...e.ranges.map((r) => `${r[0]}–<${r[1]}>–${r[2]}`), ...(e.list ?? [])].join(', ')}`);
  return out;
}

/** N_RB for SCS (kHz) and channel bandwidth (MHz) in the band's frequency range, or null when the pair is not defined. */
export function nrbFor(fr: 'FR1' | 'FR2', scs: number, bwMHz: number): number | null {
  const t = fr === 'FR1' ? NRB_FR1 : NRB_FR2;
  return t[scs]?.[String(bwMHz)] ?? null;
}

/** Whether the band lists (SCS, bandwidth) in Table 5.3.5-1, and the note numbers on that entry. */
export function bandSupports(band: string, scs: number, bwMHz: number): { ok: boolean; notes: number[] } {
  const row = (CHANNEL_BW[band] ?? []).find((r) => r.scs === scs);
  const e = row?.bw.find(([b]) => b === bwMHz);
  return e ? { ok: true, notes: e[1] } : { ok: false, notes: [] };
}

/** Bands whose UL or DL range contains f (MHz, edges included). */
export function bandsAt(f: number): { band: BandRow; dirs: ('UL' | 'DL')[] }[] {
  const out: { band: BandRow; dirs: ('UL' | 'DL')[] }[] = [];
  for (const b of BANDS) {
    const dirs: ('UL' | 'DL')[] = [];
    if (b.ul && f >= b.ul[0] && f <= b.ul[1]) dirs.push('UL');
    if (b.dl && f >= b.dl[0] && f <= b.dl[1]) dirs.push('DL');
    if (dirs.length) out.push({ band: b, dirs });
  }
  return out;
}

/** Band-table notes (Table 5.2-1), in short paraphrase. FR1 numbers; FR2 uses its own note 1. */
export const BAND_NOTE_FR1: Record<number, string> = {
  1: 'a UE meeting n50 also meets n51',
  2: 'a UE meeting n75 also meets n76',
  3: 'no UL for UEs with external vehicle-mounted antennas',
  4: 'a UE meeting n65 also meets n1',
  5: 'follows the n41 requirements; n90 UEs also support n41',
  6: 'UE receives the whole DL band',
  7: 'CA UEs also meet CA_n66B and CA_n66(2A)',
  8: 'China only',
  9: 'variable duplex: UL and DL ranges supported independently',
  10: 'used exclusively for NR V2X sidelink in some regions',
  11: 'unlicensed V2X band; no network deployment expected',
  12: 'USA: 3450–3550 and 3700–3980 MHz only; Canada: 3450–3980 MHz',
  13: 'shared-spectrum channel access (TS 37.213)',
  14: 'only where a region designates it for shared spectrum',
  15: 'only where no other NR/E-UTRA TDD band overlaps in the same area',
  16: 'DL 1526–1536 MHz; UL 1627.5–1637.5 and 1646.5–1656.5 MHz only',
  17: 'CORESET#0 from TS 38.213 Tables 13-5/13-6 regardless of bandwidth',
  19: 'SDL band (RRM test configuration as FDD)',
  21: 'only under ECC Decision (20)02 (FRMCS railway)',
  22: 'UL 1627.5–1637.5 and 1646.5–1656.5 MHz only',
};
export const BAND_NOTE_FR2: Record<number, string> = { 1: 'unlicensed; regional rules apply' };

/** Notes on channel bandwidths (Table 5.3.5-1), short paraphrase. */
export const BW_NOTE_FR1: Record<number, string> = { 3: 'DL only', 4: 'optional', 5: 'SCell in CA/DC only', 7: 'UL position limits', 8: 'UL only', 10: 'sidelink bandwidths elsewhere', 11: 'some 5 MHz positions unusable', 12: 'optional in UL', 13: 'UL position limits' };
export const BW_NOTE_FR2: Record<number, string> = { 1: 'optional' };

export const bandNote = (b: BandRow, n: number) => (b.fr === 'FR1' ? BAND_NOTE_FR1[n] : BAND_NOTE_FR2[n]) ?? `note ${n}`;
