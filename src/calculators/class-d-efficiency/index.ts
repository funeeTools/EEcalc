/** Class-D efficiency — page module: definition, theory and the H-bridge / half-bridge with its LC filter and speaker. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import { def, type ClassDState } from './def';
import { theory } from './theory';

interface Details { cond: number; dcr: number; sw: number; coss: number; gate: number; pq: number; eta: number; rds: number; heatAmp: number }

function circuit(s: ClassDState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as unknown as Details) : null;
  const fb = s.bridge !== 'hb';
  const sch = new Schematic(460, 262);
  const yRail = 26;
  const yGnd = 214;
  const yMid = 118;
  const rdsTone = s.solveFor === 'rds' ? 'solved' : '';
  const rdsText = si(d ? d.rds : s.rds, 'Ω', 3);

  // supply rail
  const xL = 96;
  const xR = fb ? 364 : 0;
  sch.wire([[xL - 50, yRail], [fb ? xR + 14 : 300, yRail]]);
  sch.text(xL - 50, yRail - 8, `V_bus ${si(s.vbus, 'V', 3)}`, 'sch-label', 'start');
  sch.wire([[xL - 50, yGnd], [fb ? xR + 14 : 300, yGnd]]);
  sch.ground(xL - 50, yGnd + 4);

  // one leg: high-side and low-side N-MOSFETs, switch node in between
  const leg = (x: number, mirror: boolean, names: [string, string]) => {
    const hi = sch.mosfet(x, yMid - 46, { mirror, label: names[0], tone: rdsTone });
    const lo = sch.mosfet(x, yMid + 46, { mirror, label: names[1], tone: rdsTone });
    sch.wire([hi.d, [hi.d[0], yRail]]).dot(hi.d[0], yRail);
    sch.wire([hi.s, lo.d]);
    sch.wire([lo.s, [lo.s[0], yGnd]]).dot(lo.s[0], yGnd);
    return { node: [hi.s[0], yMid] as [number, number] };
  };
  const a = leg(xL, false, ['Q₁', 'Q₂']);
  sch.dot(a.node[0], a.node[1]);
  const dcr = `DCR ${si(s.dcr, 'Ω', 2)}`;

  if (fb) {
    const b = leg(xR, true, ['Q₃', 'Q₄']);
    sch.dot(b.node[0], b.node[1]);
    // L1 → C1 node, speaker, C2 node ← L2
    const xc1 = 170;
    const xc2 = 280;
    sch.inductor(a.node, [xc1, yMid], { label: 'L', value: dcr });
    sch.inductor([xc2, yMid], b.node, { label: 'L' });
    for (const xc of [xc1, xc2]) {
      sch.capacitor([xc, yMid], [xc, yMid + 52]);
      sch.wire([[xc, yMid + 52], [xc, yGnd]]).dot(xc, yGnd);
      sch.dot(xc, yMid);
    }
    sch.speaker([xc1, yMid], [xc2, yMid], { label: 'R_L', value: si(s.rl, 'Ω', 3) });
    // current path for a positive half cycle: Q1 → L → load → L → Q4
    sch.arrow([xc1 + 6, yMid - 46], [xc2 - 6, yMid - 46], { tone: 'muted' });
  } else {
    const xc = 190;
    const xo = 262;
    sch.inductor(a.node, [xc, yMid], { label: 'L', value: dcr });
    sch.capacitor([xc, yMid], [xc, yMid + 52]);
    sch.wire([[xc, yMid + 52], [xc, yGnd]]).dot(xc, yGnd).dot(xc, yMid);
    sch.wire([[xc, yMid], [xo, yMid]]);
    // single supply: the output idles at V_bus/2, so the speaker returns through a DC-blocking capacitor
    sch.speaker([xo, yMid], [xo, 168], { label: 'R_L', value: si(s.rl, 'Ω', 3) });
    sch.capacitor([xo, 176], [xo, 204], { label: 'C_B', value: 'DC block', polarized: true });
    sch.wire([[xo, 168], [xo, 176]]).wire([[xo, 204], [xo, yGnd]]).dot(xo, yGnd);
  }

  // switches, carrier and result: a centred block above the load (bridge) or to the right (half bridge)
  const etaTone = s.solveFor === 'eta' ? 'solved' : '';
  const lines: [string, string][] = [
    [d ? `η = ${(100 * d.eta).toFixed(1)} %` : 'η = —', `sch-label ${etaTone}`.trim()],
    [`R_DS(on) ${rdsText} each`, `sch-value ${rdsTone}`.trim()],
    ...(fb ? [] : ([[d ? `heat ${si(d.heatAmp, 'W', 3)}` : '', 'sch-value'], [`f_sw ${si(s.fsw, 'Hz', 3)}`, 'sch-value']] as [string, string][])),
  ];
  const x0 = fb ? 225 : 380;
  const y0 = fb ? 46 : 86;
  lines.forEach(([t, c], i) => t && sch.text(x0, y0 + i * 15, t, c));
  if (fb) sch.text(225, 250, `f_sw ${si(s.fsw, 'Hz', 3)}`, 'sch-value');
  return sch.svg();
}

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: ClassDState, r) => circuit(s, r) },
};

export default mod;
