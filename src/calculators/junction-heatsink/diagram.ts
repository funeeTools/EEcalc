/**
 * The thermal circuit (Diagram tab), drawn with the shared thermal ladder (style guide §7a): heat source at the
 * bottom, ambient air at the top, node temperatures left of the column, θ names and values right of it.
 *   θJA method      one resistor, junction → air
 *   heatsink        θJC → θCS → extra layers → θSA; with the board path, a parallel board branch (θJA)
 *   ΨJT / ΨJB       two parallel heat paths (package top, leads + board) with the measured node, showing that Ψ
 *                   spans junction → measured point but is multiplied by the total power (not a series element)
 * Parallel paths use the local network extension of the thermal-resistance-network page (read-only import).
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { type ThermalNode, type ThermalStep, thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import { networkHeight, thermalNetwork } from '@/calculators/thermal-resistance-network/network-drawing';
import type { JhState } from './def';
import { stackNodes, sinkShare } from './model';

const degC = (t: number) => (Number.isFinite(t) ? (Math.abs(t) >= 1e5 ? `${t.toExponential(2)} °C` : `${t.toFixed(1)} °C`).replace(/-/g, '−') : '—');
const cw = (x: number) => (!Number.isFinite(x) ? '—' : (x !== 0 && (x >= 1e4 || x < 1e-3) ? `${x.toExponential(2)} °C/W` : `${+x.toPrecision(3)} °C/W`).replace(/-/g, '−'));
const short = (t: string, n = 14) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const pctTxt = (x: number) => `${x > 0 && x < 0.01 ? (x * 100).toPrecision(1) : (x * 100).toFixed(0)} %`;

interface Op {
  p: number;
  ref: number;
  thetaSA: number | null;
  theta: number;
  tj: number;
}

export function thermalCircuit(st: JhState, r: CalcReport): SVGSVGElement {
  const op = r.ok ? ((r.details as { op?: Op } | undefined)?.op ?? null) : null;
  const sv = st.solveFor;
  const m = st.method;
  const over = op != null && op.tj > st.tjMax + 1e-9;
  const val = (k: string) => {
    const x = r.results.find((y) => y.key === k);
    return x ? (typeof x.value === 'number' ? degC(x.value) : x.display) : '—';
  };
  // T_J: the result in analysis, the target otherwise (two lines only: a third runs into the source block)
  // with "no heatsink needed" the junction does not sit at the target: show the temperature it reaches
  const reached = sv === 'tj' || (sv === 'thetaSA' && op != null && op.thetaSA == null);
  const tjNode: ThermalNode = {
    name: sv === 'tj' ? 'T_J' : reached ? 'T_J, no sink' : 'T_J target',
    temp: reached ? (op ? degC(op.tj) : '—') : degC(st.tj),
    tone: over ? 'hl' : sv === 'tj' ? 'solved' : '',
  };
  const pText = sv === 'p' ? (op ? r.results.find((x) => x.key === 'p')?.display ?? '—' : '—') : si(st.p, 'W', 3);
  const source = { label: 'P_D', value: pText, tone: sv === 'p' ? 'solved' : over ? 'hl' : '' };
  const hint = `T_J,max ${st.tjMax.toFixed(0)} °C`;

  if (m === 'ja') {
    const s = new Schematic(420, 250);
    thermalLadder(s, {
      x: 4, y: 4, w: 412, h: 242, hint, source, column: 0.42,
      steps: [{ label: 'θ_JA', value: [cw(st.thetaJA), 'no heatsink'] }],
      nodes: [tjNode, { name: 'T_A', temp: sv === 'ta' ? val('ta') : degC(st.ta), tone: sv === 'ta' ? 'solved' : '' }],
    });
    return s.svg();
  }

  if (m === 'jt' || m === 'jb') {
    const top = m === 'jt';
    const psi = top ? st.psiJT : st.psiJB;
    const meas = top ? 'tt' : 'tb';
    const mNode: ThermalNode = { name: top ? 'T_T' : 'T_B', temp: sv === meas ? val(meas) : degC(st[meas]), tone: sv === meas ? 'solved' : '' };
    const idle: ThermalNode = { name: top ? 'T_B' : 'T_T', temp: 'not used', tone: 'muted' };
    const psiStep: ThermalStep = { label: `${top ? 'Ψ_JT' : 'Ψ_JB'} ${cw(psi)}`, value: 'not a θ: × total P' };
    const branchTop = { title: 'top · 5–40 % of P', steps: top ? [psiStep, { label: 'top → air', tone: 'muted' }] : [{ label: 'J → top', tone: 'muted' }, { label: 'top → air', tone: 'muted' }], nodes: [top ? mNode : idle] };
    const branchBoard = { title: 'board · 60–95 % of P', steps: top ? [{ label: 'J → board', tone: 'muted' }, { label: 'board → air', tone: 'muted' }] : [psiStep, { label: 'board → air', tone: 'muted' }], nodes: [top ? idle : mNode] };
    const H = networkHeight(0, [2, 2], 92);
    const s = new Schematic(420, H);
    thermalNetwork(s, {
      x: 4, y: 4, w: 412, h: H - 8, source, hint: `T_J = ${top ? 'T_T' : 'T_B'} + ${top ? 'Ψ_JT' : 'Ψ_JB'} × P_D`,
      shared: [], sharedNodes: [tjNode], branches: top ? [branchTop, branchBoard] : [branchBoard, branchTop], ambient: { name: 'T_A', temp: 'not used', tone: 'muted' },
    });
    return s.svg();
  }

  // heatsink stack
  const noSink = op != null && op.thetaSA == null;
  const saNum = sv === 'thetaSA' ? (op?.thetaSA ?? NaN) : st.thetaSA;
  const saTone = sv === 'thetaSA' ? (noSink ? 'muted' : 'solved') : '';
  const saVal = sv === 'thetaSA' ? (noSink ? 'none needed' : op ? cw(saNum) : '—') : cw(st.thetaSA);
  const steps: ThermalStep[] = [
    { label: 'θ_JC', value: cw(st.thetaJC) },
    { label: 'θ_CS', value: cw(st.thetaCS) },
  ];
  const L = st.layers.length;
  if (L > 0 && L <= 4) st.layers.forEach((l) => steps.push({ label: short(l.name || 'layer'), value: cw(l.theta) }));
  else if (L > 4) steps.push({ label: `${L} layers`, value: `Σθ ${cw(st.layers.reduce((a, l) => a + l.theta, 0))}` });
  steps.push({ label: 'θ_SA', value: st.n > 1 ? [saVal, `shared by ${st.n}`] : saVal, tone: saTone });

  // node temperatures along the stack (when there is an operating point with a heatsink)
  const sp = { method: 'sink' as const, thetaJA: st.thetaJA, thetaJC: st.thetaJC, thetaCS: st.thetaCS, layers: st.layers.map((l) => l.theta), thetaSA: saNum, n: st.n, board: st.board, psiJT: st.psiJT, psiJB: st.psiJB };
  const nodesT = op && !noSink && Number.isFinite(saNum) ? stackNodes(sp, op.p, op.ref, saNum).nodes : null;
  const t = (i: number) => (nodesT ? degC(nodesT[i]) : '—');
  const mid: ThermalNode[] = [{ name: 'T_C', temp: t(1) }];
  if (L > 0 && L <= 4) st.layers.forEach((_, i) => mid.push({ temp: t(2 + i) }));
  else if (L > 4) mid.push({ temp: t(2) });
  const tsIdx = nodesT ? nodesT.length - 2 : 0;
  mid.push({ name: 'T_S', temp: nodesT ? degC(nodesT[tsIdx]) : '—', tone: noSink ? 'muted' : '' });
  const amb: ThermalNode = { name: 'T_A', temp: sv === 'ta' ? val('ta') : degC(st.ta), tone: sv === 'ta' ? 'solved' : '' };

  if (st.board) {
    const share = op && !noSink ? sinkShare(sp, saNum) : noSink ? 0 : NaN;
    const H = networkHeight(0, [steps.length, 1], steps.length <= 3 ? 76 : 58);
    const s = new Schematic(420, H);
    thermalNetwork(s, {
      x: 4, y: 4, w: 412, h: H - 8, source, hint, shared: [], sharedNodes: [tjNode], ambient: amb,
      branches: [
        { title: `heatsink${Number.isFinite(share) ? ` · ${pctTxt(share)}` : ''}`, steps, nodes: mid },
        { title: `board${Number.isFinite(share) ? ` · ${pctTxt(1 - share)}` : ''}`, steps: [{ label: 'θ_JA', value: [cw(st.thetaJA), 'board path'] }], nodes: [] },
      ],
    });
    return s.svg();
  }
  const pitch = steps.length <= 3 ? 70 : steps.length <= 5 ? 58 : 50;
  const H = 44 + steps.length * pitch + 56;
  const s = new Schematic(420, H);
  thermalLadder(s, { x: 4, y: 4, w: 412, h: H - 8, hint, source, column: 0.42, steps, nodes: [tjNode, ...mid, amb] });
  return s.svg();
}
