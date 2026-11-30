/** Thermal circuit of the chosen method (Diagram tab): θJA ladder, heatsink stack (± board path), or the Ψ picture. */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { type ThermalNode, type ThermalStep, thermalLadder } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import { networkHeight, thermalNetwork } from '../thermal-resistance-network/network-drawing';
import type { JtState } from './def';
import type { SinkNodes } from './model';

const W = 420;
const degC = (t: number) => (Number.isFinite(t) ? `${t.toFixed(1)} °C`.replace('-', '−') : '—');
const cw = (x: number) => `${+x.toPrecision(3)} °C/W`;

export function jtDiagram(st: JtState, r: CalcReport): SVGSVGElement {
  const d = r.ok ? (r.details as ({ tj: number; ref: number; noSink: boolean } & Partial<SinkNodes>) | undefined) : undefined;
  const sv = st.solveFor;
  const val = (k: string): number => {
    const x = r.results.find((y) => y.key === k);
    return typeof x?.value === 'number' ? x.value : NaN;
  };
  const num = (k: keyof JtState) => (sv === k ? val(k) : (st[k] as number));
  const p = num('p');
  const tj = d ? d.tj : sv === 'tj' ? NaN : st.tj;
  const over = d != null && d.tj > st.tjMax + 1e-9;
  // two lines only: a third line under T_J would run into the heat-source block below it
  const tjNode: ThermalNode = { name: sv === 'tj' ? 'T_J' : 'T_J target', temp: `${degC(tj)}${over ? ' > max' : ''}`, tone: over ? 'hl' : sv === 'tj' ? 'solved' : '' };
  const source = { label: 'P_D', value: Number.isFinite(p) ? si(p, 'W', 3) : '—', tone: sv === 'p' ? 'solved' : '' };
  const ambient: ThermalNode = { name: 'T_A', temp: st.method === 'psiJT' || st.method === 'psiJB' ? 'not used' : degC(num('ta')), tone: sv === 'ta' ? 'solved' : st.method.startsWith('psi') ? 'muted' : '' };
  const dT = (theta: number, q = p) => (Number.isFinite(q) && Number.isFinite(theta) ? `ΔT ${degC(q * theta)}` : '');
  const hint = `T_J,max ${st.tjMax.toFixed(0)} °C`;

  if (st.method === 'ja') {
    const H = 250;
    const s = new Schematic(W, H);
    thermalLadder(s, { x: 4, y: 4, w: W - 8, h: H - 8, source, steps: [{ label: `θ_JA ${cw(st.thetaJA)}`, value: [dT(st.thetaJA), 'JEDEC test board'] }], nodes: [tjNode, ambient], hint, column: 0.36, heatArrow: true });
    return s.svg();
  }

  if (st.method === 'sink') {
    const thSA = num('thetaSA');
    const noSink = d?.noSink === true;
    const pS = d?.pSink ?? p;
    const sinkTone = sv === 'thetaSA' ? (noSink ? 'muted' : 'solved') : '';
    const steps: ThermalStep[] = [
      { label: `θ_JC ${cw(st.thetaJC)}`, value: noSink ? '' : dT(st.thetaJC, pS), tone: noSink ? 'muted' : '' },
      { label: `θ_CS ${cw(st.thetaCS)}`, value: noSink ? 'interface' : [dT(st.thetaCS, pS), 'interface'].filter(Boolean).join(' · '), tone: noSink ? 'muted' : '' },
      { label: noSink ? 'θ_SA not needed' : `θ_SA ${Number.isFinite(thSA) ? cw(thSA) : '—'}`, value: noSink ? 'heatsink' : [dT(thSA, pS), 'heatsink'].filter(Boolean).join(' · '), tone: sinkTone },
    ];
    const tc = d?.tc ?? NaN;
    const ts = d?.ts ?? NaN;
    const mid: ThermalNode[] = [
      { name: 'T_C', temp: noSink ? '—' : degC(tc), tone: noSink ? 'muted' : '' },
      { name: 'T_S', temp: noSink ? '—' : degC(ts), tone: noSink ? 'muted' : '' },
    ];
    if (!st.board) {
      const H = networkHeight(0, [3], 70);
      const s = new Schematic(W, H);
      thermalLadder(s, { x: 4, y: 4, w: W - 8, h: H - 8, source, steps, nodes: [tjNode, ...mid, ambient], hint, column: 0.36, heatArrow: true });
      return s.svg();
    }
    const H = networkHeight(0, [3], 70);
    const s = new Schematic(W, H);
    const pB = d?.pBoard ?? NaN;
    const pct = (q: number) => (Number.isFinite(q) && p > 0 ? `${((q / p) * 100).toFixed(0)} % of P` : '');
    thermalNetwork(s, {
      x: 4, y: 4, w: W - 8, h: H - 8, source, hint,
      shared: [],
      sharedNodes: [tjNode],
      branches: [
        { title: noSink ? 'heatsink' : `heatsink · ${pct(pS)}`, steps, nodes: mid, tone: noSink ? 'muted' : '' },
        { title: noSink ? 'board · all of P' : `board · ${pct(pB)}`, steps: [{ label: `θ_JA ${cw(st.thetaJA)}`, value: [dT(st.thetaJA, pB), 'your board'].filter(Boolean) }], nodes: [] },
      ],
      ambient,
    });
    return s.svg();
  }

  // Ψ methods: the heat splits between the package top and the board; Ψ divides one path's ΔT by the whole P
  const jt = st.method === 'psiJT';
  const psi = jt ? st.psiJT : st.psiJB;
  const refSym = jt ? 'T_T' : 'T_B';
  const refVal = num(jt ? 'tt' : 'tb');
  const refNode: ThermalNode = { name: refSym, temp: degC(refVal), tone: sv === (jt ? 'tt' : 'tb') ? 'solved' : '' };
  const psiStep: ThermalStep = { label: `Ψ_${jt ? 'JT' : 'JB'} ${cw(psi)}`, value: [dT(psi), '× total P, not a θ'].filter(Boolean) };
  const topBranch = jt
    ? { title: 'package top', steps: [psiStep, { label: 'top → air', value: '5–40 % of P', tone: 'muted' }], nodes: [{ ...refNode, name: `${refSym} meas.` }] }
    : { title: 'package top', steps: [{ label: 'top → air', value: '5–40 % of P' }], nodes: [], tone: 'muted' };
  const boardBranch = jt
    ? { title: 'leads + board', steps: [{ label: 'board → air', value: '60–95 % of P' }], nodes: [], tone: 'muted' }
    : { title: 'leads + board', steps: [psiStep, { label: 'board → air', value: '60–95 % of P', tone: 'muted' }], nodes: [{ ...refNode, name: `${refSym} meas.` }] };
  const H = networkHeight(0, [2], 78);
  const s = new Schematic(W, H);
  thermalNetwork(s, { x: 4, y: 4, w: W - 8, h: H - 8, source, hint, shared: [], sharedNodes: [tjNode], branches: jt ? [topBranch, boardBranch] : [boardBranch, topBranch], ambient });
  return s.svg();
}
