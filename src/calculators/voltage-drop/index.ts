/** Voltage Drop — page module: definition + theory + a sketch of the cable run. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type VdState } from './def';
import { matchSize } from './model';
import { theory } from './theory';

interface Det {
  v: number;
  i: number;
  len: number;
  area: number;
  r: number;
  x: number;
  u: number;
  pct: number;
  nPar: number;
}

const W = 460;
const H = 236;

function drawing(s: VdState, rep: CalcReport): SVGSVGElement {
  const d = rep.ok ? (rep.details as Det | undefined) : undefined;
  const sch = new Schematic(W, H);
  const t = (k: VdState['solveFor']) => (s.solveFor === k ? 'solved' : '');
  const three = s.system === 'ac3';
  const nWires = three ? 3 : 2;
  const x0 = 96;
  const x1 = 352;
  const y0 = 92;
  const gap = three ? 20 : 30;
  // source and load blocks
  const yTop = y0 - 22;
  const hBlk = (nWires - 1) * gap + 44;
  sch.block(14, yTop, 82, hBlk, { label: 'Source', value: [si(s.v, 'V', 4), s.system === 'dc' ? 'DC' : `${three ? '3φ' : '1φ'} ${si(s.f, 'Hz', 3)}`] });
  const iTxt = d ? si(d.i, 'A', 3) : '—';
  sch.block(x1, yTop, 94, hBlk, { label: 'Load', value: [iTxt, s.system === 'dc' ? '' : `PF ${s.pf.toFixed(2)}`].filter(Boolean), tone: t('current') });
  // conductors
  const names = three ? ['L1', 'L2', 'L3'] : s.system === 'dc' ? ['+', '−'] : ['L', 'N'];
  const over = d ? d.pct > s.limit * (1 + 1e-12) : false;
  for (let k = 0; k < nWires; k++) {
    const y = y0 + k * gap;
    sch.wire([[x0, y], [x1, y]], over ? 'hl' : '');
    sch.text(x0 + 8, y - 5, names[k], 'sch-hint', 'start');
  }
  // cable label above, length below
  const zStd = matchSize(s.sizeStd, d ? d.area : s.area);
  const sizeTxt = zStd ? zStd.name : `${+((d ? d.area : s.area) * 1e6).toPrecision(4)} mm²`;
  const nTxt = s.parallel > 1 ? ` · ${s.parallel} in parallel per ${three ? 'phase' : 'conductor'}` : '';
  sch.text((x0 + x1) / 2, y0 - 40, `${sizeTxt} ${s.material === 'cu' ? 'Cu' : 'Al'}${nTxt} · ${s.rBasis === 'annexg' ? 'Annex G ρ₁' : `${+s.temp.toPrecision(4)} °C`}`, `sch-label ${t('size')}`.trim(), 'middle');
  if (d) sch.text((x0 + x1) / 2, y0 - 24, `R′ ${+(d.r * d.nPar * 1e3).toPrecision(3)} Ω/km${s.system !== 'dc' ? ` · X′ ${+(s.x * 1e3).toPrecision(3)} Ω/km` : ''}`, 'sch-value', 'middle');
  const yDim = y0 + (nWires - 1) * gap + 30;
  const LU: Record<string, number> = { m: 1, km: 1e3, ft: 0.3048, cm: 1e-2, mm: 1e-3 };
  const lu = LU[s.lenUnit] ? s.lenUnit : 'm';
  sch.dim([x0, yDim], [x1, yDim], `L ${d ? `${+(d.len / LU[lu]).toPrecision(4)} ${lu}` : '—'} one way`, { off: -16, tone: t('len') });
  // voltages
  const yV = yDim + 44;
  if (d) {
    sch.text(14, yV, `U ${si(d.v, 'V', 4)}`, 'sch-label', 'start');
    sch.text((x0 + x1) / 2, yV, `Δu ${si(d.u, 'V', 3)} = ${d.pct.toFixed(2)} %`, `sch-label ${over ? 'hl' : s.solveFor === 'dropPct' ? 'solved' : ''}`.trim(), 'middle');
    sch.text(W - 14, yV, `U_load ${si(d.v - d.u, 'V', 4)}`, 'sch-label', 'end');
    sch.text((x0 + x1) / 2, yV + 16, `limit ${+s.limit.toPrecision(3)} %${three ? ' · line-to-line' : ''}`, 'sch-hint', 'middle');
  } else sch.text((x0 + x1) / 2, yV, 'no solution', 'sch-hint', 'middle');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: VdState, r) => drawing(s, r) },
};

export default mod;
