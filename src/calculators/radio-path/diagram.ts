/** Line of Sight & Fresnel Clearance — the path-profile drawing (DOM). */

import type { CalcReport } from '@/core/calc/types';
import { Schematic } from '@/core/schematic/schematic';
import { si } from '@/core/units';
import type { RadioPathState } from './def';
import { C0, bulge, effRadius, fresnelRadius, horizonArc, path, rayHeight } from './model';

type Pt = [number, number];

const fm = (v: number) => si(v, 'm', 3);
const fkm = (v: number) => (Math.abs(v) >= 1e3 ? `${+(v / 1e3).toPrecision(3)} km` : fm(v));

/**
 * Side view of the path over the smooth effective earth: heights are drawn above the chord joining the
 * antenna feet with a vertical scale of its own (the exaggeration is stated under the drawing), so the
 * earth bulge, the ray, the first Fresnel zone, the 60 % line and the obstacle all read at once.
 */
export function profileDiagram(st: RadioPathState, report: CalcReport): SVGSVGElement | null {
  const det = (report.details ?? {}) as { h1?: number; h2?: number; ho?: number; r1?: number };
  // use the solved values when there is an answer; otherwise draw what the inputs describe
  const h1 = report.ok && det.h1 != null ? det.h1 : st.h1;
  const h2 = report.ok && det.h2 != null ? det.h2 : st.h2;
  const ho = report.ok && det.ho != null ? det.ho : st.ho;
  const { d, x, k, f } = st;
  if (![h1, h2, ho, d, x, k, f].every(Number.isFinite) || !(d > 0) || !(k > 0) || !(f > 0) || h1 < 0 || h2 < 0 || ho < 0) return null;
  const ae = effRadius(k);
  if (d / ae >= Math.PI) return null;
  const P = path(d, h1, h2, ae);
  const lambda = C0 / f;
  const xin = x > 0 && x < d;
  const pReq = Number.isFinite(st.p) ? st.p : 60;

  const W = 460;
  const H = 280;
  const L = 58;
  const R = 402;
  const TOP = 34;
  const BOT = 186;
  const sch = new Schematic(W, H);

  const N = 120;
  const ts = Array.from({ length: N + 1 }, (_, i) => (d * i) / N);
  const earth = ts.map((t) => bulge(P, t));
  const ray = ts.map((t, i) => earth[i] + rayHeight(P, t));
  const fz = ts.map((t) => fresnelRadius(1, lambda, t, d - t));
  const bx = xin ? bulge(P, x) : 0;
  const lo = Math.min(0, ...ray.map((r, i) => r - fz[i]));
  const hi = Math.max(h1, h2, bx + (xin ? ho : 0), ...ray.map((r, i) => r + fz[i]), ...earth, 1e-6);
  const sy = (BOT - TOP) / (hi - lo);
  const X = (t: number) => L + ((R - L) * t) / d;
  const Y = (hgt: number) => BOT - (hgt - lo) * sy;
  const poly = (pts: Pt[]) => pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  // earth (filled down to the bottom of the plot area)
  const ground: Pt[] = ts.map((t, i) => [X(t), Y(earth[i])]);
  sch.shape('polygon', { points: poly([[L, BOT + 14], ...ground, [R, BOT + 14]]), class: 'xs-sub' }, 'back');

  // first Fresnel zone and the 60 % line
  const upper: Pt[] = ts.map((t, i) => [X(t), Y(ray[i] + fz[i])]);
  const lower: Pt[] = ts.map((t, i) => [X(t), Y(ray[i] - fz[i])]);
  sch.shape('polygon', { points: poly([...upper, ...lower.reverse()]), class: 'sch-box' }, 'back');
  sch.shape('polyline', { points: poly(ts.map((t, i) => [X(t), Y(ray[i] - (pReq / 100) * fz[i])])), class: 'sch-arrow dashed', fill: 'none' }, 'back');

  // tangents from each antenna to its radio horizon (dashed, muted), clipped at the far end
  const hz1 = horizonArc(h1, ae);
  const hz2 = horizonArc(h2, ae);
  const tangent = (from1: boolean) => {
    const hz = from1 ? hz1 : hz2;
    // only when the tangent point is near the drawing; far horizons would just cross the picture
    if (!(hz > 0) || hz > d) return false;
    const end = Math.min(hz, d);
    const T = path(hz, from1 ? h1 : h2, 0, ae);
    const pts: Pt[] = [];
    for (let i = 0; i <= 60; i++) {
      const s = (end * i) / 60;
      const t = from1 ? s : d - s;
      pts.push([X(t), Y(bulge(P, t) + rayHeight(T, s))]);
    }
    sch.shape('polyline', { points: poly(pts), class: 'sch-line muted', fill: 'none', 'stroke-dasharray': '3 3', 'stroke-width': 1 }, 'back');
    if (hz <= d) sch.dot(pts[pts.length - 1][0], pts[pts.length - 1][1], 'muted');
    return true;
  };
  const drawn = [tangent(true), tangent(false)].some(Boolean);

  // the direct ray: red when the earth or the obstacle blocks it
  const blocked = report.status?.text === 'BEYOND HORIZON' || report.status?.text === 'OBSTRUCTED';
  sch.wire(ts.map((t, i) => [X(t), Y(ray[i])] as Pt), blocked ? 'hl' : '');

  // antennas
  const sf = st.solveFor;
  const t1 = sf === 'h1' || sf === 'h1los' ? 'solved' : '';
  const t2 = sf === 'h2' || sf === 'h2los' ? 'solved' : '';
  const mast = (xp: number, h: number, tone: string, label: string, side: 'start' | 'end') => {
    sch.wire([[xp, Y(0)], [xp, Y(h)]], tone);
    sch.antenna(xp, Y(h), { size: 14, tone });
    const tx = side === 'end' ? xp - 8 : xp + 8;
    const ty = Math.min(Math.max((Y(0) + Y(h)) / 2, TOP + 12), BOT - 6);
    sch.text(tx, ty - 3, label, `sch-label ${tone}`.trim(), side);
    sch.text(tx, ty + 11, fm(h), `sch-value ${tone}`.trim(), side);
  };
  mast(L, h1, t1, 'h₁', 'end');
  mast(R, h2, t2, 'h₂', 'start');

  // obstacle: a knife edge from the ground up to its top
  if (xin) {
    const c = report.ok ? st.clr : NaN;
    const tone = sf === 'ho' ? 'solved' : Number.isFinite(c) && c < pReq * (1 - 1e-9) - 1e-9 ? 'hl' : '';
    const xo = X(x);
    const yb = Y(bx);
    const yt = Y(bx + ho);
    if (ho > 0 && yb - yt > 1) sch.shape('polygon', { points: poly([[xo - 7, yb], [xo, yt], [xo + 7, yb]]), class: `sch-block ${tone}`.trim() });
    else sch.shape('circle', { cx: xo, cy: yb, r: 2.5, class: `sch-block ${tone}`.trim() });
    // clearance: from the obstacle top to the ray, on the side of the obstacle with more room
    const yr = Y(bulge(P, x) + rayHeight(P, x));
    const right = x <= d / 2;
    const xd = right ? xo + 12 : xo - 12;
    const cTone = sf === 'clr' || sf === 'ho' || sf === 'h1los' || sf === 'h2los' ? 'solved' : tone === 'hl' ? 'hl' : '';
    const cText = report.ok && Number.isFinite(c) ? `c ${c < 0 ? '−' : ''}${+Math.abs(c).toPrecision(3)} %` : 'c';
    // the gap itself as an unlabelled dimension; its values go in the label row under the ground, clear of every line
    if (Math.abs(yr - yt) > 6) sch.dim([xd, yt], [xd, yr], '', { tone: cTone });
    const xc = Math.min(Math.max(xo, L + 100), R - 100);
    sch.text(xc - 40, BOT + 30, `h_o ${fm(ho)}`, `sch-label ${sf === 'ho' ? 'solved' : ''}`.trim(), 'end');
    sch.text(xc, BOT + 30, cText, `sch-label ${cTone}`.trim());
    sch.text(xc + 40, BOT + 30, `F₁ ${fm(fresnelRadius(1, lambda, x, d - x))}`, 'sch-value', 'start');
    // distances
    const yd = BOT + 48;
    sch.dim([L, yd], [xo, yd], `d₁ ${fkm(x)}`, { off: -14 });
    sch.dim([xo, yd], [R, yd], `d₂ ${fkm(d - x)}`, { off: -14 });
  } else {
    sch.dim([L, BOT + 48], [R, BOT + 48], `d ${fkm(d)}`, { off: -14 });
  }

  const vx = (R - L) / d;
  const ex = sy / vx;
  const exText = ex > 1.5 ? `heights × ${ex >= 100 ? Math.round(ex).toLocaleString('en') : +ex.toPrecision(2)} · ` : '';
  sch.text(W / 2, H - 6, `${exText}${drawn ? 'dashed: tangents to the radio horizons' : 'radio horizons'} ${fkm(hz1)} and ${fkm(hz2)}`, 'sch-hint');
  const kText = Math.abs(k - 4 / 3) < 1e-9 ? '4/3' : Math.abs(k - 2 / 3) < 1e-9 ? '2/3' : `${+k.toPrecision(3)}`;
  sch.text(W / 2, 14, `d = ${fkm(d)} · line of sight ${fkm(hz1 + hz2)} · k = ${kText}`, `sch-hint ${d > hz1 + hz2 ? 'hl' : ''}`.trim());
  return sch.svg();
}
