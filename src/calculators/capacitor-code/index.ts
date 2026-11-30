/** Capacitor code — page module: def + theory + a drawing of a leaded disc capacitor with its printed code. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { bestCode, def, type CapCodeState } from './def';
import { theory } from './theory';

/** Physical colours of the part (data, like resistor band colours): a tan-orange ceramic disc with dark print. */
const BODY_FILL = '#d9944a';
const INK = '#1b1b1b';

function drawing(s: CapCodeState, r: CalcReport): SVGSVGElement {
  const W = 440;
  const H = 270;
  const sch = new Schematic(W, H);
  const res = (k: string) => r.results.find((i) => i.key === k);
  const decode = s.mode !== 'encode';
  const cx = 120;
  const cy = 112;
  const rad = 70;
  // leads, then the disc
  sch.wire([[cx - 22, cy + rad - 8], [cx - 22, H - 16]]).wire([[cx + 22, cy + rad - 8], [cx + 22, H - 16]]);
  sch.shape('circle', { cx, cy, r: rad, class: 'sch-body', style: `fill:${BODY_FILL}` });
  // making a code: print the exact one (3-digit when it is exact, else 4-digit) with the tolerance letter
  const made = r.ok && !decode ? bestCode(s.c) : null;
  const code = decode ? String(s.code ?? '').trim() || '?' : made ? made + (s.tol ?? '') : '?';
  sch.text(cx, cy + 6, code, 'cap-code');
  if (String(s.diel ?? '').trim()) sch.text(cx, cy + 34, String(s.diel).trim().toUpperCase(), 'cap-print');
  // readout
  const x0 = 214;
  let y = 46;
  const line = (txt: string, cls: string) => {
    sch.text(x0, y, txt, cls, 'start');
    y += 22;
  };
  if (!r.ok) {
    line('no valid code', 'sch-label hl');
  } else {
    const c = res('c')!;
    line(`C = ${c.display}`, decode ? 'sch-value solved' : 'sch-label');
    const reading = (r.details?.decoded as { reading?: string } | null)?.reading;
    if (decode && reading) line(reading.replace(/ \(.*\)$/, ''), 'sch-hint');
    if (!decode) line(`codes: ${made ? made + (s.tol ?? '') : '—'} · ${res('letterCode')?.display ?? '—'}`, 'sch-value solved');
    const tol = res('tolerance');
    if (tol?.value) line(`${tol.display}`, 'sch-label');
    if (tol?.value && tol.note) line(`(${tol.note})`, 'sch-hint');
    const tr = res('tRange');
    const dc = res('dC');
    const tc = res('tc');
    if (tr && dc) line(`${String(s.diel).trim().toUpperCase()}: ${tr.display}, ${String(dc.value)}`, 'sch-label');
    if (tc) line(`${String(s.diel).trim().toUpperCase()}: ${tc.display}`, 'sch-label');
    const near = res('nearest');
    if (near) line(near.tone === 'pass' ? `standard ${s.eseries} value` : `nearest ${s.eseries}: ${near.display}`, near.tone === 'pass' ? 'sch-hint' : 'sch-hint hl');
  }
  sch.text(cx, H - 4, 'leaded ceramic disc', 'sch-hint');
  const svg = sch.svg();
  svg.querySelectorAll('text.cap-code').forEach((t) => t.setAttribute('style', `font-size:26px;font-weight:600;letter-spacing:1px;fill:${INK}`));
  svg.querySelectorAll('text.cap-print').forEach((t) => t.setAttribute('style', `font-size:14px;fill:${INK}`));
  // the marking is printed on the part: it belongs to the body (parts layer), not to the labels around it
  const parts = svg.querySelector('g.sch-parts');
  if (parts) svg.querySelectorAll('text.cap-code, text.cap-print').forEach((t) => parts.appendChild(t));
  return svg;
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s, r) => drawing(s as CapCodeState, r) },
};
export default mod;
