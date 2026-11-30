/** The network drawn as a thermal circuit (Diagram tab): shared resistors, then the parallel paths to the air. */

import type { CalcReport } from '@/core/calc/types';
import type { ThermalNode, ThermalStep } from '@/core/schematic/thermal';
import { si } from '@/core/units';
import type { NetState } from './def';
import { type NetOut, BRANCHES, elemR } from './model';
import { type NetBranch, Schematic, networkHeight, thermalNetwork } from './network-drawing';

const degC = (t: number) => (Number.isFinite(t) ? `${t.toFixed(1)} °C`.replace('-', '−') : '—');
const cw = (x: number) => (!Number.isFinite(x) ? '—' : x >= 1e4 ? `${x.toExponential(1)} °C/W` : `${+x.toPrecision(3)} °C/W`);
const short = (t: string, n = 16) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export function networkDiagram(st: NetState, r: CalcReport): SVGSVGElement {
  const o = r.ok ? (r.details as (NetOut & { rs: number[] }) | undefined) : undefined;
  const sv = st.solveFor;
  const items = Array.isArray(st.items) ? st.items : [];
  const val = (k: string) => {
    const x = r.results.find((y) => y.key === k);
    return typeof x?.value === 'number' ? x.value : NaN;
  };
  const rOf = (i: number) => {
    if (o) return o.rs[i];
    try {
      return sv === 'r' && i === st.solveItem ? NaN : elemR(items[i]);
    } catch {
      return NaN;
    }
  };
  const step = (i: number): ThermalStep => {
    const e = items[i];
    const solved = sv === 'r' && i === st.solveItem;
    const lines = [cw(rOf(i))];
    if (o) lines.push(`ΔT ${degC(o.elems[i].dT)}`);
    return { label: short(e.name || `element ${i + 1}`), value: lines, tone: solved ? 'solved' : '' };
  };
  const nodeAt = (i: number): ThermalNode => ({ temp: o ? degC(o.elems[i].tCold) : '—' });
  const over = o != null && o.tj > st.tjMax + 1e-9;
  const tj = o ? o.tj : NaN;
  const p = sv === 'p' ? val('p') : st.p;
  const ta = sv === 'ta' ? val('ta') : st.ta;

  const shared = items.map((e, i) => (e.path === 'S' ? i : -1)).filter((i) => i >= 0);
  const sharedNodes: ThermalNode[] = [{ name: sv === 'tj' ? 'T_J' : 'T_J target', temp: `${degC(sv === 'tj' ? tj : st.tj)}${over ? ' > max' : ''}`, tone: over ? 'hl' : sv === 'tj' ? 'solved' : '' }];
  const branches: NetBranch[] = BRANCHES.map((b) => {
    const idx = items.map((e, i) => (e.path === b ? i : -1)).filter((i) => i >= 0);
    const share = o?.branches.find((x) => x.id === b)?.share;
    return { title: `path ${b}${share != null ? ` · ${share > 0 && share < 0.01 ? (share * 100).toPrecision(1) : (share * 100).toFixed(0)} %` : ''}`, steps: idx.map(step), nodes: idx.slice(0, -1).map(nodeAt) };
  }).filter((b) => b.steps.length > 0);
  const nb = branches.length;
  shared.forEach((i, k) => sharedNodes.push(k === shared.length - 1 && nb > 1 ? { name: 'split', temp: o ? degC(o.tSplit) : '—' } : nodeAt(i)));
  const W = nb >= 3 ? 460 : 420;
  const H = networkHeight(shared.length, branches.map((b) => b.steps.length), shared.length + Math.max(0, ...branches.map((b) => b.steps.length)) <= 2 ? 90 : 66);
  const s = new Schematic(W, H);
  thermalNetwork(s, {
    x: 4, y: 4, w: W - 8, h: H - 8,
    source: { label: 'P', value: Number.isFinite(p) ? si(p, 'W', 3) : '—', tone: sv === 'p' ? 'solved' : '' },
    shared: shared.map(step),
    sharedNodes,
    branches,
    ambient: { name: 'T_A', temp: degC(ta), tone: sv === 'ta' ? 'solved' : '' },
    hint: `T_J,max ${st.tjMax.toFixed(0)} °C`,
  });
  return s.svg();
}
