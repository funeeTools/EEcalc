/**
 * Shared bridge drawing for the bridge pages: a diamond with R₁…R₄ in TN-507 positions (R₁ top-left,
 * R₂ top-right, R₃ bottom-right, R₄ bottom-left), the excitation entering at the top corner (a voltage
 * terminal or a current source) and the − corner grounded. The outputs A (left) and B (right) run to the
 * right, either to output terminals (with an optional load) or to an amplifier and an ADC.
 * The routing keeps every wire uncrossed: A goes down the left and under the ground symbol.
 */

import { Schematic } from '@/core/schematic/schematic';

export interface ArmDraw {
  name: string;
  value: string;
  /** Short role tag after the name: "+ε", "dummy", "sensor"… */
  tag?: string;
  tone?: string;
  /** Draw as a variable element (box with a diagonal arrow) instead of a fixed resistor */
  variable?: boolean;
  /** Lead-wire resistors in series with this arm: 'a' next to the arm's first corner, 'b' next to its second */
  leads?: ('a' | 'b')[];
}

export interface BridgeDrawing {
  arms: [ArmDraw, ArmDraw, ArmDraw, ArmDraw];
  exc: { kind: 'v' | 'i'; value: string; tone?: string };
  /** Output label (V_o value) and its tone */
  vo: string;
  voTone?: string;
  /** Terminals with an optional load across them … */
  load?: { value: string; tone?: string } | null;
  /** … or an amplifier (gain text) and an ADC block */
  amp?: { gain: string; tone?: string; name?: string; extra?: string; adc?: { bits: string; ref: string; code?: string; tone?: string } };
  /** Small hint under the drawing */
  hint?: string;
  hintTone?: string;
  /** Lead resistors in both excitation lines (4-wire full bridge); voltage excitation only */
  excLeads?: boolean;
}

const W = 460;
const CX = 170;
const CY = 160;
const HD = 88;

export function bridgeDiagram(d: BridgeDrawing): SVGSVGElement {
  // a lead resistor under the − corner needs room: the A return wire and the hint move down
  const exL = !!d.excLeads && d.exc.kind === 'v';
  const H = exL ? 334 : 316;
  const s = new Schematic(W, H);
  const T: [number, number] = [CX, CY - HD];
  const Bm: [number, number] = [CX, CY + HD];
  const L: [number, number] = [CX - HD, CY];
  const R: [number, number] = [CX + HD, CY];
  // arms: R1 T→L, R2 T→R, R3 R→Bm, R4 L→Bm; outward normal for the labels
  const ends: [[number, number], [number, number], [-1 | 1, -1 | 1]][] = [
    [T, L, [-1, -1]],
    [T, R, [1, -1]],
    [R, Bm, [1, 1]],
    [L, Bm, [-1, 1]],
  ];
  const leadLabels: [number, number][] = [];
  ends.forEach(([a, b, n], i) => {
    const arm = d.arms[i];
    const tone = arm.tone ?? '';
    const P = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const la = arm.leads?.includes('a');
    const lb = arm.leads?.includes('b');
    const ga = la ? P(0.27) : a;
    const gb = lb ? P(0.73) : b;
    if (arm.variable) s.thermistor(ga, gb, { tone, tag: '', body: arm.leads?.length ? 30 : undefined });
    else s.resistor(ga, gb, { tone, body: arm.leads?.length ? 30 : undefined });
    // lead wires in series with the arm, labelled on the inside of the diamond
    for (const [on, p0, p1] of [[la, a, ga], [lb, gb, b]] as [boolean | undefined, [number, number], [number, number]][]) {
      if (!on) continue;
      s.resistor(p0, p1, { body: 14, tone: 'muted' });
      const lx = (p0[0] + p1[0]) / 2 - n[0] * 13;
      const ly = (p0[1] + p1[1]) / 2 - n[1] * 13 + 4;
      // two leads meeting at one corner (dummy gauge, 2-wire) share a label
      if (leadLabels.some(([x, y]) => Math.abs(x - lx) < 30 && Math.abs(y - ly) < 30)) continue;
      leadLabels.push([lx, ly]);
      s.text(lx, ly, 'R_ℓ', 'sch-hint', 'middle');
    }
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const x = n[0] < 0 ? (i === 3 ? L[0] - 10 : mx - 16) : mx + 16;
    const anchor = n[0] < 0 ? 'end' : 'start';
    const y1 = n[1] < 0 ? my - 30 : my + 16;
    s.text(x, y1, arm.tag ? `${arm.name} ${arm.tag}` : arm.name, `sch-label ${tone}`.trim(), anchor);
    s.text(x, y1 + 15, arm.value, `sch-value ${tone}`.trim(), anchor);
  });
  for (const p of [T, L, R, Bm]) s.dot(p[0], p[1]);
  s.text(L[0] - 8, L[1] - 8, 'A', 'sch-hint', 'end');
  s.text(R[0] + 8, R[1] - 8, 'B', 'sch-hint', 'start');

  // excitation at the top corner
  const et = d.exc.tone ?? '';
  if (d.exc.kind === 'v') {
    if (exL) {
      s.resistor([CX, 26], T, { body: 16, tone: 'muted' }).terminal(CX, 26);
      s.text(CX - 12, (26 + T[1]) / 2 + 4, 'R_ℓ', 'sch-hint', 'end');
    } else s.wire([T, [CX, 26]]).terminal(CX, 26);
    s.text(CX + 12, 30, 'E', `sch-label ${et}`.trim(), 'start');
    s.text(CX + 26, 30, d.exc.value, `sch-value ${et}`.trim(), 'start');
  } else {
    s.terminal(CX, 10);
    s.text(CX + 10, 14, 'V+', 'sch-hint', 'start');
    s.circleSym([CX, 12], T, '', { tone: et });
    const yc = (12 + T[1]) / 2;
    s.arrow([CX, yc - 9], [CX, yc + 9], { tone: et });
    s.text(CX - 24, yc - 2, 'I_ex', `sch-label ${et}`.trim(), 'end');
    s.text(CX - 24, yc + 13, d.exc.value, `sch-value ${et}`.trim(), 'end');
  }
  if (exL) {
    s.resistor(Bm, [CX, CY + HD + 34], { body: 16, tone: 'muted' }).ground(CX, CY + HD + 34);
    s.text(CX - 12, CY + HD + 21, 'R_ℓ', 'sch-hint', 'end');
  } else s.wire([Bm, [CX, CY + HD + 8]]).ground(CX, CY + HD + 8);

  // outputs: B straight right, A down the left and under the ground symbol
  const yA = exL ? 302 : 284;
  const vt = d.voTone ?? '';
  s.text(R[0] + 4, R[1] - 24, 'V_o', `sch-label ${vt}`.trim(), 'start');
  s.text(R[0] + 30, R[1] - 24, d.vo, `sch-value ${vt}`.trim(), 'start');
  if (d.amp) {
    const ax = 352;
    const ay = 206;
    const pins = s.amp(ax, ay, { size: 62, label: d.amp.name ?? 'G', value: [d.amp.gain, ...(d.amp.extra ? [d.amp.extra] : [])], tone: d.amp.tone });
    s.wire([R, [292, R[1]], [292, pins.inN[1]], pins.inN]);
    s.wire([L, [L[0], yA], [300, yA], [300, pins.inP[1]], pins.inP]);
    // + on the top input (B), − on the bottom one (A), drawn as strokes inside the symbol like the core op-amp
    const xs = pins.inN[0] + 5;
    s.shape('path', { d: `M ${xs} ${pins.inN[1]} l 9 0 M ${xs + 4.5} ${pins.inN[1] - 4.5} l 0 9 M ${xs} ${pins.inP[1]} l 9 0`, class: 'sch-line', fill: 'none' });
    if (d.amp.adc) {
      const bx = 398;
      const at = d.amp.adc.tone ?? '';
      s.wire([pins.out, [bx, ay]]);
      s.block(bx, ay - 30, 56, 60, { label: 'ADC', value: d.amp.adc.bits, tone: at });
      s.text(bx + 28, ay - 40, d.amp.adc.ref, 'sch-hint', 'middle');
      if (d.amp.adc.code) s.text(W - 6, ay + 46, d.amp.adc.code, `sch-hint ${at}`.trim(), 'end');
    } else {
      s.wire([pins.out, [W - 30, ay]]).terminal(W - 30, ay);
    }
  } else {
    const xo = 372;
    s.wire([R, [xo, R[1]]]).terminal(xo, R[1]);
    s.wire([L, [L[0], yA], [xo, yA]]).terminal(xo, yA);
    s.text(xo + 9, R[1] + 4, '+', 'sch-sign', 'start');
    s.text(xo + 9, yA + 4, '−', 'sch-sign', 'start');
    if (d.load) {
      const xl = 300;
      const lt = d.load.tone ?? 'muted';
      s.dot(xl, R[1]).dot(xl, yA);
      s.resistor([xl, R[1]], [xl, yA], { tone: lt });
      s.text(xl + 16, (R[1] + yA) / 2 - 2, 'R_L', `sch-label ${lt}`.trim(), 'start');
      s.text(xl + 16, (R[1] + yA) / 2 + 13, d.load.value, `sch-value ${lt}`.trim(), 'start');
    }
  }
  if (d.hint) s.text(8, H - 7, d.hint, `sch-hint ${d.hintTone ?? ''}`.trim(), 'start');
  return s.svg();
}
