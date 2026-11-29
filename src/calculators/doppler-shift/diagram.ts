/**
 * Doppler geometry: the station (radar or receiver) at left, the moving target or terminal at right with
 * its velocity vector at angle θ to the line of sight, and the radial component v cos θ along that line.
 * On a satellite pass the line of sight rises at the elevation ε over the local horizon and the earth is
 * drawn under the station.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type DopplerState, U_SPEED } from './def';

const W = 460;
const H = 270;
const DEG = Math.PI / 180;

/** Speed in the unit chosen in the form. */
const inUnit = (v: number, u: string) => `${+(v / (U_SPEED[u] ?? 1)).toPrecision(5)} ${U_SPEED[u] ? u : 'm/s'}`.replace('-', '−');
const hz = (v: number) => `${v > 0 ? '+' : ''}${si(v, 'Hz', 4)}`.replace('-', '−');

export function dopplerDiagram(s: DopplerState, r: CalcReport): SVGSVGElement | null {
  const sch = new Schematic(W, H);
  const failed = !r.ok;
  const tone = (k: string) => (k === s.solveFor ? (failed ? 'hl' : 'solved') : '');
  const shown = (k: string, v: string) => (k === s.solveFor && failed ? '—' : v);
  const det = r.ok ? (r.details as { fd: number; vr: number; cosT: number; theta: number; v: number; f: number }) : undefined;
  const pass = s.geom === 'pass';
  const theta = det ? det.theta : Number.isFinite(s.theta) ? Math.min(180, Math.max(0, s.theta)) : 0;
  const alpha = pass ? Math.min(60, Math.max(6, s.elev)) : 20;
  const SX = 70;
  const SY = 236;
  // the line of sight leaves the antenna feed A at the angle alpha; the target sits on it
  const AX = SX;
  const AY = SY - 30;
  const L = Math.min(250, (AY - (pass ? 130 : 120)) / Math.sin(alpha * DEG));
  const TX = AX + L * Math.cos(alpha * DEG);
  const TY = AY - L * Math.sin(alpha * DEG);

  // ── earth and horizon on a satellite pass
  if (pass) {
    const R = 900;
    const pts: string[] = [];
    for (let x = 0; x <= W; x += 20) pts.push(`${x},${(SY + 2 + R - Math.sqrt(R * R - (x - SX) ** 2)).toFixed(1)}`);
    sch.shape('polygon', { points: `${pts.join(' ')} ${W},${H} 0,${H}`, class: 'xs-sub' }, 'back');
    sch.shape('line', { x1: SX - 40, y1: SY + 2, x2: SX + 130, y2: SY + 2, class: 'sch-dim' }, 'back');
    sch.text(SX + 134, SY + 6, 'horizon', 'sch-hint', 'start');
    // elevation arc
    const ra = 46;
    sch.shape('path', { d: `M ${SX + ra} ${SY + 2} A ${ra} ${ra} 0 0 0 ${SX + ra * Math.cos(alpha * DEG)} ${SY + 2 - ra * Math.sin(alpha * DEG)}`, class: 'sch-dim', fill: 'none' }, 'back');
    sch.text(SX + ra + 6, SY - 6, `ε = ${+s.elev.toPrecision(3)}°`, 'sch-value', 'start');
  }

  // ── station
  sch.antenna(SX, SY - 22, { size: 18 });
  sch.wire([[SX, SY - 22], [SX, SY - 14]]);
  const station = s.mode === 'radar' ? 'Radar' : s.mover === 'rx' ? 'Tx' : 'Rx';
  sch.block(SX - 26, SY - 14, 52, 22, { label: station, tone: '' });
  // ── line of sight and the wave
  sch.shape('line', { x1: AX + 14 * Math.cos(alpha * DEG), y1: AY - 14 * Math.sin(alpha * DEG), x2: TX, y2: TY, class: 'sch-arrow dashed' }, 'back');

  // ── target and its velocity
  if (pass) {
    sch.shape('rect', { x: TX - 6, y: TY - 6, width: 12, height: 12, rx: 2, class: 'sch-block' });
    sch.shape('rect', { x: TX - 22, y: TY - 3, width: 14, height: 6, class: 'sch-block' });
    sch.shape('rect', { x: TX + 8, y: TY - 3, width: 14, height: 6, class: 'sch-block' });
  } else sch.shape('circle', { cx: TX, cy: TY, r: 7, class: 'sch-block' });
  const phi = (alpha + 180 - theta) * DEG;
  const LV = 90;
  const vx = TX + LV * Math.cos(phi);
  const vy = TY - LV * Math.sin(phi);
  const vTone = tone('v');
  sch.arrow([TX, TY], [vx, vy], { tone: vTone, head: 9 });
  // radial component along the line of sight (toward the station when closing)
  const cosT = Math.cos(theta * DEG);
  const ux = -Math.cos(alpha * DEG);
  const uy = Math.sin(alpha * DEG);
  const rx = TX + LV * cosT * ux;
  const ry = TY + LV * cosT * uy;
  if (Math.abs(cosT) > 0.05) sch.arrow([TX, TY], [rx, ry], { tone: tone('fd') || 'muted', head: 8 });
  sch.shape('line', { x1: vx, y1: vy, x2: rx, y2: ry, class: 'sch-dim', 'stroke-dasharray': '2 3' }, 'back');
  // angle arc between the line of sight (toward the station) and the velocity
  const ra = 26;
  const a0 = alpha + 180;
  const a1 = alpha + 180 - theta;
  if (theta > 2) {
    const p0 = [TX + ra * Math.cos(a0 * DEG), TY - ra * Math.sin(a0 * DEG)];
    const p1 = [TX + ra * Math.cos(a1 * DEG), TY - ra * Math.sin(a1 * DEG)];
    sch.shape('path', { d: `M ${p0[0]} ${p0[1]} A ${ra} ${ra} 0 ${theta > 180 ? 1 : 0} 1 ${p1[0]} ${p1[1]}`, class: `sch-dim ${tone('theta')}`.trim(), fill: 'none' }, 'back');
  }
  // θ: beside the target, away from the vectors, for a narrow angle; outside the arc on its bisector otherwise
  const thTxt = `θ = ${shown('theta', `${+theta.toPrecision(3)}°`)}`;
  const thCls = `sch-label sch-halo ${tone('theta')}`.trim();
  if (theta < 40) {
    const left = Math.cos(phi) < 0;
    sch.text(left ? TX + 16 : TX - 16, TY - 14, thTxt, thCls, left ? 'start' : 'end');
  } else {
    const am = (alpha + 180 - theta / 2) * DEG;
    const ca = Math.cos(am);
    sch.text(TX + (ra + 10) * ca, TY - (ra + 10) * Math.sin(am) + (Math.sin(am) > 0 ? -2 : 12), thTxt, thCls, ca > 0.35 ? 'start' : ca < -0.35 ? 'end' : 'middle');
  }
  // the moving end, named by its role
  sch.text(TX + 12, TY + 22, s.mode === 'radar' ? 'target' : s.mover === 'rx' ? 'Rx (moving)' : 'Tx (moving)', 'sch-hint sch-halo', 'start');
  const nx = -Math.sin(phi);
  const ny = -Math.cos(phi); // unit normal of the velocity (screen), pick the upward one
  const up = ny <= 0 ? 1 : -1;
  const lx = Math.min(Math.max(vx + up * nx * 14, 66), W - 66);
  sch.text(lx, Math.max(vy + up * ny * 14 + 4, lx < 250 ? 86 : pass ? 36 : 22), `v = ${shown('v', inUnit(det ? det.v : s.v, s.vUnit))}`, `sch-label sch-halo ${vTone}`.trim(), 'middle');

  // ── headline: a left column, so the vectors (right half, rising) stay clear of it
  sch.text(8, 16, `f = ${shown('f', si(det ? det.f : s.f, 'Hz', 5))}`, `sch-label ${tone('f')}`.trim(), 'start');
  sch.text(8, 33, `f_d = ${det ? hz(det.fd) : shown('fd', hz(s.fd))}`, `sch-label ${tone('fd')}`.trim(), 'start');
  sch.text(8, 49, s.mode === 'radar' ? 'f_d = 2 v cos θ / λ, echo (two-way)' : 'f_d = v cos θ / λ, one-way', 'sch-hint', 'start');
  if (det) sch.text(8, 65, `v_r = v cos θ = ${inUnit(det.vr, s.vUnit)}`, `sch-value ${tone('fd')}`.trim(), 'start');
  if (pass) sch.text(W - 8, 16, `h = ${si(s.alt, 'm', 4)} · cos θ = R cos ε / (R + h)`, 'sch-hint', 'end');
  return sch.svg();
}
