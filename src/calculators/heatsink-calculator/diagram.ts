/** Thermal-resistance ladder junction → case → interface (+ layers) → heatsink → ambient (Diagram tab). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { type ThermalNode, type ThermalStep, thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import type { HeatsinkState } from './def';
import type { StackOutputs } from './model';

const W = 400;
const COL = 150;
/** Up to this many extra layers are drawn one by one; more are summed into one resistor. */
const MAX_LAYERS = 4;

const degC = (t: number) => `${t.toFixed(1)} °C`;
const cw = (x: number) => `${x.toPrecision(3)} °C/W`;
const short = (t: string, n = 14) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

interface Row {
  sym: string;
  theta: number | null;
  /** extra text after ΔT */
  note?: string;
  tone?: string;
  /** label override (e.g. "θ_SA > 1e4 °C/W") */
  text?: string;
}

export function heatsinkDiagram(st: HeatsinkState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as StackOutputs | undefined) : undefined;
  const solved = st.solveFor;
  const res = r.results.find((x) => x.key === solved && x.solved);
  const solvedNum = typeof res?.value === 'number' ? res.value : NaN;
  const n = Math.max(1, Math.round(st.n));
  const p = solved === 'p' ? solvedNum : st.p;
  const thetaSA = solved === 'thetaSA' ? solvedNum : st.thetaSA;
  const over = d != null && d.tj > st.tjMax + 1e-9;
  const noSink = r.status?.text === 'NO HEATSINK NEEDED';

  // node temperatures from the junction down (details.nodes runs from the ambient up)
  const temps = d ? [...d.nodes].reverse().map((x) => x.t) : [];
  const dTs = d ? [...d.nodes].reverse().map((x) => x.dT) : [];

  // series resistors, top to bottom
  const rows: Row[] = [
    { sym: 'θ_JC', theta: st.thetaJC },
    { sym: 'θ_CS', theta: st.thetaCS, note: 'interface' },
  ];
  const nl = st.layers.length;
  let nodeIdx: number[]; // which detail node sits above each drawn row (+ ambient at the end)
  if (nl <= MAX_LAYERS) {
    st.layers.forEach((l) => rows.push({ sym: 'θ', theta: l.theta, note: short(l.name || 'layer') }));
    nodeIdx = rows.map((_, i) => i);
  } else {
    rows.push({ sym: 'Σθ', theta: st.layers.reduce((a, l) => a + l.theta, 0), note: `${nl} layers` });
    nodeIdx = [0, 1, 2];
  }
  const saTone = solved === 'thetaSA' ? (noSink ? 'muted' : 'solved') : '';
  const saText = solved === 'thetaSA' && !Number.isFinite(thetaSA) ? `θ_SA ${res?.display ?? '—'}` : undefined;
  rows.push({ sym: 'θ_SA', theta: Number.isFinite(thetaSA) ? thetaSA : null, tone: saTone, text: saText, note: noSink ? 'no heatsink needed' : n > 1 ? `n·P ${Number.isFinite(p) ? si(n * p, 'W', 3) : '—'}` : 'heatsink' });
  nodeIdx.push(temps.length - 2); // heatsink node above θSA
  const last = temps.length - 1;

  // ΔT across a drawn row: sum of the detail rows it covers
  const dTof = (k: number): number | null => {
    if (!d) return null;
    if (k === rows.length - 1) return dTs[last - 1];
    if (nl > MAX_LAYERS && k === 2) return dTs.slice(2, 2 + nl).reduce((a, b) => a + b, 0);
    return dTs[nodeIdx[k]];
  };

  const R = rows.length;
  const pitch = R <= 4 ? 62 : 50;
  const H = 44 + R * pitch + 16 + 26 + 18;
  const s = new Schematic(W, H);

  // heat source (bottom) → resistors upward → ambient air (top), in the shared thermal-circuit frame
  const pTone = solved === 'p' ? 'solved' : '';
  const pText = solved === 'p' ? (Number.isFinite(p) ? si(p, 'W', 3) : (res?.display ?? '—')) : si(st.p, 'W', 3);
  const tjTone = solved === 'tj' ? 'solved' : over ? 'hl' : '';
  const t = (i: number) => (d ? degC(temps[i]) : '—');
  const nodes: ThermalNode[] = [];
  for (let k = 0; k <= R; k++) {
    if (k === 0) nodes.push({ name: 'T_J', temp: solved === 'tj' ? t(0) : degC(st.tj), tone: tjTone, note: over ? `> T_J,max ${st.tjMax.toFixed(0)} °C` : solved !== 'tj' ? 'target' : undefined, noteTone: over ? 'hl' : undefined });
    else if (k === R) nodes.push({ name: 'T_A', temp: solved === 'ta' ? (Number.isFinite(solvedNum) ? degC(solvedNum) : (res?.display ?? '—')) : degC(st.ta), tone: solved === 'ta' ? 'solved' : '' });
    else if (k === R - 1) nodes.push({ name: 'T_S', temp: d ? degC(temps[last - 1]) : '—' });
    else if (k === 1) nodes.push({ name: 'T_C', temp: t(1) });
    else nodes.push({ temp: d ? degC(temps[nodeIdx[k]]) : '—' });
  }
  const steps: ThermalStep[] = rows.map((row, k) => {
    const dT = dTof(k);
    return {
      label: row.text ?? `${row.sym} ${row.theta != null ? cw(row.theta) : '—'}`,
      value: [dT != null ? `ΔT ${degC(dT)}` : '', row.note ?? ''].filter(Boolean).join(' · '),
      tone: row.tone,
    };
  });
  thermalLadder(s, { x: 4, y: 4, w: W - 8, h: H - 8, source: { label: 'P', value: `${pText}${n > 1 ? ` × ${n}` : ''}`, tone: pTone }, steps, nodes, column: COL / W, heatArrow: true });
  return s.svg();
}
