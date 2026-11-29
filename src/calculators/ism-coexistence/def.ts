/** 2.4 GHz ISM coexistence — calculator definition (channel plans, overlaps, recommendations). DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { BAND, type Signal, type WifiWidth, WIDTH, bleFc, btFc, guard, maskAtVictim, maskTrace, wifiSignal, zbFc } from './model';

export const ID = 'rf/ism-coexistence';

export interface WifiNet {
  ch: number;
  width: WifiWidth;
}

export interface IsmState {
  wifi: WifiNet[];
  airtime: number;
  zbOn: boolean;
  zbCh: number;
  bleOn: boolean;
  btOn: boolean;
  rej: number;
}

export const defaults = (): IsmState => ({
  wifi: [
    { ch: 1, width: 'ofdm20' },
    { ch: 6, width: 'ofdm20' },
    { ch: 11, width: 'ofdm20' },
  ],
  airtime: 30,
  zbOn: true,
  zbCh: 25,
  bleOn: true,
  btOn: false,
  rej: 20,
});

export const WIDTH_LABEL: Record<WifiWidth, string> = {
  dsss: '802.11b DSSS, 22 MHz',
  g20: '802.11g OFDM, 20 MHz',
  ofdm20: 'n/ax OFDM, 20 MHz',
  ht40p: 'n/ax 40 MHz, 2nd above',
  ht40m: 'n/ax 40 MHz, 2nd below',
};
const SHORT: Record<WifiWidth, string> = { dsss: 'b', g20: 'g', ofdm20: '20', ht40p: '40+', ht40m: '40−' };

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Wi-Fi networks',
    fields: [
      {
        kind: 'list',
        key: 'wifi',
        addLabel: 'Add Wi-Fi network',
        minItems: 0,
        maxItems: 6,
        itemTitle: (s, i) => `${i + 1} · Wi-Fi channel ${s.ch}`,
        create: (prev) => ({ ch: prev ? Math.min(13, (prev.ch as number) + 5) : 6, width: prev?.width ?? 'ofdm20' }),
        fields: [
          {
            kind: 'group',
            fields: [
              { kind: 'number', key: 'ch', symbol: 'n', label: 'Channel', integer: true, min: 1, max: 14, limitNote: 'The 2.4 GHz Wi-Fi channels are numbered 1 to 14 (2412–2484 MHz).', help: 'Primary channel number: centre 2407 + 5n MHz (channel 14: 2484 MHz).' },
              { kind: 'select', key: 'width', label: 'Mode', options: (Object.keys(WIDTH_LABEL) as WifiWidth[]).map((k) => ({ value: k, label: WIDTH_LABEL[k] })), help: 'DSSS (802.11b, 22 MHz mask), OFDM 20 MHz (802.11g, or n/ax with its deeper −45 dBr floor), or a 40 MHz channel with the second 20 MHz above (+) or below (−) the primary.' },
            ],
          },
        ],
      },
      { kind: 'number', key: 'airtime', symbol: 'a', label: 'Wi-Fi airtime', suffix: '%', min: 0, max: 100, limitNote: 'Airtime is the share of time a network transmits, 0 to 100 %.', help: 'Share of time each Wi-Fi network is on the air (busy office 20–50 %). Only used for the hop-collision estimate.' },
    ],
  },
  {
    kind: 'section',
    title: 'Other systems',
    fields: [
      { kind: 'toggle', key: 'zbOn', label: '802.15.4 / Zigbee / Thread', on: 'In use', off: 'No' },
      { kind: 'number', key: 'zbCh', symbol: 'k', label: '802.15.4 channel', integer: true, min: 11, max: 26, visible: (_s, r) => !!r.zbOn, limitNote: 'In the 2.4 GHz band the 802.15.4 channels are numbered 11 to 26 (2405–2480 MHz).', help: 'Centre 2405 + 5(k − 11) MHz, 2 MHz wide, 5 MHz apart.' },
      { kind: 'toggle', key: 'bleOn', label: 'Bluetooth LE', on: 'In use', off: 'No', help: '40 channels 2 MHz apart: advertising on 37/38/39 (2402, 2426, 2480 MHz), data hopping over 0–36.' },
      { kind: 'toggle', key: 'btOn', label: 'Bluetooth Classic', on: 'In use', off: 'No', help: 'BR/EDR: 79 channels of 1 MHz (2402–2480 MHz), hopping 1600 times a second.' },
      { kind: 'number', key: 'rej', symbol: 'A_min', label: 'Rejection for “clear”', suffix: 'dB', min: 0, max: 60, limitNote: 'The rejection is how far an interferer’s mask must be down inside a channel, 0 to 60 dB.', help: 'A channel counts as clear when every other chosen signal’s transmit mask is at least this far down anywhere inside it. 20 dB: the OFDM mask at 11 MHz from its centre.' },
    ],
  },
];

const fmtMHz = (f: number) => `${+f.toFixed(1)} MHz`;
const fmtDb = (d: number) => (d <= -59.5 ? '< −60 dBr' : d >= 0 ? '0 dBr' : `−${(-d).toFixed(0)} dBr`);
const pct = (x: number) => `${+(x * 100).toPrecision(3)} %`;
const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

type Verdict = 'pass' | 'warn' | 'fail';
const VERDICT_TEXT: Record<Verdict, string> = { pass: 'clear', warn: 'near', fail: 'overlap' };

export function compute(st: IsmState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function checkInt(v: unknown, lo: number, hi: number, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new InputError(`${name} must be a whole number from ${lo} to ${hi}.`, [`The channel plan of this system numbers its channels ${lo} to ${hi}. Enter one of those numbers.`]);
  return v;
}

function run(st: IsmState): CalcReport {
  const s: IsmState = { ...defaults(), ...st };
  if (!Array.isArray(s.wifi)) throw new InputError('The Wi-Fi network list is not a list.', ['Send the Wi-Fi networks as a list of { ch, width } items.']);
  if (typeof s.airtime !== 'number' || !(s.airtime >= 0 && s.airtime <= 100)) throw new InputError('Wi-Fi airtime must be from 0 to 100 %.', ['Airtime is the share of time a network transmits.']);
  if (typeof s.rej !== 'number' || !(s.rej >= 0 && s.rej <= 60)) throw new InputError('Rejection for “clear” must be from 0 to 60 dB.', ['It sets how far an interferer’s mask must be down inside a channel for it to count as clear.']);
  const warnings: string[] = [];
  const notes: string[] = [];
  const wifi: Signal[] = s.wifi.map((w, i) => {
    const ch = checkInt(w?.ch, 1, 14, `Wi-Fi network ${i + 1}: channel`);
    if (!(w.width in WIDTH_LABEL)) throw new InputError(`Wi-Fi network ${i + 1}: unknown mode “${String(w.width)}”.`, ['Choose DSSS, OFDM 20 MHz or one of the 40 MHz modes.']);
    const g = wifiSignal(ch, w.width);
    return { name: `Wi-Fi ${ch}${w.width === 'ofdm20' ? '' : ` (${SHORT[w.width]})`}`, sys: 'wifi', mask: w.width, fc: g.fc, width: g.width };
  });
  const zbCh = s.zbOn ? checkInt(s.zbCh, 11, 26, '802.15.4 channel') : 0;
  const thr = -s.rej;

  // ── Wi-Fi validity checks (warnings, not errors: the plan is still analysed)
  s.wifi.forEach((w, i) => {
    const g = wifi[i];
    if (g.fc - g.width / 2 < BAND.lo || g.fc + g.width / 2 > BAND.hi)
      warnings.push(`${g.name} occupies ${fmtMHz(g.fc - g.width / 2)}–${fmtMHz(g.fc + g.width / 2)}, past the 2400–2483.5 MHz band edge. ${w.width === 'ht40p' ? 'Put the second 20 MHz below the primary (40−) or use a primary channel of 9 or lower.' : w.width === 'ht40m' ? 'Put the second 20 MHz above the primary (40+) or use a primary channel of 5 or higher.' : 'Use a lower channel number.'}`);
    if (w.ch === 14 && w.width !== 'dsss') warnings.push('Channel 14 (2484 MHz) is defined for 802.11b DSSS only, and only in Japan.');
  });
  if (s.wifi.some((w) => w.ch >= 12)) notes.push('Channels 12–14 are not permitted in every region: check the local rules.');

  // ── Wi-Fi vs Wi-Fi
  const pairs: { a: Signal; b: Signal }[] = [];
  for (let i = 0; i < wifi.length; i++) for (let j = i + 1; j < wifi.length; j++) pairs.push({ a: wifi[i], b: wifi[j] });
  for (const { a, b } of pairs) {
    const g = guard(a, b);
    if (Math.abs(a.fc - b.fc) < 1e-9) notes.push(`${a.name} and ${b.name} share a channel: they take turns (CSMA), which halves the airtime each gets but causes few collisions.`);
    else if (g < 0) warnings.push(`${a.name} and ${b.name} partly overlap (${fmtMHz(-g)} of shared spectrum): each hears the other as noise rather than deferring to it, the worst case. Use channels 1, 6 and 11, which are 25 MHz apart.`);
  }

  // ── a victim band against every chosen Wi-Fi network (and the other non-Wi-Fi signals)
  const zb: Signal | null = s.zbOn ? { name: `802.15.4 ch ${zbCh}`, sys: 'zb', mask: 'zb', fc: zbFc(zbCh), width: WIDTH.zb } : null;
  const judge = (v: { fc: number; width: number }, against: Signal[]): { verdict: Verdict; worst: Signal | null; g: number; m: number } => {
    let worst: Signal | null = null;
    let g = Infinity;
    let m = -Infinity;
    for (const i of against) {
      const gi = guard(i, v);
      const mi = maskAtVictim(i, v);
      if (gi < g) g = gi;
      if (mi > m || (mi === m && gi < guard(worst ?? i, v))) {
        m = mi;
        worst = i;
      }
    }
    const verdict: Verdict = !against.length ? 'pass' : g < 0 ? 'fail' : m > thr ? 'warn' : 'pass';
    return { verdict, worst, g, m };
  };

  const results: ResultItem[] = [];
  const tables: TableSpec[] = [];

  // 802.15.4 table: all 16 channels against the Wi-Fi plan
  const zbRows = Array.from({ length: 16 }, (_, i) => {
    const k = 11 + i;
    const v = { fc: zbFc(k), width: WIDTH.zb };
    return { k, fc: v.fc, ...judge(v, wifi) };
  });
  const zbClear = zbRows.filter((r) => r.verdict === 'pass').sort((a, b) => a.m - b.m || b.g - a.g);
  const clearList = zbClear.map((r) => r.k).sort((a, b) => a - b);
  if (s.zbOn && zb) {
    const me = zbRows[zbCh - 11];
    results.push(
      item('zbGuard', `802.15.4 channel ${zbCh}`, wifi.length ? +me.g.toFixed(3) : null, 'MHz', !wifi.length ? 'no Wi-Fi chosen' : me.verdict === 'fail' ? `inside ${me.worst!.name}` : `${VERDICT_TEXT[me.verdict]} · ${fmtMHz(me.g)} gap`, {
        symbol: 'k',
        primary: true,
        tone: me.verdict === 'fail' ? 'fail' : me.verdict === 'warn' ? 'warn' : 'pass',
        note: `${fmtMHz(me.fc)}${wifi.length ? ` · Wi-Fi mask ${fmtDb(me.m)} in band` : ''}`,
      }),
    );
    if (wifi.length && me.verdict !== 'pass') {
      const alt = clearList.length ? `Channels clear of the chosen Wi-Fi by at least ${s.rej} dB: ${clearList.join(', ')}.` : `No 802.15.4 channel is ${s.rej} dB clear of this Wi-Fi plan; move a Wi-Fi network or accept a lower rejection.`;
      warnings.push(`802.15.4 channel ${zbCh} (${fmtMHz(me.fc)}) ${me.verdict === 'fail' ? `lies inside ${me.worst!.name}` : `is only ${fmtMHz(me.g)} from ${me.worst!.name}, whose mask is still ${fmtDb(me.m)} there`}. ${alt}`);
    }
    if (zbCh === 26) notes.push('802.15.4 channel 26 (2480 MHz) is 3.5 MHz from the 2483.5 MHz band edge, so many radios lower their power there to meet the band-edge emission limit.');
  }
  results.push(item('zbBest', '802.15.4 channels clear', clearList.join(', ') || 'none', '', clearList.length ? clearList.join(', ') : 'none', { symbol: 'k', primary: s.zbOn, group: s.zbOn ? undefined : 'Recommendations', note: zbClear.length ? `best: ${zbClear.slice(0, 4).map((r) => r.k).join(', ')} (lowest Wi-Fi mask)` : `none ${s.rej} dB clear` }));
  tables.push({
    id: 'zb',
    title: '802.15.4 channels vs the Wi-Fi plan',
    columns: [
      { key: 'k', label: 'Channel', align: 'right' },
      { key: 'fc', label: 'Centre', unit: 'MHz', align: 'right' },
      { key: 'nearest', label: 'Nearest Wi-Fi' },
      { key: 'gap', label: 'Gap', unit: 'MHz', align: 'right' },
      { key: 'mask', label: 'Wi-Fi mask in band', unit: 'dBr', align: 'right' },
      { key: 'verdict', label: 'Verdict' },
    ],
    rows: zbRows.map((r) => ({ k: r.k, fc: r.fc, nearest: r.worst?.name ?? '—', gap: Number.isFinite(r.g) ? r.g : null, mask: Number.isFinite(r.m) ? r.m : null, verdict: VERDICT_TEXT[r.verdict] })),
    display: zbRows.map((r) => ({ k: `${r.k}${s.zbOn && r.k === zbCh ? ' ◀' : ''}`, fc: String(r.fc), nearest: r.worst?.name ?? '—', gap: Number.isFinite(r.g) ? r.g.toFixed(1) : '—', mask: Number.isFinite(r.m) ? fmtDb(r.m) : '—', verdict: VERDICT_TEXT[r.verdict] })),
    rowTones: zbRows.map((r) => r.verdict),
    note: `Overlap: the 2 MHz channel touches a Wi-Fi occupied band. Near: no overlap, but a Wi-Fi mask is above −${s.rej} dBr somewhere in the channel. Clear: every Wi-Fi mask is at least ${s.rej} dB down.`,
  });

  // BLE: 40 channels; victims of Wi-Fi (and of the 802.15.4 channel)
  const others = (exclude: 'zb' | 'ble' | 'bt'): Signal[] => [...wifi, ...(zb && exclude !== 'zb' ? [zb] : [])];
  if (s.bleOn) {
    const rows = Array.from({ length: 40 }, (_, idx) => {
      const v = { fc: bleFc(idx), width: WIDTH.ble };
      return { idx, fc: v.fc, adv: idx >= 37, ...judge(v, others('ble')) };
    }).sort((a, b) => a.fc - b.fc);
    const adv = rows.filter((r) => r.adv);
    const advClear = adv.filter((r) => r.verdict !== 'fail').length;
    const data = rows.filter((r) => !r.adv);
    const dataHit = data.filter((r) => r.verdict === 'fail');
    results.push(item('advClear', 'BLE advertising not overlapped', advClear, '', `${advClear} of 3`, { symbol: '37/38/39', primary: true, tone: advClear === 3 ? 'pass' : advClear === 0 ? 'fail' : 'warn', note: adv.map((r) => `${r.idx}: ${VERDICT_TEXT[r.verdict]}`).join(' · ') }));
    results.push(item('bleHit', 'BLE data channels overlapped', dataHit.length, '', `${dataHit.length} of 37`, { symbol: 'n_ov', primary: true, note: `${37 - dataHit.length} left for the channel map` }));
    for (const r of adv.filter((x) => x.verdict === 'fail')) warnings.push(`BLE advertising channel ${r.idx} (${fmtMHz(r.fc)}) lies inside ${r.worst!.name}: discovery and connection set-up on it suffer while that network is busy.${r.worst!.sys === 'zb' ? ` Move the 802.15.4 network to a channel at least 3 MHz from ${fmtMHz(r.fc)}.` : ''}`);
    tables.push({
      id: 'ble',
      title: 'Bluetooth LE channels',
      columns: [
        { key: 'idx', label: 'Index', align: 'right' },
        { key: 'fc', label: 'Centre', unit: 'MHz', align: 'right' },
        { key: 'use', label: 'Use' },
        { key: 'nearest', label: 'Nearest' },
        { key: 'gap', label: 'Gap', unit: 'MHz', align: 'right' },
        { key: 'verdict', label: 'Verdict' },
      ],
      rows: rows.map((r) => ({ idx: r.idx, fc: r.fc, use: r.adv ? 'advertising' : 'data', nearest: r.worst?.name ?? '—', gap: Number.isFinite(r.g) ? r.g : null, verdict: VERDICT_TEXT[r.verdict] })),
      display: rows.map((r) => ({ idx: String(r.idx), fc: String(r.fc), use: r.adv ? 'advertising' : 'data', nearest: r.worst?.name ?? '—', gap: Number.isFinite(r.g) ? r.g.toFixed(1) : '—', verdict: VERDICT_TEXT[r.verdict] })),
      rowTones: rows.map((r) => r.verdict),
      note: 'In frequency order. A data channel marked overlap is the one to leave out of the channel map (adaptive frequency hopping does this automatically).',
    });
    // hop collision estimate (uniform hopping over all 37 data channels, no channel map)
    const a = s.airtime / 100;
    const pHit = data.reduce((acc, r) => acc + (1 - (1 - a) ** wifi.filter((w) => guard(w, { fc: r.fc, width: WIDTH.ble }) < 0).length), 0) / 37;
    results.push(item('pBle', 'BLE hop into busy Wi-Fi', pHit, '', pct(pHit), { symbol: 'P_hit', group: 'Hop collisions, no channel map', note: `uniform hopping over 37 data channels, airtime ${s.airtime} %` }));
  }
  if (s.btOn) {
    const ch = Array.from({ length: 79 }, (_, k) => ({ k, fc: btFc(k), width: WIDTH.bt }));
    const hits = ch.map((c) => wifi.filter((w) => guard(w, c) < 0).length);
    const nHit = hits.filter((h) => h > 0).length;
    results.push(item('btHit', 'Bluetooth Classic channels overlapped', nHit, '', `${nHit} of 79`, { symbol: 'n_ov', primary: true, note: `${79 - nHit} left for adaptive hopping` }));
    const a = s.airtime / 100;
    const p = hits.reduce((acc, h) => acc + (1 - (1 - a) ** h), 0) / 79;
    results.push(item('pBt', 'Classic hop into busy Wi-Fi', p, '', pct(p), { symbol: 'P_hit', group: 'Hop collisions, no channel map', note: `uniform hopping over 79 channels, airtime ${s.airtime} %` }));
  }

  // Wi-Fi networks
  wifi.forEach((w, i) => {
    const ov = wifi.filter((x, j) => j !== i && guard(x, w) < 0).map((x) => x.name);
    results.push(item(`wifi.${i}.fc`, w.name, w.fc, 'MHz', `${fmtMHz(w.fc - w.width / 2)} – ${fmtMHz(w.fc + w.width / 2)}`, { group: 'Wi-Fi occupied bands', note: `centre ${fmtMHz(w.fc)}${ov.length ? ` · overlaps ${ov.join(', ')}` : ''}` }));
  });

  // all chosen signals, pairwise
  const chosen: Signal[] = [...wifi, ...(zb ? [zb] : []), ...(s.bleOn ? [37, 38, 39].map((i): Signal => ({ name: `BLE adv ${i}`, sys: 'ble', mask: 'ble', fc: bleFc(i), width: WIDTH.ble })) : [])];
  const pr: { a: Signal; b: Signal; g: number; mab: number; mba: number }[] = [];
  for (let i = 0; i < chosen.length; i++)
    for (let j = i + 1; j < chosen.length; j++) {
      const a = chosen[i];
      const b = chosen[j];
      if (a.sys === 'ble' && b.sys === 'ble') continue;
      pr.push({ a, b, g: guard(a, b), mab: maskAtVictim(a, b), mba: maskAtVictim(b, a) });
    }
  pr.sort((x, y) => x.g - y.g);
  const tone = (p: (typeof pr)[number]): Verdict => (p.g < 0 ? 'fail' : Math.max(p.mab, p.mba) > thr ? 'warn' : 'pass');
  tables.unshift({
    id: 'pairs',
    title: 'Chosen signals, pair by pair',
    columns: [
      { key: 'a', label: 'Signal A' },
      { key: 'b', label: 'Signal B' },
      { key: 'df', label: 'Spacing', unit: 'MHz', align: 'right' },
      { key: 'gap', label: 'Gap', unit: 'MHz', align: 'right' },
      { key: 'mab', label: 'A’s mask in B', unit: 'dBr', align: 'right' },
      { key: 'mba', label: 'B’s mask in A', unit: 'dBr', align: 'right' },
    ],
    rows: pr.map((p) => ({ a: p.a.name, b: p.b.name, df: Math.abs(p.a.fc - p.b.fc), gap: p.g, mab: p.mab, mba: p.mba })),
    display: pr.map((p) => ({ a: p.a.name, b: p.b.name, df: Math.abs(p.a.fc - p.b.fc).toFixed(1), gap: p.g.toFixed(1), mab: fmtDb(p.mab), mba: fmtDb(p.mba) })),
    rowTones: pr.map(tone),
    note: `Gap: spectrum between the two occupied bands (negative = shared). Mask: the highest level of one transmitter’s spectral mask inside the other’s channel, relative to its own in-band level. Clear (green) when both masks are at least ${s.rej} dB down.`,
  });

  if (!chosen.length && !s.btOn) notes.unshift('Nothing is selected: add a Wi-Fi network or switch on another system.');
  notes.push(
    'Masks are the standards’ worst-case transmit limits (real transmitters are usually cleaner). Bluetooth limits are absolute (dBm) and are shown relative to a 0 dBm transmitter.',
    'Occupied widths: Wi-Fi 22 MHz (DSSS) or the 0 dBr width of the OFDM mask, 18 MHz (20 MHz channel) or 38 MHz (40 MHz); 802.15.4 and BLE 2 MHz; Bluetooth Classic 1 MHz. Receiver selectivity, power levels and distance are not modelled.',
  );
  const nw = wifi.length;
  const summary = `${nw ? `Wi-Fi ${wifi.map((w) => w.name.replace('Wi-Fi ', '')).join(', ')}` : 'no Wi-Fi'}${zb ? ` · 802.15.4 ch ${zbCh}` : ''}${s.bleOn ? ' · BLE' : ''}${s.btOn ? ' · BT Classic' : ''}`;
  return { calc: ID, ok: true, results, graphs: graphs(chosen, s), tables, warnings, notes, summary, details: { signals: chosen, zbClear: clearList } };
}

function graphs(chosen: Signal[], s: IsmState): GraphSpec[] {
  const lo = BAND.lo - 2;
  const hi = BAND.hi + 2;
  const col: Record<Signal['sys'], string> = { wifi: '#1f4e5f', zb: '#c47b17', ble: '#6b5b95', bt: '#2f7d4f' };
  const series = chosen.map((c) => {
    const t = maskTrace(c, lo, hi);
    return { label: c.name, x: t.x.map((f) => f * 1e6), y: t.y, axis: 'db', color: col[c.sys], width: c.sys === 'wifi' ? 2 : 1.6, dash: c.sys === 'ble' ? [4, 2] : undefined };
  });
  if (s.btOn) {
    // the 79 BR/EDR channels drawn as one envelope (each 1 MHz channel at 0 dBr)
    series.push({ label: 'BT Classic (79 ch)', x: [2401.5, 2401.5, 2480.5, 2480.5].map((f) => f * 1e6), y: [-60, 0, 0, -60], axis: 'db', color: col.bt, width: 1.2, dash: [2, 3] });
  }
  if (!series.length) series.push({ label: 'nothing selected', x: [lo * 1e6, hi * 1e6], y: [-60, -60], axis: 'db', color: '#9a8f7a', width: 1, dash: [2, 3] });
  return [
    {
      id: 'spectrum',
      title: '2.4 GHz channel masks',
      subtitle: 'transmit mask limits, relative to each signal’s in-band level',
      x: { label: 'Frequency', unit: 'Hz' },
      y: [{ id: 'db', label: 'Mask', unit: 'dBr', min: -62, max: 3 }],
      series,
      xRange: [lo * 1e6, hi * 1e6],
      hlines: [{ value: -s.rej, label: `−${s.rej} dBr clear`, axis: 'db', color: '#8b1e1e', dash: [5, 4] }],
      vlines: [
        { value: BAND.lo * 1e6, label: '2400 MHz', color: '#8b1e1e', dash: [5, 4] },
        { value: BAND.hi * 1e6, label: '2483.5 MHz', color: '#8b1e1e', dash: [5, 4] },
      ],
      legend: 'below',
    },
  ];
}

export const def: CalcDef<IsmState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Channel plans and transmit masks from IEEE Std 802.15.4-2006 (§6.1.2, §6.5.3.1, Annex E incl. the 802.11b DSSS mask) and the Bluetooth Core Specification 5.4 (Vol 2 Part A §2, §3.1.2; Vol 6 Part A §2, §3.2.2; Vol 6 Part B §1.4.1); Wi-Fi Fc = 2407 + 5n MHz with the IEEE 802.11 OFDM 20/40 MHz masks. Overlap = occupied bands touching; clear = every other mask at least A_min down in the channel. Hop estimate: uniform hopping, independent Wi-Fi airtime.',
  fields,
  defaults,
  compute,
  examples: [
    { id: 'office', label: 'Wi-Fi 1/6/11 (20 MHz), Zigbee 25, BLE', state: defaults() },
    { id: 'zb15-adv38', label: 'Zigbee 15 lands on BLE advertising 38', state: { wifi: [{ ch: 1, width: 'ofdm20' }, { ch: 6, width: 'ofdm20' }, { ch: 11, width: 'ofdm20' }], airtime: 30, zbOn: true, zbCh: 15, bleOn: true, btOn: false, rej: 20 } },
    { id: 'zb-inside', label: 'Zigbee channel 18 under Wi-Fi 6', state: { wifi: [{ ch: 1, width: 'ofdm20' }, { ch: 6, width: 'ofdm20' }, { ch: 11, width: 'ofdm20' }], airtime: 30, zbOn: true, zbCh: 18, bleOn: true, btOn: false, rej: 20 } },
    { id: 'ht40', label: 'One 40 MHz network (ch 6, 2nd above) + Thread 25', state: { wifi: [{ ch: 6, width: 'ht40p' }], airtime: 40, zbOn: true, zbCh: 25, bleOn: true, btOn: false, rej: 20 } },
    { id: 'legacy-b', label: '802.11b on 1/7/13 (EU) with Bluetooth Classic', state: { wifi: [{ ch: 1, width: 'dsss' }, { ch: 7, width: 'dsss' }, { ch: 13, width: 'dsss' }], airtime: 20, zbOn: false, zbCh: 15, bleOn: false, btOn: true, rej: 20 } },
    { id: 'bad-plan', label: 'Overlapping plan 1/3/6 covers BLE advertising 38', state: { wifi: [{ ch: 1, width: 'ofdm20' }, { ch: 3, width: 'ofdm20' }, { ch: 6, width: 'ofdm20' }], airtime: 30, zbOn: true, zbCh: 20, bleOn: true, btOn: true, rej: 20 } },
  ],
};
