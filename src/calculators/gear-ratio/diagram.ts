/**
 * Gear-train drawing (Diagram tab): front view of the shafts left to right, each gear as a toothed pitch
 * circle sized by its tooth count (clamped so small and large gears both stay visible), compound gears on a
 * shaft drawn concentric, belts as two pulleys with the belt, and a curved arrow per shaft for its direction.
 */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { RPM } from '@/calculators/dc-motor-speed/model';
import type { GearState } from './def';
import { stageRatio, type Stage } from './model';

const W = 460;
const R_MIN = 11;
const R_MAX = 64;

interface Gear {
  cx: number;
  cy: number;
  r: number;
  z: number;
  ring?: boolean;
  tone: string;
}

/** Toothed outline: at most 48 teeth drawn (more would be a grey blur at this size). */
function gearPath(g: Gear): string {
  const n = Math.max(6, Math.min(48, Math.round(g.z)));
  const h = Math.min(5, Math.max(2.2, g.r * 0.12));
  const rIn = g.ring ? g.r : g.r - h / 2;
  const rOut = g.ring ? g.r - h : g.r + h / 2;
  const pts: string[] = [];
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n;
    const d = (2 * Math.PI) / n;
    for (const [f, rr] of [[0, rIn], [0.18, rOut], [0.5, rOut], [0.68, rIn]] as const) {
      const a = a0 + f * d;
      pts.push(`${(g.cx + rr * Math.cos(a)).toFixed(1)},${(g.cy + rr * Math.sin(a)).toFixed(1)}`);
    }
  }
  return `M ${pts.join(' L ')} Z`;
}

interface Layout {
  gears: Gear[][]; // per shaft
  belts: { a: Gear; b: Gear }[];
  shafts: [number, number][];
  box: { x0: number; y0: number; x1: number; y1: number };
}

/** Candidate stage directions (degrees, y down): straight on first, then zigzag up/down so later gears clear earlier ones. */
const ANGLES = [0, -35, 35, -60, 60, -85, 85];

function layout(stages: Stage[], c: number, solvedLast: boolean): Layout {
  const rad = (z: number) => Math.max(R_MIN, Math.min(R_MAX, c * z));
  const gears: Gear[][] = [[]];
  const belts: Layout['belts'] = [];
  const shafts: [number, number][] = [[0, 0]];
  const overlap = (a: Gear, b: Gear) => Math.max(0, a.r + b.r + 4 - Math.hypot(a.cx - b.cx, a.cy - b.cy));
  stages.forEach((s, k) => {
    const [x, y] = shafts[k];
    const isLast = k === stages.length - 1;
    const internal = s.mesh === 'internal';
    // internal: the gear with more teeth is the ring (either may drive); the pinion sits inside it, off-centre
    const ringIsDriven = internal && s.z2 > s.z1;
    let r1 = rad(s.z1);
    let r2 = rad(s.z2);
    if (internal) {
      if (ringIsDriven) r2 = Math.max(r2, r1 + 6);
      else r1 = Math.max(r1, r2 + 6);
    }
    const ri = Math.max(R_MIN, 0.55 * Math.min(r1, r2));
    const nIdl = s.mesh === 'external' ? Math.max(0, s.idlers) : 0;
    const d = internal ? Math.max(Math.abs(r2 - r1), 4) : s.mesh === 'belt' ? r1 + r2 + 26 : r1 + r2 + nIdl * 2 * ri;
    const g1: Gear = { cx: x, cy: y, r: r1, z: s.z1, ring: internal && !ringIsDriven, tone: '' };
    const nextR = k + 1 < stages.length ? rad(stages[k + 1].z1) : 0;
    // every gear placed so far; overlaps that no angle can change (the mesh itself, compound gears on shaft k) add a
    // constant, so the choice only steers clear of the gears it can avoid
    const old = [...gears.slice(0, k + 1).flat(), g1];
    let best: { score: number; g2: Gear; idl: Gear[] } | null = null;
    for (const deg of internal ? [0] : ANGLES) {
      const ux = Math.cos((deg * Math.PI) / 180);
      const uy = Math.sin((deg * Math.PI) / 180);
      const g2: Gear = { cx: x + ux * d, cy: y + uy * d, r: r2, z: s.z2, ring: ringIsDriven, tone: isLast && solvedLast ? 'solved' : '' };
      const idl: Gear[] = Array.from({ length: nIdl }, (_, j) => ({ cx: x + ux * (r1 + ri + 2 * ri * j), cy: y + uy * (r1 + ri + 2 * ri * j), r: ri, z: 0, tone: 'muted' }));
      const fresh = [g2, ...idl, ...(nextR ? [{ ...g2, r: nextR, ring: false }] : [])];
      const score = old.reduce((acc, o) => acc + fresh.reduce((a2, f) => a2 + overlap(o, f), 0), 0) + 0.02 * Math.abs(deg) + (k > 0 ? 0.01 * Math.abs(deg - 0) : 0);
      if (!best || score < best.score - 1e-9) best = { score, g2, idl };
    }
    gears[k].push(g1, ...best!.idl);
    gears.push([best!.g2]);
    if (s.mesh === 'belt') belts.push({ a: g1, b: best!.g2 });
    shafts.push([best!.g2.cx, best!.g2.cy]);
  });
  const all = gears.flat();
  const box = { x0: Math.min(...all.map((g) => g.cx - g.r)), y0: Math.min(...all.map((g) => g.cy - g.r)), x1: Math.max(...all.map((g) => g.cx + g.r)), y1: Math.max(...all.map((g) => g.cy + g.r)) };
  return { gears, belts, shafts, box };
}

/** Outer tangent points of a belt around two pulleys: offset by the normal turned so the line touches both circles. */
function beltLines(a: Gear, b: Gear): [number, number, number, number][] {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const sn = Math.max(-1, Math.min(1, (a.r - b.r) / d));
  const cs = Math.sqrt(1 - sn * sn);
  return [1, -1].map((side) => {
    const mx = -uy * side * cs + ux * sn;
    const my = ux * side * cs + uy * sn;
    return [a.cx + a.r * mx, a.cy + a.r * my, b.cx + b.r * mx, b.cy + b.r * my] as [number, number, number, number];
  });
}

const W_FIT = W - 40;
const H_FIT = 220;

export function gearDiagram(st: GearState, r: CalcReport): SVGSVGElement {
  const stages = (st.stages ?? []).filter((s) => s.z1 > 0 && s.z2 > 0);
  const solved = st.solveFor;
  const res = (k: string) => r.results.find((x) => x.key === k);
  // fit: the largest gear gets R_MAX; shrink (never grow, or every gear would hit the clamp) until the train fits
  const zMax = Math.max(1, ...stages.flatMap((s) => [s.z1, s.z2]));
  let c = R_MAX / zMax;
  let L = layout(stages, c, solved === 'z2' && r.ok);
  for (let k = 0; k < 8; k++) {
    const f = Math.min(W_FIT / (L.box.x1 - L.box.x0), H_FIT / (L.box.y1 - L.box.y0));
    if (f >= 1) break;
    c *= f * 0.995;
    L = layout(stages, c, solved === 'z2' && r.ok);
  }
  const ox = (W - (L.box.x1 - L.box.x0)) / 2 - L.box.x0;
  const oy = 76 - L.box.y0;
  const shift = (g: Gear) => ((g.cx += ox), (g.cy += oy));
  L.gears.flat().forEach(shift);
  const shaftX = L.shafts.map(([x]) => x + ox);
  const shaftY = L.shafts.map(([, y]) => y + oy);
  const top = 76;
  const bottom = L.box.y1 - L.box.y0 + 76;
  const H = bottom + 74;
  const s = new Schematic(W, H);

  // filled gears largest first, so every smaller gear stays visible on top (gears in different planes overlap in a
  // front view); then rings (unfilled, so the pinion and anything behind shows through) and belts on top
  for (const g of L.gears.flat().filter((x) => !x.ring).sort((a, b) => b.r - a.r)) s.shape('path', { d: gearPath(g), class: `sch-block ${g.tone}`.trim() });
  for (const g of L.gears.flat().filter((x) => x.ring)) {
    s.shape('path', { d: gearPath(g), class: `sch-block ${g.tone}`.trim(), style: 'fill: none' });
    s.shape('circle', { cx: g.cx, cy: g.cy, r: g.r + 4, class: `sch-body ${g.tone}`.trim(), fill: 'none' });
  }
  for (const b of L.belts) for (const [x1, y1, x2, y2] of beltLines(b.a, b.b)) s.shape('line', { x1, y1, x2, y2, class: 'sch-body', fill: 'none' });
  // shaft centres
  shaftX.forEach((x, k) => s.shape('circle', { cx: x, cy: shaftY[k], r: 3, class: 'sch-body', fill: 'var(--sch-ink)' }));
  // shafts closer than the widest speed label ("in 3000 rpm", bold) apart: alternate their labels up/down a row
  const stag: boolean[] = shaftX.map(() => false);
  for (let k = 1; k < shaftX.length; k++) stag[k] = !stag[k - 1] && shaftX[k] - shaftX[k - 1] < 110;

  // direction arrows and speeds above each shaft; tooth counts under each shaft
  const d = r.ok ? (r.details as { cum: { dir: 1 | -1 }[] } | undefined) : undefined;
  const nIn = solved === 'in' ? (res('nIn')?.value as number) : st.nIn;
  let n = Number.isFinite(nIn) ? nIn : NaN;
  let dir = 1;
  const yArc = top - 14;
  shaftX.forEach((x, k) => {
    if (k > 0) {
      n /= stageRatio(stages[k - 1]);
      dir = d?.cum[k - 1]?.dir ?? dir;
    }
    const first = k === 0;
    const lastShaft = k === shaftX.length - 1;
    const tone = (first && solved === 'in') || (lastShaft && solved === 'out') ? 'solved' : '';
    // arc over the shaft: clockwise (dir +1, input taken as clockwise) or counter-clockwise
    const rr = 12;
    const a1 = (-150 * Math.PI) / 180;
    const a2 = (-30 * Math.PI) / 180;
    const p1 = [x + rr * Math.cos(a1), yArc + 8 + rr * Math.sin(a1)];
    const p2 = [x + rr * Math.cos(a2), yArc + 8 + rr * Math.sin(a2)];
    s.shape('path', { d: `M ${p1[0].toFixed(1)} ${p1[1].toFixed(1)} A ${rr} ${rr} 0 0 1 ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`, class: `sch-arrow ${tone}`.trim(), fill: 'none' });
    const tip = dir === 1 ? p2 : p1;
    const from = dir === 1 ? [tip[0] - 3, tip[1] - 4] : [tip[0] + 3, tip[1] - 4];
    s.arrow([from[0], from[1]], [tip[0], tip[1] + 1], { head: 6, tone });
    const lab = first ? 'in' : lastShaft ? 'out' : '';
    const rpmT = Number.isFinite(n) ? `${+(n / RPM).toPrecision(4)} rpm` : '—';
    const stagger = stag[k] ? -14 : 0;
    s.text(x, yArc - 8 + stagger, lab ? `${lab} ${rpmT}` : rpmT, `${lab ? 'sch-label' : 'sch-value'} ${tone}`.trim());
  });
  const yZ = bottom + 20;
  L.gears.forEach((shaft, k) => {
    const teeth = shaft.filter((g) => g.z > 0);
    if (!teeth.length) return;
    const zs = teeth.map((g) => `${g.z}`);
    // shaft k: driven gear of stage k (first in the list for k > 0), then the driver of stage k+1
    const parts = k === 0 ? [`z ${zs[0]}`] : zs.length > 1 ? [`${zs[0]} · ${zs[1]}`] : [`z ${zs[0]}`];
    const tone = k === L.gears.length - 1 && solved === 'z2' ? 'solved' : '';
    const stagger = stag[k] ? 14 : 0;
    s.text(shaftX[k], yZ + stagger, parts[0], `sch-value ${tone}`.trim());
  });
  const ratio = res('ratio');
  s.text(8, H - 8, `${stages.length} stage${stages.length > 1 ? 's' : ''} · i = ${ratio?.display ?? '—'} · teeth under each shaft (driven · driver)`, 'sch-hint', 'start');
  return s.svg();
}
