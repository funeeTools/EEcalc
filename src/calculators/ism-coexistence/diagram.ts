/** 2.4 GHz coexistence — spectrum sketch: Wi-Fi channel shapes, 802.15.4 / BLE / Classic channels coloured by verdict. */

import type { CalcReport, TableSpec } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import type { IsmState } from './def';
import { BAND, bleFc, wifiSignal } from './model';

const F0 = 2398;
const F1 = 2488;
const XL = 24;
const XR = 424;
const X = (f: number) => XL + ((f - F0) * (XR - XL)) / (F1 - F0);
const CLS: Record<string, string> = { pass: 'sch-fill-solved', warn: 'sch-block', fail: 'sch-fill-hl' };

function verdicts(t: TableSpec | undefined, key: string): Map<number, string> {
  const m = new Map<number, string>();
  if (!t?.rowTones) return m;
  t.rows.forEach((r, i) => m.set(r[key] as number, t.rowTones![i] || 'pass'));
  return m;
}

export function ismDiagram(s: IsmState, r: CalcReport): SVGSVGElement {
  const sch = new Schematic(448, 262);
  const zbT = verdicts(r.tables.find((t) => t.id === 'zb'), 'k');
  const bleT = verdicts(r.tables.find((t) => t.id === 'ble'), 'idx');

  // band edges through every row
  for (const f of [BAND.lo, BAND.hi]) sch.shape('line', { x1: X(f), y1: 20, x2: X(f), y2: 214, class: 'sch-dim hl', 'stroke-dasharray': '4 3' }, 'back');

  // ── Wi-Fi: trapezoids, top = occupied band, foot = where the mask reaches about −20…−30 dBr
  sch.text(XL, 16, 'Wi-Fi', 'sch-caption', 'start');
  const yTop = 34;
  const yFoot = 86;
  const placed: [number, string][] = []; // labels; networks with (nearly) the same centre share one label
  (Array.isArray(s.wifi) ? s.wifi : []).forEach((w) => {
    if (!(Number.isInteger(w?.ch) && w.ch >= 1 && w.ch <= 14)) return;
    const g = wifiSignal(w.ch, w.width);
    const foot = w.width === 'dsss' ? 22 : w.width === 'ofdm20' || w.width === 'g20' ? 11 : 21;
    const half = g.width / 2;
    const pts = [
      [X(g.fc - foot), yFoot],
      [X(g.fc - half), yTop],
      [X(g.fc + half), yTop],
      [X(g.fc + foot), yFoot],
    ]
      .map(([x, y]) => `${Math.min(Math.max(x, XL), XR)},${y}`) // clipped at the drawing’s edges (channel 14)
      .join(' ');
    sch.shape('polygon', { points: pts, class: 'xs-cool' }, 'back');
    sch.shape('polygon', { points: pts, class: 'sch-line', fill: 'none' });
    placed.push([X(g.fc), `${w.ch}${w.width === 'ht40p' ? '+' : w.width === 'ht40m' ? '−' : w.width === 'dsss' ? 'b' : w.width === 'g20' ? 'g' : ''}`]);
  });
  placed.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < placed.length; ) {
    let j = i + 1;
    while (j < placed.length && placed[j][0] - placed[j - 1][0] < 26) j++;
    const grp = placed.slice(i, j);
    sch.text(grp.reduce((a, p) => a + p[0], 0) / grp.length, yTop + 16, grp.map((p) => p[1]).join(' / '), 'sch-label sch-halo', 'middle');
    i = j;
  }
  sch.shape('line', { x1: XL, y1: yFoot, x2: XR, y2: yFoot, class: 'sch-line muted' });

  // ── 802.15.4 channels 11…26
  const yZ = 112;
  sch.text(XL, yZ - 8, s.zbOn ? `802.15.4 (in use: ${s.zbCh})` : '802.15.4 channels', 'sch-caption', 'start');
  for (let k = 11; k <= 26; k++) {
    const f = 2405 + 5 * (k - 11);
    const sel = s.zbOn && k === s.zbCh;
    sch.shape('rect', { x: X(f - 1), y: yZ - (sel ? 4 : 0), width: X(f + 1) - X(f - 1), height: 14 + (sel ? 4 : 0), class: `${CLS[zbT.get(k) ?? 'pass']}${sel ? ' solved' : ''}` });
    if ((k - 11) % 1 === 0) sch.text(X(f), yZ + 26, String(k), sel ? 'sch-label' : 'sch-hint', 'middle');
  }

  // ── BLE: 40 channels, advertising taller
  const yB = 162;
  sch.text(XL, yB - 8, s.bleOn ? 'Bluetooth LE (advertising 37 · 38 · 39)' : 'Bluetooth LE channels (not in use)', 'sch-caption', 'start');
  for (let idx = 0; idx < 40; idx++) {
    const f = bleFc(idx);
    const adv = idx >= 37;
    const v = s.bleOn ? bleT.get(idx) ?? 'pass' : 'warn';
    sch.shape('rect', { x: X(f - 0.9), y: yB + (adv ? -2 : 3), width: X(f + 0.9) - X(f - 0.9), height: adv ? 16 : 9, class: CLS[v] });
    if (adv) sch.text(X(f), yB + 28, String(idx), 'sch-label', 'middle');
  }

  // ── Bluetooth Classic: 79 × 1 MHz, overlapped stretches red
  const yC = 202;
  sch.text(XL + 196, yC - 4, s.btOn ? 'Bluetooth Classic, 79 × 1 MHz' : '', 'sch-caption', 'start');
  if (s.btOn) {
    const wifiBands = (Array.isArray(s.wifi) ? s.wifi : []).filter((w) => Number.isInteger(w?.ch)).map((w) => wifiSignal(w.ch, w.width));
    for (let k = 0; k < 79; k++) {
      const f = 2402 + k;
      const hit = wifiBands.some((g) => Math.abs(g.fc - f) < (g.width + 1) / 2);
      sch.shape('rect', { x: X(f - 0.5), y: yC, width: X(f + 0.5) - X(f - 0.5), height: 7, class: hit ? 'sch-fill-hl' : 'sch-fill-solved', 'stroke-width': 0.3 });
    }
  }

  // ── frequency axis
  const yA = 222;
  sch.shape('line', { x1: XL, y1: yA, x2: XR, y2: yA, class: 'sch-line' });
  for (const f of [2400, 2420, 2440, 2460, 2480]) {
    sch.shape('line', { x1: X(f), y1: yA, x2: X(f), y2: yA + 4, class: 'sch-line' });
    sch.text(X(f), yA + 16, String(f), 'sch-hint', 'middle');
  }
  sch.text(XR, yA + 16, 'MHz', 'sch-hint', 'end');
  // legend
  const yL = 252;
  const key = (x: number, cls: string, t: string) => {
    sch.shape('rect', { x, y: yL - 9, width: 10, height: 10, class: cls });
    sch.text(x + 14, yL, t, 'sch-hint', 'start');
  };
  key(XL, 'sch-fill-solved', 'clear');
  key(XL + 60, 'sch-block', `near (mask above −${s.rej} dBr)`);
  key(XL + 230, 'sch-fill-hl', 'overlap');
  return sch.svg();
}
