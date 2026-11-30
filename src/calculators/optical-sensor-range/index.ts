/** Optical Sensor Range — page module: def + theory + the emitter / target / receiver geometry with live values. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { type OsrState, def } from './def';
import { theory } from './theory';

const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** Half-height (px) at the target of a cone of the given half-angle: one compressed, monotonic scale for the beam
 *  and the receiver's view, so a ±3° beam and a ±60° view both read and keep their order. */
const spread = (deg: number) => 8 + 72 * (clamp(deg, 0, 90) / 90) ** 0.6;

export function geometry(st: OsrState, r: CalcReport): SVGSVGElement {
  const s: OsrState = (r.ok && (r.details?.state as OsrState)) || st;
  const det = r.ok ? (r.details as { is: number; snr: number; margin: number }) : null;
  const sch = new Schematic(460, 262);
  const xE = 72;
  const yE = 92;
  const yR = 164;
  const xT = 380;
  // emitter and receiver
  sch.block(24, yE - 14, 48, 28, { label: 'LED', tone: s.solveFor === 'ie' ? 'solved' : '' });
  sch.block(24, yR - 14, 48, 28, { label: 'PD' });
  // beam to half intensity, drawn with a clamped angle so narrow and wide beams both read
  const hb = spread(ok(s.half) ? s.half : 10);
  sch.shape('path', { d: `M ${xE} ${yE} L ${xT} ${yE - hb} M ${xE} ${yE} L ${xT} ${yE + hb}`, class: 'sch-line', fill: 'none', 'stroke-dasharray': '5 3' }, 'back');
  // target: a wall, or a disc scaled against the beam diameter
  const spot = ok(s.d) && ok(s.half) ? 2 * s.d * Math.tan((s.half * Math.PI) / 180) : 1;
  const ht = s.diam == null ? 92 : clamp((hb * s.diam) / spot, 6, 92);
  sch.shape('rect', { x: xT, y: yE - ht, width: 10, height: 2 * ht, class: 'sch-block' });
  sch.text(xT + 16, yE - 4, `ρ ${ok(s.rho) ? s.rho : '?'} %`, 'sch-value', 'start');
  sch.text(xT + 16, yE + 12, s.diam == null ? 'wall' : `D_t ${si(s.diam, 'm', 3)}`, 'sch-value', 'start');
  // receiver field of view, when limited (a lens or tube): its cone toward the target, same angle clamping
  if (ok(s.fov) && s.fov < 90) {
    // the receiver is aimed at the illuminated spot, so its cone is drawn about the line to the target centre
    const hr = spread(s.fov);
    sch.shape('path', { d: `M ${xE} ${yR} L ${xT} ${yE - hr} M ${xE} ${yR} L ${xT} ${yE + hr}`, class: 'sch-line', fill: 'none', 'stroke-dasharray': '1.5 3' }, 'back');
    sch.text(xT + 16, yE + 28, `β ±${s.fov}°`, 'sch-value', 'start');
  }
  // return path to the receiver
  sch.arrow([xT - 2, yE + 6], [xE + 4, yR - 4], { dashed: true });
  // ambient light
  const xs = 250;
  const ys = 22;
  sch.shape('circle', { cx: xs, cy: ys, r: 7, class: 'sch-body', fill: 'none' }, 'back');
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    sch.shape('path', { d: `M ${xs + 10 * Math.cos(a)} ${ys + 10 * Math.sin(a)} L ${xs + 14 * Math.cos(a)} ${ys + 14 * Math.sin(a)}`, class: 'sch-line', fill: 'none' }, 'back');
  }
  sch.text(xs + 20, ys + 4, `E_a ${ok(s.eamb) ? si(s.eamb, 'W/m²', 3) : '?'}`, 'sch-value', 'start');
  // values
  const tIe = s.solveFor === 'ie' ? 'solved' : '';
  sch.text(24, 200, `I_e ${ok(s.ie) && (!tIe || r.ok) ? si(s.ie, 'W/sr', 3) : '?'} · ±${ok(s.half) ? s.half : '?'}°`, `sch-value ${tIe}`.trim(), 'start');
  sch.text(24, 215, `A_r ${ok(s.ar) ? `${+(s.ar * 1e6).toPrecision(3)} mm²` : '?'} · ℛ ${ok(s.resp) ? s.resp : '?'} A/W`, 'sch-value', 'start');
  if (det) {
    sch.text(250, 200, `I_s ${si(det.is, 'A', 3)}`, 'sch-value', 'start');
    sch.text(250, 215, `SNR ${det.snr.toFixed(1)} dB · ${det.margin.toPrecision(3)}×`, `sch-value ${det.margin < 1 - 1e-9 ? 'hl' : ''}`.trim(), 'start');
  }
  const tD = s.solveFor === 'range' ? 'solved' : '';
  sch.dim([xE, 234], [xT, 234], `d ${ok(s.d) && (!tD || r.ok) ? si(s.d, 'm', 3) : '?'}${tD ? ' (max)' : ''}`, { off: -14, tone: tD });
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: OsrState, r) => geometry(s, r) },
};
export default mod;
