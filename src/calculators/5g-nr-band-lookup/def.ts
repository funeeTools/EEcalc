/** 5G NR band lookup: band ↔ frequency ↔ NR-ARFCN ↔ GSCN from the 3GPP tables. DOM-free, no solve-for. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { BANDS, type BandRow, CHANNEL_BW, ENHANCED, RASTER, SPEC_BS, SPEC_FR1, SPEC_FR2 } from './bands';
import { ARFCN_MAX, BW_NOTE_FR1, BW_NOTE_FR2, arfcnToMHz, bandNote, bandSupports, bandsAt, findBand, globalStepKhz, gscnToMHz, mhzToArfcn, mhzToGscn, nrbFor, rasterHits, ssHits, ssSummary } from './model';

export type Mode = 'band' | 'freq' | 'arfcn' | 'gscn' | 'list';

export interface BandLookupState {
  mode: Mode;
  band: string;
  /** Frequency (Hz) */
  f: number;
  fUnit: string;
  arfcn: number;
  gscn: number;
  duplex: 'all' | 'FDD' | 'TDD' | 'SDL' | 'SUL';
  fr: 'all' | 'FR1' | 'FR2';
  /** Subcarrier spacing (kHz) and channel bandwidth (MHz) for the N_RB check */
  scs: number;
  bw: number;
}

export const defaults = (): BandLookupState => ({ mode: 'band', band: 'n78', f: 3.5e9, fUnit: 'GHz', arfcn: 630000, gscn: 7929, duplex: 'all', fr: 'all', scs: 30, bw: 100 });

const ID = 'rf/5g-nr-band-lookup';
const BWS = [3, 5, 7, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 200, 400, 800, 1600, 2000];
const isMode = (m: Mode) => (s: Record<string, any>) => s.mode === m;
/** FR1 410–7125 MHz, FR2 24250–71000 MHz (TS 38.101-1/-2 Table 5.1-1); null outside. */
const frOfMHz = (fm: number): 'FR1' | 'FR2' | null => (fm >= 410 && fm <= 7125 ? 'FR1' : fm >= 24250 && fm <= 71000 ? 'FR2' : null);

/**
 * Keep the channel section consistent after a band, frequency or mode switch: if the band (Table 5.3.5-1) or the
 * frequency range (Table 5.3.2-1) lacks the chosen SCS × bandwidth, move to the nearest pair it has — same
 * bandwidth with the nearest SCS, else same SCS with the nearest bandwidth, else the band's widest channel.
 */
function snapChannel(s: BandLookupState): void {
  let pairs: [number, number][] = [];
  if (s.mode === 'band') {
    const b = findBand(String(s.band ?? ''));
    if (!b) return;
    pairs = (CHANNEL_BW[b.band] ?? []).flatMap((r) => r.bw.map(([w]) => [r.scs, w] as [number, number]));
  } else if (s.mode === 'freq') {
    const fr = frOfMHz(s.f / 1e6);
    if (!fr) return;
    for (const scs of [15, 30, 60, 120, 480, 960]) for (const bw of BWS) if (nrbFor(fr, scs, bw) != null) pairs.push([scs, bw]);
  } else return;
  if (!pairs.length || pairs.some(([c, w]) => c === s.scs && w === s.bw)) return;
  const oct = (c: number) => Math.abs(Math.log2(c / s.scs));
  const sameBw = pairs.filter(([, w]) => w === s.bw).sort((a, b) => oct(a[0]) - oct(b[0]));
  const sameScs = pairs.filter(([c]) => c === s.scs).sort((a, b) => Math.abs(Math.log(a[1] / s.bw)) - Math.abs(Math.log(b[1] / s.bw)));
  const pick = sameBw[0] ?? sameScs[0] ?? [...pairs].sort((a, b) => b[1] - a[1] || oct(a[0]) - oct(b[0]))[0];
  [s.scs, s.bw] = pick;
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Look up',
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: 'Look up by',
        structural: true,
        options: [
          { value: 'band', label: 'Band (n78)' },
          { value: 'freq', label: 'Frequency → bands' },
          { value: 'arfcn', label: 'NR-ARFCN → frequency' },
          { value: 'gscn', label: 'GSCN → SS-block frequency' },
          { value: 'list', label: 'All bands (filter)' },
        ],
      },
      { kind: 'text', key: 'band', label: 'NR band', maxLength: 8, visible: isMode('band'), help: 'Band number with or without the n: n78, 78, n257.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 0, max: 100e9, visible: isMode('freq'), help: 'Any frequency up to 100 GHz: the page lists every band whose uplink or downlink contains it and the nearest NR-ARFCN and GSCN.', limitNote: 'The NR global raster covers 0 to 100 GHz.' },
      { kind: 'number', key: 'arfcn', symbol: 'N_REF', label: 'NR-ARFCN', integer: true, min: 0, max: ARFCN_MAX, visible: isMode('arfcn'), help: 'Absolute radio-frequency channel number (0 … 3 279 165), as signalled in absoluteFrequencyPointA or ARFCN-ValueNR.', limitNote: 'NR-ARFCN is a whole number from 0 to 3 279 165 (TS 38.104 Table 5.4.2.1-1).' },
      { kind: 'number', key: 'gscn', symbol: 'GSCN', label: 'GSCN', integer: true, min: 2, max: 41638, visible: isMode('gscn'), help: 'Global synchronization channel number of an SS/PBCH block: 2 … 26 639 (channels above 3 MHz), 26 640 … 33 804 (3 MHz channels), 41 637 / 41 638 (n100).', limitNote: 'GSCN runs from 2 to 26 639, plus 26 640–33 804 for 3 MHz channels and 41 637–41 638 for band n100.' },
      {
        kind: 'select',
        key: 'duplex',
        label: 'Duplex mode',
        options: [
          { value: 'all', label: 'All' },
          { value: 'FDD', label: 'FDD' },
          { value: 'TDD', label: 'TDD' },
          { value: 'SDL', label: 'SDL (DL only)' },
          { value: 'SUL', label: 'SUL (UL only)' },
        ],
        visible: isMode('list'),
      },
      {
        kind: 'select',
        key: 'fr',
        label: 'Frequency range',
        options: [
          { value: 'all', label: 'FR1 and FR2' },
          { value: 'FR1', label: 'FR1 (410–7125 MHz)' },
          { value: 'FR2', label: 'FR2 (24.25–71 GHz)' },
        ],
        visible: isMode('list'),
      },
    ],
  },
  {
    kind: 'section',
    title: 'Channel',
    visible: (s) => s.mode === 'band' || s.mode === 'freq',
    fields: [
      { kind: 'select', key: 'scs', label: 'Subcarrier spacing', options: [15, 30, 60, 120, 480, 960].map((v) => ({ value: v, label: `${v} kHz (µ = ${Math.log2(v / 15)})` })), help: 'Numerology of the carrier. FR1: 15, 30, 60 kHz. FR2-1: 60, 120 kHz. FR2-2 (n263): 120, 480, 960 kHz.' },
      { kind: 'select', key: 'bw', label: 'Channel bandwidth', options: BWS.map((v) => ({ value: v, label: `${v} MHz` })), help: 'FR1: 3–100 MHz. FR2: 50–2000 MHz. The page reports N_RB and whether the band supports it.' },
    ],
  },
];

const mhz = (v: number) => `${+v.toFixed(3)} MHz`;
const rng = (r: [number, number] | null) => (r ? `${+r[0].toFixed(3)} – ${+r[1].toFixed(3)} MHz` : '—');
const rangeTxt = (r: unknown) => (Array.isArray(r) ? `${r[0]} – <${r[1]}> – ${r[2]}` : r === 'list' ? 'see list' : '—');

function bandTable(rows: BandRow[], extra?: (b: BandRow) => Record<string, string>, extraCols: { key: string; label: string }[] = []): TableSpec {
  const raster = (b: BandRow) => (RASTER[b.band] ?? []).map((r) => r.raster).join(', ');
  return {
    id: 'bands',
    title: 'NR operating bands',
    columns: [
      { key: 'band', label: 'Band', align: 'left' },
      { key: 'duplex', label: 'Duplex', align: 'left' },
      { key: 'fr', label: 'FR', align: 'left' },
      { key: 'ulLo', label: 'UL low', unit: 'MHz' },
      { key: 'ulHi', label: 'UL high', unit: 'MHz' },
      { key: 'dlLo', label: 'DL low', unit: 'MHz' },
      { key: 'dlHi', label: 'DL high', unit: 'MHz' },
      { key: 'raster', label: 'ΔF_Raster', unit: 'kHz' },
      ...extraCols,
    ],
    rows: rows.map((b) => ({ band: b.band, duplex: b.duplex, fr: b.fr, ulLo: b.ul?.[0] ?? null, ulHi: b.ul?.[1] ?? null, dlLo: b.dl?.[0] ?? null, dlHi: b.dl?.[1] ?? null, raster: raster(b), ...(extra ? extra(b) : {}) })),
    display: rows.map((b) => ({ band: b.band, duplex: b.duplex, fr: b.fr, ulLo: b.ul ? `${+b.ul[0].toFixed(3)}` : '—', ulHi: b.ul ? `${+b.ul[1].toFixed(3)}` : '—', dlLo: b.dl ? `${+b.dl[0].toFixed(3)}` : '—', dlHi: b.dl ? `${+b.dl[1].toFixed(3)}` : '—', raster: raster(b), ...(extra ? extra(b) : {}) })),
    note: `From ${SPEC_FR1} and ${SPEC_FR2}, Table 5.2-1 and Table 5.4.2.3-1.`,
  };
}

export function compute(st: BandLookupState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function channelItems(fr: 'FR1' | 'FR2', s: BandLookupState, band?: BandRow): { items: ResultItem[]; warn?: string } {
  const g = 'Channel';
  const n = nrbFor(fr, s.scs, s.bw);
  if (n == null)
    return {
      items: [{ key: 'nrb', label: 'Resource blocks N_RB', value: null, unit: '', display: '— (not defined)', symbol: 'N_RB', group: g, tone: 'warn', note: `${s.scs} kHz with ${s.bw} MHz is not in ${fr === 'FR1' ? SPEC_FR1 : SPEC_FR2} Table 5.3.2-1` }],
      warn: `${s.scs} kHz SCS with a ${s.bw} MHz channel is not defined for ${fr} (Table 5.3.2-1). ${fr === 'FR1' ? 'FR1 uses 15/30/60 kHz and 3–100 MHz' : 'FR2 uses 60/120 kHz up to 400 MHz, 480/960 kHz from 400 MHz'}.`,
    };
  const btx = n * 12 * s.scs * 1e3;
  const items: ResultItem[] = [
    { key: 'nrb', label: 'Resource blocks N_RB', value: n, unit: '', display: String(n), symbol: 'N_RB', group: g, note: `${s.scs} kHz, ${s.bw} MHz` },
    { key: 'btx', label: 'Transmission bandwidth', value: btx, unit: 'Hz', display: si(btx, 'Hz', 5), symbol: 'N_RB·12·Δf', group: g, note: `${(100 * btx / (s.bw * 1e6)).toFixed(1)} % of the channel` },
  ];
  let warn: string | undefined;
  if (band) {
    const sup = bandSupports(band.band, s.scs, s.bw);
    const notes = sup.notes.map((k) => (band.fr === 'FR1' ? BW_NOTE_FR1[k] : BW_NOTE_FR2[k]) ?? `note ${k}`);
    items.push({ key: 'bwOk', label: `Supported in ${band.band}`, value: sup.ok, unit: '', display: sup.ok ? `yes${notes.length ? ` (${notes.join(', ')})` : ''}` : 'no', group: g, tone: sup.ok ? (notes.length ? 'warn' : 'pass') : 'fail', note: 'Table 5.3.5-1' });
    if (!sup.ok) warn = `${band.band} does not list a ${s.bw} MHz channel with ${s.scs} kHz SCS in Table 5.3.5-1; see the channel-bandwidth table for what it supports.`;
  }
  return { items, warn };
}

function run(st: BandLookupState): CalcReport {
  const s: BandLookupState = { ...st };
  if (!['band', 'freq', 'arfcn', 'gscn', 'list'].includes(s.mode)) s.mode = 'band';
  const warnings: string[] = [];
  const notes: string[] = [];
  const results: ResultItem[] = [];
  const tables: TableSpec[] = [];
  let focus: { lo: number; hi: number; mark?: number; band?: string } = { lo: 3300, hi: 3800 };
  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

  if (s.mode === 'band') {
    const b = findBand(String(s.band ?? ''));
    if (!b) {
      const num = parseInt(String(s.band).replace(/\D/g, ''), 10);
      const near = Number.isFinite(num) ? BANDS.map((x) => x.band).sort((a, c) => Math.abs(+a.slice(1) - num) - Math.abs(+c.slice(1) - num)).slice(0, 4) : [];
      throw new InputError(`There is no NR band "${String(s.band).trim() || ' '}" in TS 38.101-1 or TS 38.101-2 (V20.1.0).`, [
        `NR operating bands are numbered n1 … n115 in FR1 (TS 38.101-1 Table 5.2-1) and n257 … n263 in FR2 (TS 38.101-2 Table 5.2-1); not every number is used.`,
        near.length ? `The nearest defined bands are ${near.join(', ')}. Choose “All bands” to see the full list.` : 'Type a band such as n78, or choose “All bands” to see the full list.',
      ]);
    }
    const span = [b.ul, b.dl].filter(Boolean) as [number, number][];
    focus = { lo: Math.min(...span.map((x) => x[0])), hi: Math.max(...span.map((x) => x[1])), band: b.band };
    const dup = b.duplex === 'FDD' && b.ul && b.dl ? (b.notes.includes(9) ? null : b.dl[0] - b.ul[0]) : null;
    results.push(
      item('duplex', 'Duplex mode', b.duplex, '', `${b.duplex} · ${b.fr}${b.fr === 'FR2' ? (b.dl![0] >= 52600 ? '-2' : '-1') : ''}`, { primary: true, note: b.duplex === 'TDD' ? 'UL and DL share the band' : b.duplex === 'SDL' ? 'supplementary downlink' : b.duplex === 'SUL' ? 'supplementary uplink' : 'paired spectrum' }),
      item('ul', 'Uplink (UE transmit)', b.ul ? (b.ul[0] + b.ul[1]) / 2 * 1e6 : null, 'Hz', rng(b.ul), { primary: true, symbol: 'F_UL', note: b.ul ? `${+(b.ul[1] - b.ul[0]).toFixed(3)} MHz wide` : 'no uplink' }),
      item('dl', 'Downlink (UE receive)', b.dl ? (b.dl[0] + b.dl[1]) / 2 * 1e6 : null, 'Hz', rng(b.dl), { primary: true, symbol: 'F_DL', note: b.dl ? `${+(b.dl[1] - b.dl[0]).toFixed(3)} MHz wide` : 'no downlink' }),
      item('dupSpacing', 'Duplex spacing DL − UL', dup == null ? null : dup * 1e6, 'Hz', dup == null ? (b.notes.includes(9) ? 'variable' : '—') : mhz(dup), { primary: true, note: b.duplex === 'FDD' ? (dup != null && dup < 0 ? 'reversed: DL below UL' : 'fixed') : 'not paired' }),
    );
    const g = 'Channel raster (Table 5.4.2.3-1)';
    // one row per direction (a TDD band shares one), so the ranges stay short enough for a phone
    const rows = (key: string, name: string, ul: unknown, dl: unknown, hz: number, extra: Partial<ResultItem> = {}) => {
      if (rangeTxt(ul) === rangeTxt(dl)) results.push(item(key, `${name}, UL/DL`, hz, 'Hz', rangeTxt(ul), { group: g, ...extra }));
      else {
        if (ul) results.push(item(`${key}Ul`, `${name}, UL`, hz, 'Hz', rangeTxt(ul), { group: g, ...extra }));
        if (dl) results.push(item(`${key}Dl`, `${name}, DL`, hz, 'Hz', rangeTxt(dl), { group: g, ...extra }));
      }
    };
    for (const [i, r] of (RASTER[b.band] ?? []).entries()) rows(`raster${i}`, `ΔF_Raster ${r.raster} kHz`, r.ul, r.dl, r.raster * 1e3);
    const e = ENHANCED[b.band];
    if (e) rows('enh', 'Enhanced 10 kHz', e.ul, e.dl, 10e3, { note: e.mandatory ? 'mandatory' : 'not marked mandatory' });
    const ss = ssSummary(b.band);
    ss.forEach((t, i) => {
      const [head, ...tail] = t.split(': ');
      results.push(item(`ss${i}`, `SSB ${head}`, tail.join(': '), '', `GSCN ${tail.join(': ')}`, { group: 'Synchronization raster (Table 5.4.3.3-1)' }));
    });
    if (!ss.length) results.push(item('ss0', 'SS raster (GSCN)', null, '', b.duplex === 'SUL' ? '— (uplink-only band: no SS block)' : '— (none listed)', { group: 'Synchronization raster (Table 5.4.3.3-1)' }));
    const ch = channelItems(b.fr, s, b);
    results.push(...ch.items);
    if (ch.warn) warnings.push(ch.warn);
    for (const n of b.notes) notes.push(`${b.band}: ${bandNote(b, n)} (Table 5.2-1 note ${n}).`);
    tables.push(bwTable(b));
    const overlap = BANDS.filter((x) => x !== b && [x.ul, x.dl].some((r) => r && span.some((q) => r[0] < q[1] && q[0] < r[1])));
    tables.push({ ...bandTable([b, ...overlap]), title: overlap.length ? `${b.band} and the bands that overlap it` : b.band });
    return finish(s, { results, tables, warnings, notes, focus, summary: `${b.band}: ${b.duplex}, UL ${rng(b.ul)}, DL ${rng(b.dl)}` });
  }

  if (s.mode === 'freq') {
    if (!(s.f >= 0 && s.f <= 100e9)) throw new InputError('Frequency must be between 0 and 100 GHz.', ['The NR global frequency raster (TS 38.104 Table 5.4.2.1-1) is defined from 0 to 100 GHz.']);
    const fm = s.f / 1e6;
    const a = mhzToArfcn(fm);
    const gs = mhzToGscn(fm);
    const hits = bandsAt(fm);
    results.push(
      item('nBands', 'Bands containing f', hits.length, '', hits.length ? hits.map((h) => `${h.band.band} ${h.dirs.join('+')}`).join(', ') : 'none', { primary: true, note: hits.length ? `${hits.length} band${hits.length > 1 ? 's' : ''}` : 'not in any NR band' }),
      item('arfcn', 'Nearest NR-ARFCN', a.nearest, '', String(a.nearest), { primary: true, symbol: 'N_REF', note: a.onRaster ? 'exactly on the global raster' : `F_REF ${mhz(arfcnToMHz(a.nearest))}` }),
      item('gscnNear', 'Nearest GSCN', gs.gscn, '', String(gs.gscn), { primary: true, symbol: 'GSCN', note: `SS_REF ${mhz(gs.f)}` }),
      item('fref', 'F_REF of that NR-ARFCN', arfcnToMHz(a.nearest) * 1e6, 'Hz', mhz(arfcnToMHz(a.nearest)), { group: 'Global raster', note: `ΔF_Global ${globalStepKhz(a.nearest)} kHz` }),
      item('exact', 'Fractional NR-ARFCN of f', a.exact, '', a.exact.toFixed(3), { group: 'Global raster' }),
    );
    const fr = frOfMHz(fm);
    if (fr) {
      const ch = channelItems(fr, s);
      results.push(...ch.items);
      if (ch.warn) warnings.push(ch.warn);
    }
    if (!hits.length) warnings.push(`${mhz(fm)} is not inside any NR operating band of ${SPEC_FR1} / ${SPEC_FR2}.`);
    if (fm > 7125 && fm < 24250) notes.push('Between 7.125 and 24.25 GHz there are no NR bands in this release (FR3 is still being specified).');
    if (fm > 71000) notes.push('Above 71 GHz there is no NR frequency range or band in this release (FR2 ends at 71 GHz); the global raster still numbers it up to 100 GHz.');
    const rows = hits.map((h) => h.band);
    tables.push(bandTable(rows, (b) => {
      const rh = rasterHits(b.band, a.nearest);
      return { dirs: hits.find((h) => h.band === b)!.dirs.join(' + '), onRaster: rh.length ? rh.map((x) => `${x.dir} ${x.rasterKhz} kHz`).join(', ') : 'no' };
    }, [{ key: 'dirs', label: 'f is in' }, { key: 'onRaster', label: `N_REF ${a.nearest} on raster` }]));
    focus = hits.length ? { lo: Math.min(...hits.flatMap((h) => [h.band.ul?.[0] ?? Infinity, h.band.dl?.[0] ?? Infinity])), hi: Math.max(...hits.flatMap((h) => [h.band.ul?.[1] ?? -Infinity, h.band.dl?.[1] ?? -Infinity])), mark: fm } : { lo: fm * 0.9, hi: fm * 1.1 + 1, mark: fm };
    return finish(s, { results, tables, warnings, notes, focus, summary: `${mhz(fm)} · ${hits.length} band${hits.length === 1 ? '' : 's'} · NR-ARFCN ${a.nearest}` });
  }

  if (s.mode === 'arfcn') {
    const n = s.arfcn;
    if (!(Number.isInteger(n) && n >= 0 && n <= ARFCN_MAX)) throw new InputError('NR-ARFCN must be a whole number from 0 to 3 279 165.', ['The NR-ARFCN numbers the points of the global frequency raster from 0 Hz to 100 GHz (TS 38.104 Table 5.4.2.1-1).']);
    const fm = arfcnToMHz(n);
    const inBands = bandsAt(fm);
    const onRaster = BANDS.map((b) => ({ b, h: rasterHits(b.band, n) })).filter((x) => x.h.length);
    results.push(
      item('fref', 'RF reference frequency', fm * 1e6, 'Hz', mhz(fm), { primary: true, symbol: 'F_REF', note: `ΔF_Global ${globalStepKhz(n)} kHz` }),
      item('nBands', 'On the channel raster of', onRaster.length, '', onRaster.length ? onRaster.map((x) => `${x.b.band} ${[...new Set(x.h.map((h) => h.dir))].join('+')}`).join(', ') : 'no band', { primary: true, tone: onRaster.length ? 'pass' : 'warn' }),
      item('inBands', 'Inside the frequency range of', inBands.length, '', inBands.length ? inBands.map((h) => h.band.band).join(', ') : 'no band', { primary: true }),
    );
    for (const x of inBands) if (!onRaster.some((o) => o.b === x.band)) warnings.push(`${fm.toFixed(3)} MHz is inside ${x.band.band} but N_REF ${n} is not on its channel raster (${(RASTER[x.band.band] ?? []).map((r) => `${r.raster} kHz`).join(', ')}).`);
    tables.push(bandTable(inBands.map((h) => h.band), (b) => ({ onRaster: rasterHits(b.band, n).map((h) => `${h.dir} ${h.rasterKhz} kHz (${h.how})`).join('; ') || 'no' }), [{ key: 'onRaster', label: `N_REF ${n} on raster` }]));
    focus = inBands.length ? { lo: Math.min(...inBands.flatMap((h) => [h.band.ul?.[0] ?? Infinity, h.band.dl?.[0] ?? Infinity])), hi: Math.max(...inBands.flatMap((h) => [h.band.ul?.[1] ?? -Infinity, h.band.dl?.[1] ?? -Infinity])), mark: fm } : { lo: fm * 0.9, hi: fm * 1.1 + 1, mark: fm };
    return finish(s, { results, tables, warnings, notes, focus, summary: `NR-ARFCN ${n} = ${mhz(fm)}` });
  }

  if (s.mode === 'gscn') {
    const g = s.gscn;
    const ss = gscnToMHz(g);
    if (!ss)
      throw new InputError(`GSCN ${g} is not a number on the synchronization raster.`, [
        'The GSCN numbers the possible SS-block positions: 2 … 26 639 for channels above 3 MHz (TS 38.104 Table 5.4.3.1-1), 26 640 … 31 634 and 33 802 … 33 804 for 3 MHz channels (Table 5.4.3.1-2), and 41 637 / 41 638 for band n100.',
        'Numbers in the gaps between those ranges are not defined. Enter one inside a range.',
      ]);
    const hits = BANDS.flatMap((b) => ssHits(b.band, g).map((h) => ({ b, h })));
    results.push(
      item('ssref', 'SS-block frequency', ss.f * 1e6, 'Hz', mhz(ss.f), { primary: true, symbol: 'SS_REF', note: ss.table === 'above3' ? (ss.m != null ? `N = ${ss.n}, M = ${ss.m}` : `N = ${ss.n}`) : ss.table === '3MHz' ? `3 MHz channels, N = ${ss.n}, M = ${ss.m}` : 'band n100 entry' }),
      item('nBands', 'Allowed SS raster of', hits.length, '', hits.length ? hits.map((x) => `${x.b.band} (${x.h.scs} kHz, case ${x.h.pattern})`).join(', ') : 'no band', { primary: true, tone: hits.length ? 'pass' : 'warn' }),
    );
    const inB = bandsAt(ss.f).map((x) => x.band).filter((b) => b.dl);
    if (!hits.length) warnings.push(inB.length ? `SS_REF ${mhz(ss.f)} is in the downlink of ${inB.map((b) => b.band).join(', ')}, but GSCN ${g} is not one of their applicable SS-raster entries.` : `SS_REF ${mhz(ss.f)} is not in the downlink of any NR band.`);
    tables.push(bandTable(inB, (b) => ({ ss: ssHits(b.band, g).map((h) => `${h.scs} kHz case ${h.pattern} (${h.how})`).join('; ') || 'no' }), [{ key: 'ss', label: `GSCN ${g} allowed` }]));
    focus = inB.length ? { lo: Math.min(...inB.map((b) => b.dl![0])), hi: Math.max(...inB.map((b) => b.dl![1])), mark: ss.f } : { lo: ss.f * 0.9, hi: ss.f * 1.1 + 1, mark: ss.f };
    return finish(s, { results, tables, warnings, notes, focus, summary: `GSCN ${g} = ${mhz(ss.f)}` });
  }

  // list
  const rows = BANDS.filter((b) => (s.duplex === 'all' || b.duplex === s.duplex) && (s.fr === 'all' || b.fr === s.fr));
  results.push(
    item('count', 'Bands', rows.length, '', String(rows.length), { primary: true, note: `${s.duplex === 'all' ? 'all duplex modes' : s.duplex} · ${s.fr === 'all' ? 'FR1 + FR2' : s.fr}` }),
    item('spec', 'Source', SPEC_FR1, '', `${SPEC_FR1} · ${SPEC_FR2}`, { primary: true }),
  );
  tables.push(bandTable(rows, (b) => ({ notes: b.notes.map((n) => bandNote(b, n)).join('; ') }), [{ key: 'notes', label: 'Notes' }]));
  focus = { lo: Math.min(...rows.flatMap((b) => [b.ul?.[0] ?? Infinity, b.dl?.[0] ?? Infinity])), hi: Math.max(...rows.flatMap((b) => [b.ul?.[1] ?? -Infinity, b.dl?.[1] ?? -Infinity])) };
  return finish(s, { results, tables, warnings, notes, focus, summary: `${rows.length} NR bands` });
}

function bwTable(b: BandRow): TableSpec {
  const rows = CHANNEL_BW[b.band] ?? [];
  const cols = [...new Set(rows.flatMap((r) => r.bw.map(([w]) => w)))].sort((x, y) => x - y);
  const noteTxt = (k: number) => (b.fr === 'FR1' ? BW_NOTE_FR1[k] : BW_NOTE_FR2[k]) ?? `note ${k}`;
  return {
    id: 'bw',
    title: `${b.band} channel bandwidths and N_RB`,
    columns: [{ key: 'scs', label: 'SCS', unit: 'kHz' }, ...cols.map((w) => ({ key: `b${w}`, label: `${w} MHz` }))],
    rows: rows.map((r) => {
      const o: Record<string, number | string | null> = { scs: r.scs };
      for (const w of cols) {
        const e = r.bw.find(([x]) => x === w);
        o[`b${w}`] = e ? nrbFor(b.fr, r.scs, w) : null;
      }
      return o;
    }),
    display: rows.map((r) => {
      const o: Record<string, string> = { scs: String(r.scs) };
      for (const w of cols) {
        const e = r.bw.find(([x]) => x === w);
        o[`b${w}`] = e ? `${nrbFor(b.fr, r.scs, w) ?? '?'}${e[1].length ? '*' : ''}` : '';
      }
      return o;
    }),
    note: `Cells give N_RB (Table 5.3.2-1) for each bandwidth the band supports (Table 5.3.5-1). * = with a note: ${[...new Set(rows.flatMap((r) => r.bw.flatMap(([, n]) => n)))].map((k) => `${noteTxt(k)}`).join(', ') || 'none'}.`,
  };
}

interface Partial0 {
  results: ResultItem[];
  tables: TableSpec[];
  warnings: string[];
  notes: string[];
  focus: { lo: number; hi: number; mark?: number; band?: string };
  summary: string;
}

function finish(s: BandLookupState, p: Partial0): CalcReport {
  p.notes.push(`Band data: ${SPEC_FR1} and ${SPEC_FR2}, cross-checked against ${SPEC_BS}. Raster formulas: TS 38.104 §5.4.2.1 and §5.4.3.1.`);
  const report: CalcReport = { calc: ID, ok: true, results: p.results, tables: p.tables, warnings: p.warnings, notes: p.notes, graphs: graphs(s, p.focus), summary: p.summary };
  report.details = { focus: p.focus, mode: s.mode };
  return report;
}

function graphs(s: BandLookupState, focus: Partial0['focus']): GraphSpec[] {
  // the global raster: F_REF against N_REF, three straight segments
  const segs = [[0, 599999], [600000, 2016666], [2016667, ARFCN_MAX]] as const;
  const colors = ['#1f4e5f', '#c47b17', '#4f8a8b'];
  const series = segs.map(([a, b], i) => ({ label: `ΔF_Global ${[5, 15, 60][i]} kHz`, x: [a, b], y: [arfcnToMHz(a) / 1e3, arfcnToMHz(b) / 1e3], width: 2.2, color: colors[i] }));
  const markers: NonNullable<GraphSpec['markers']> = [];
  let mark: number | null = null;
  if (s.mode === 'arfcn' && Number.isInteger(s.arfcn)) mark = s.arfcn;
  else if (focus.mark != null) mark = mhzToArfcn(focus.mark).nearest;
  else if (focus.band) mark = mhzToArfcn((focus.lo + focus.hi) / 2).nearest;
  if (mark != null) markers.push({ x: mark, y: arfcnToMHz(mark) / 1e3, label: `${mark} = ${+arfcnToMHz(mark).toFixed(2)} MHz` });
  return [
    {
      id: 'raster',
      title: 'Global frequency raster: F_REF vs NR-ARFCN',
      subtitle: 'TS 38.104 Table 5.4.2.1-1',
      x: { label: 'NR-ARFCN', unit: '' },
      y: [{ id: 'f', label: 'F_REF', unit: 'GHz' }],
      series,
      markers,
      legend: 'inside',
    },
  ];
}

export const def: CalcDef<BandLookupState> = {
  id: ID,
  version: '0.1.0',
  method: `Table lookup in ${SPEC_FR1} and ${SPEC_FR2} (Tables 5.2-1 bands, 5.3.2-1 N_RB, 5.3.5-1 channel bandwidths, 5.4.2.3-x channel raster, 5.4.3.3-x SS raster), cross-checked against ${SPEC_BS}; NR-ARFCN ↔ F_REF = F_REF-Offs + ΔF_Global(N_REF − N_REF-Offs) (TS 38.104 §5.4.2.1) and GSCN ↔ SS_REF (TS 38.104 §5.4.3.1). No solve-for: a lookup page.`,
  fields,
  defaults,
  sync: snapChannel,
  compute,
  examples: [
    { id: 'n78', label: 'Band n78 (3.3–3.8 GHz TDD), 30 kHz, 100 MHz → 273 RB', state: defaults() },
    { id: 'f-2140', label: '2140 MHz: in n1, n65 and n66 downlink; 20 MHz at 15 kHz', state: { mode: 'freq', f: 2140e6, fUnit: 'MHz', scs: 15, bw: 20 } },
    { id: 'arfcn-n41', label: 'NR-ARFCN 520110 (2600.55 MHz) on the n41 raster', state: { mode: 'arfcn', arfcn: 520110 } },
    { id: 'gscn-n78', label: 'GSCN 7929: SS block at 3619.2 MHz (n48, n77, n78)', state: { mode: 'gscn', gscn: 7929 } },
    { id: 'n257', label: 'Band n257 (28 GHz), 120 kHz, 400 MHz', state: { mode: 'band', band: 'n257', scs: 120, bw: 400 } },
    { id: 'list-fdd', label: 'All FDD bands', state: { mode: 'list', duplex: 'FDD', fr: 'all' } },
  ],
};
