/** Ground-plane return-path impedance — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { abs } from '@/core/math/complex';
import { si } from '@/core/units';
import { U_COND, U_FREQ, U_LEN_PCB, U_THICK, withDefault } from '@/core/unitsets';
import { invert } from '@/core/calc/solve';
import { C0, type SlotGeom, groverTape, hhmSlot, skinDepth, slotInductance, slotLprime, slotResonance, slotZ, spreadFactor, stripInductance, surfaceZ, traceReturnL } from './model';

export const ID = 'emc/ground-plane-impedance';

export type Solve = 'vb' | 'w' | 'len' | 'slen' | 'tr' | 'di';

export interface GpState {
  solveFor: Solve;
  mode: 'strip' | 'slot';
  len: number;
  lenUnit: string;
  w: number;
  wUnit: string;
  t: number;
  tUnit: string;
  sigma: number;
  sigmaUnit: string;
  faces: 'one' | 'both';
  spread: 'uniform' | 'trace';
  h: number;
  hUnit: string;
  slen: number;
  slenUnit: string;
  dEnd: number;
  dEndUnit: string;
  g: number;
  gUnit: string;
  we: number;
  weUnit: string;
  ends: 'closed' | 'open';
  eeff: number;
  /** which slot estimate sets the ground bounce */
  slotModel: 'max' | 'line' | 'hhm';
  di: number;
  tr: number;
  trUnit: string;
  f: number;
  fUnit: string;
  vb: number;
}

export const defaults = (): GpState => ({
  solveFor: 'vb',
  mode: 'strip',
  len: 20e-3,
  lenUnit: 'mm',
  w: 5e-3,
  wUnit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
  sigma: 5.8e7,
  sigmaUnit: 'MS/m',
  faces: 'both',
  spread: 'uniform',
  h: 0.2e-3,
  hUnit: 'mm',
  slen: 30e-3,
  slenUnit: 'mm',
  dEnd: 10e-3,
  dEndUnit: 'mm',
  g: 0.5e-3,
  gUnit: 'mm',
  we: 10e-3,
  weUnit: 'mm',
  ends: 'closed',
  eeff: 2.65,
  slotModel: 'max',
  di: 0.1,
  tr: 1e-9,
  trUnit: 'ns',
  f: 100e6,
  fUnit: 'MHz',
  vb: 1.05,
});

const U_T: Record<string, number> = { ps: 1e-12, ns: 1e-9, 'µs': 1e-6 };
const isStrip = (s: Record<string, any>) => s.mode === 'strip';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Return path',
    note: 'Click ◎ to choose the unknown.',
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: 'Geometry',
        options: [
          { value: 'strip', label: 'Plane strip / neck' },
          { value: 'slot', label: 'Trace crossing a slot' },
        ],
        apply: (v, s) => {
          if ((v === 'slot' && (s.solveFor === 'w' || s.solveFor === 'len')) || (v === 'strip' && s.solveFor === 'slen')) s.solveFor = 'vb';
        },
        help: 'A strip of plane the return current must flow along (a neck between plane areas, a ground finger or strap), or a signal trace crossing a slot or gap in its reference plane, which forces the return current round the slot end.',
      },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Strip length', units: U_LEN_PCB, unitKey: 'lenUnit', solvable: true, min: 1e-4, max: 10, visible: isStrip, help: 'Length of the strip in the direction the current flows.' },
      { kind: 'number', key: 'w', symbol: 'w', label: 'Strip width', units: U_LEN_PCB, unitKey: 'wUnit', solvable: true, min: 1e-5, max: 1, visible: isStrip, help: 'Width of copper the current spreads over. Solve (◎) for the width that meets the ground-bounce target.' },
      { kind: 'number', key: 't', symbol: 't', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 1e-7, max: 1e-3, visible: isStrip, help: '1 oz = 35 µm.' },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e5, max: 1e8, visible: isStrip, help: 'Copper 58 MS/m (annealed); electrodeposited PCB copper is a few percent lower.' },
      {
        kind: 'select',
        key: 'faces',
        label: 'Current flows on',
        options: [
          { value: 'both', label: 'Both faces (isolated strip)' },
          { value: 'one', label: 'One face (return under a trace)' },
        ],
        visible: isStrip,
        help: 'At high frequency the current crowds to the surface. A return current under a signal trace flows on the face towards the trace; an isolated strip carries it on both faces.',
      },
      {
        kind: 'select',
        key: 'spread',
        label: 'Current spread',
        options: [
          { value: 'uniform', label: 'Uniform across the width' },
          { value: 'trace', label: 'Under a trace at height h' },
        ],
        visible: isStrip,
        help: 'The return current of a trace concentrates under it: J ∝ 1/(1 + (x/h)²) (Ott). This raises the resistance; the inductance is still taken for a uniform current.',
      },
      { kind: 'number', key: 'h', symbol: 'h', label: 'Trace height', units: U_LEN_PCB, unitKey: 'hUnit', min: 1e-6, max: 0.1, visible: (s) => isStrip(s) && s.spread === 'trace', help: 'Height of the signal trace above the plane (the dielectric thickness).' },
      // ◎ on the slot length only means something with both ends closed (with an open end the return goes round the
      // closed end whatever the length), so solving for it closes the ends; the help says so
      { kind: 'number', key: 'slen', symbol: 'ℓ_slot', label: 'Slot length', units: U_LEN_PCB, unitKey: 'slenUnit', solvable: true, min: 1e-4, max: 10, visible: (s) => !isStrip(s), onSolve: (_s, root) => { if (root.ends === 'open') root.ends = 'closed'; }, help: 'Total length of the slot or gap in the plane. Solve (◎) for the longest slot (closed at both ends) that meets the target.' },
      { kind: 'number', key: 'dEnd', symbol: 'd', label: 'Crossing to slot end', units: U_LEN_PCB, unitKey: 'dEndUnit', min: 1e-5, max: 10, visible: (s) => !isStrip(s), help: 'Distance along the slot from where the trace crosses it to the nearer end (to the closed end if the slot runs off the plane).' },
      { kind: 'number', key: 'g', symbol: 'g', label: 'Slot width', units: U_LEN_PCB, unitKey: 'gUnit', min: 1e-6, max: 0.1, visible: (s) => !isStrip(s), help: 'Gap between the copper on each side of the slot.' },
      { kind: 'number', key: 'we', symbol: 'W_e', label: 'Copper beside slot', units: U_LEN_PCB, unitKey: 'weUnit', min: 1e-5, max: 1, visible: (s) => !isStrip(s), help: 'Width of plane on each side of the slot (to the board edge or the next opening). The result depends on it only logarithmically.' },
      {
        kind: 'select',
        key: 'ends',
        label: 'Slot ends',
        options: [
          { value: 'closed', label: 'Both in copper' },
          { value: 'open', label: 'One runs off the plane' },
        ],
        visible: (s) => !isStrip(s),
        apply: (v, s) => {
          if (v === 'open' && s.solveFor === 'slen') s.solveFor = 'vb';
        },
        help: 'A slot closed at both ends lets the return current round either end. A slot that reaches the plane edge (a split) leaves only the closed end.',
      },
      {
        kind: 'select',
        key: 'slotModel',
        label: 'Slot estimate',
        options: [
          { value: 'max', label: 'Larger of the two' },
          { value: 'line', label: 'Slot-line model' },
          { value: 'hhm', label: 'Hall–Hall–McCall' },
        ],
        visible: (s) => !isStrip(s),
        help: 'Two estimates of the inductance a slot adds: the page’s slot-line model (two shorted slot-line stubs) and the published rule of thumb of Hall, Hall & McCall, 5·D·ln(D/W) nH. They differ by 2–4×; the larger is the conservative choice.',
      },
      { kind: 'number', key: 'eeff', symbol: 'ε_eff', label: 'Slot permittivity', min: 1, max: 20, visible: (s) => !isStrip(s), help: 'Effective permittivity seen by the slot line: about (ε_r + 1)/2 for a plane on an outer layer, ε_r for an inner plane. It only sets the slot resonance.' },
    ],
  },
  {
    kind: 'section',
    title: 'Switching',
    note: 'Ground bounce V = L·ΔI/t_r.',
    fields: [
      { kind: 'number', key: 'di', symbol: 'ΔI', label: 'Current step', unit: 'A', solvable: true, min: 1e-6, max: 1e4, help: 'Total return current that switches through the path (e.g. outputs switching at once × their current).' },
      { kind: 'number', key: 'tr', symbol: 't_r', label: 'Edge time', units: U_T, unitKey: 'trUnit', solvable: true, min: 1e-12, max: 1e-3, help: 'Rise or fall time of the current edge. Ground bounce uses ΔI/t_r.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: withDefault(U_FREQ, 'MHz'), unitKey: 'fUnit', min: 1, max: 1e11, help: 'Frequency for the impedance readout (about 0.35/t_r is the knee of the edge).' },
      { kind: 'number', key: 'vb', symbol: 'V_gb', label: 'Ground bounce', unit: 'V', solvable: true, min: 0, max: 1e9, help: 'Calculated in analysis. When solving for another quantity this is the target to design to (a noise margin, e.g. 0.1–0.3 V).' },
    ],
  },
];

const fL = (v: number) => si(v, 'm', 3);
const fH = (v: number, d = 4) => si(v, 'H', d);
const fV = (v: number, d = 4) => si(v, 'V', d);
const LBL: Record<Solve, string> = { vb: 'Ground bounce', w: 'Strip width', len: 'Strip length', slen: 'Slot length', tr: 'Edge time', di: 'Current step' };

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 5m, 35u or 1n.`]);
  return v;
}

/** Inductance of the return path (H) for a state. */
export function pathL(s: GpState): number {
  if (s.mode === 'strip') {
    if (s.spread !== 'trace') return stripInductance(s.len, s.w);
    // under a trace: the plane's partial inductance less its mutual with the trace (floored at 0: rounding)
    const t = traceReturnL(s.len, s.w, s.h);
    return Math.max(t.lp - t.m, 0);
  }
  return slotLs(s).used;
}
/**
 * The copper beside the slot only counts out to about the detour length: L′ falls without limit as W_e grows,
 * which is unphysical, so W_e is capped at the slot length.
 */
export const weEff = (s: GpState) => Math.min(s.we, s.slen);
export const slotGeom = (s: GpState): SlotGeom => ({ a: s.dEnd, b: s.slen - s.dEnd, lp: slotLprime(s.g, weEff(s)), eeff: s.eeff, ends: s.ends });
/** Slot inductance by the slot-line model and by Hall–Hall–McCall, and the one used for the ground bounce. */
export function slotLs(s: GpState): { line: number; hhm: number; used: number } {
  const line = slotInductance(slotGeom(s));
  const hhm = hhmSlot(s.ends === 'open' ? s.dEnd : s.slen / 2, s.g);
  const used = s.slotModel === 'line' ? line : s.slotModel === 'hhm' ? hhm : Math.max(line, hhm);
  return { line, hhm, used };
}

/** Strip resistance and internal reactance at f (Ω). */
export function stripRX(s: GpState, f: number): { r: number; x: number } {
  const zs = surfaceZ(f, s.sigma, s.t, s.faces);
  const k = s.len * spreadFactor(s.w, s.spread === 'trace' ? s.h : null);
  return { r: zs.re * k, x: zs.im * k };
}

export function compute(st: GpState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: GpState): CalcReport {
  const s: GpState = { ...st };
  let k = s.solveFor;
  if ((s.mode === 'slot' && (k === 'w' || k === 'len')) || (s.mode === 'strip' && k === 'slen')) k = 'vb';
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: k });
  const pos = (name: string, v: unknown, why: string) => {
    if (!(finite(name, v) > 0)) throw new InputError(`${name} must be more than 0.`, [why]);
  };
  if (s.mode === 'strip') {
    if (k !== 'len') pos('Strip length', s.len, 'The strip length is how far the current flows along the plane strip.');
    if (k !== 'w') pos('Strip width', s.w, 'The strip width is the copper width the current spreads over.');
    pos('Copper thickness', s.t, 'The copper thickness sets the DC resistance: 35 µm for 1 oz copper.');
    pos('Conductivity', s.sigma, 'The conductivity of copper is 58 MS/m.');
    if (s.spread === 'trace') pos('Trace height', s.h, 'The trace height is the dielectric thickness between the signal trace and the plane.');
  } else {
    if (k !== 'slen') pos('Slot length', s.slen, 'The slot length is the total length of the gap in the plane.');
    pos('Distance to the slot end', s.dEnd, 'The distance from the crossing to the slot end sets how far the return current must detour.');
    pos('Slot width', s.g, 'The slot width is the gap between the copper on the two sides.');
    pos('Copper beside the slot', s.we, 'The copper beside the slot is the plane width on each side, to the board edge or the next opening.');
    if (!(finite('Slot permittivity', s.eeff) >= 1)) throw new InputError('The slot permittivity must be 1 or more.', ['The effective permittivity of the slot line lies between 1 (air) and the laminate’s ε_r: about (ε_r + 1)/2 on an outer layer.']);
  }
  if (k !== 'di') pos('Current step', s.di, 'The current step is the return current that switches through the path.');
  if (k !== 'tr') pos('Edge time', s.tr, 'The edge time is the rise or fall time of the switching current.');
  pos('Frequency', s.f, 'The impedance is read out at this frequency.');
  if (k !== 'vb') pos('Ground bounce', s.vb, 'When solving for another quantity, the ground bounce is the target to design to, more than 0 V.');

  // ── solve
  const Lt = k !== 'vb' && k !== 'tr' && k !== 'di' ? (s.vb * s.tr) / s.di : NaN;
  if (s.mode === 'slot' && k !== 'slen' && !(s.dEnd < s.slen))
    return fail(`The distance from the crossing to the slot end (${fL(s.dEnd)}) must be less than the slot length (${fL(s.slen)}).`, [
      'The trace crosses the slot somewhere along its length, so the distance from the crossing to either end is shorter than the slot.',
      'Check the two lengths: for a crossing in the middle of a 30 mm slot the distance to the nearer end is 15 mm.',
    ]);
  if (k === 'w') {
    // the same expression at the ends as inside brent, so a target at an end stays bracketed
    const lw = (w: number) => pathL({ ...s, w });
    const lo = lw(Math.exp(Math.log(1e-5)));
    const hi = lw(Math.exp(Math.log(1)));
    if (Lt >= lo) return fail(`Even a 10 µm wide strip keeps the ground bounce below the target (${fV(s.vb, 3)}).`, ['The inductance of this strip is small enough at any width, so the width is not what limits the ground bounce. Lower the target, or solve for the length or the edge time.']);
    if (Lt <= hi) return fail(`Even a 1 m wide strip gives more ground bounce than the target (${fV(s.vb, 3)}).`, [`A strip ${fL(s.len)} long has at least ${fH(hi, 3)} of partial inductance however wide it is (the inductance falls only logarithmically with width), which with ${si(s.di, 'A', 3)} in ${si(s.tr, 's', 3)} gives ${fV((hi * s.di) / s.tr, 3)}.`, 'To fix it, shorten the path, slow the edge, split the switching current, or let the return current flow in a solid plane right under its signal.']);
    s.w = Math.exp(brent((x) => lw(Math.exp(x)) - Lt, Math.log(1e-5), Math.log(1), 1e-13));
  } else if (k === 'len') {
    const ll = (len: number) => pathL({ ...s, len });
    const hi = ll(Math.exp(Math.log(10)));
    const lo = ll(Math.exp(Math.log(1e-4)));
    if (Lt >= hi) return fail(`Even a 10 m long strip keeps the ground bounce below the target (${fV(s.vb, 3)}).`, ['The target is so generous that the length is not what limits the ground bounce. Lower the target to your noise margin.']);
    if (Lt <= lo) return fail(`Even a 0.1 mm long strip gives more ground bounce than the target (${fV(s.vb, 3)}).`, [`The current step ${si(s.di, 'A', 3)} in ${si(s.tr, 's', 3)} is so fast that even the shortest strip exceeds the target. Slow the edge, reduce the current step or raise the target.`]);
    s.len = Math.exp(brent((x) => ll(Math.exp(x)) - Lt, Math.log(1e-4), Math.log(10), 1e-13));
  } else if (k === 'slen') {
    if (s.ends === 'open')
      return fail('A slot that runs off the plane forces the return current round its closed end, so its length past the crossing does not change the inductance.', [
        'With one end open the return current can only go round the closed end, a distance d from the crossing each way. The slot length beyond the crossing only moves the slot resonance.',
        'Solve for the edge time or the current step instead, or change the distance to the closed end.',
      ]);
    const ls = (slen: number) => pathL({ ...s, slen });
    const lMax = ls(10);
    if (Lt >= lMax) return fail(`The ground bounce stays below the target (${fV(s.vb, 3)}) for any slot up to 10 m long.`, [`For a crossing ${fL(s.dEnd)} from the nearer end the slot adds at most ${fH(lMax, 3)} by the chosen estimate, so its length does not limit the ground bounce.`, 'Lower the target, or solve for the edge time instead.']);
    // the estimate grows with the slot length (the larger of two models may switch over): take the shortest
    // slot that reaches the target, i.e. the longest one that stays within it
    const inv = invert(ls, Lt, { lo: s.dEnd * (1 + 1e-9), hi: 10, samples: 120 });
    if (!inv.ok) return fail(`Even a slot just longer than the crossing distance (${fL(s.dEnd)}) gives more ground bounce than the target (${fV(s.vb, 3)}).`, ['The return current must detour at least to the near end of the slot. Move the crossing closer to the slot end, close the slot next to the crossing (a stitching capacitor), slow the edge, or raise the target.']);
    s.slen = inv.roots[0];
  }
  let L = pathL(s);
  if ((k === 'tr' || k === 'di') && !(L > 0))
    return fail('This return path adds no inductance by the chosen estimate, so the ground bounce does not limit the edge time or the current.', [
      'Ground bounce is L·ΔI/t_r. The Hall–Hall–McCall rule gives no inductance for a slot shorter than it is wide (its logarithm goes to zero there), and a wide plane under a trace can cancel its own inductance.',
      'Choose the slot-line model or the larger of the two estimates, or solve for the ground bounce instead.',
    ]);
  if (k === 'tr') {
    s.tr = (L * s.di) / s.vb;
    if (s.tr > 1e-3 || s.tr < 1e-12) return fail(`The edge time would have to be ${si(s.tr, 's', 3)}, outside 1 ps to 1 ms.`, ['The edge time that gives the target ground bounce is L·ΔI/V. Check the current step and the target.']);
  } else if (k === 'di') {
    s.di = (s.vb * s.tr) / L;
    if (s.di > 1e4 || s.di < 1e-6) return fail(`The current step would have to be ${si(s.di, 'A', 3)}, outside 1 µA to 10 kA.`, ['The current step that gives the target ground bounce is V·t_r/L. Check the edge time and the target.']);
  }
  L = pathL(s);
  const vb = (L * s.di) / s.tr;
  if (k === 'vb') s.vb = vb;

  // ── impedance and crossover
  const rep: CalcReport = { ...emptyReport(ID), solveFor: k };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];
  const solvedUnit: Record<Solve, string> = { vb: 'V', w: 'm', len: 'm', slen: 'm', tr: 's', di: 'A' };
  if (k !== 'vb') res.push(item(k, LBL[k], s[k], solvedUnit[k], si(s[k], solvedUnit[k], 4), { symbol: { w: 'w', len: 'ℓ', slen: 'ℓ_slot', tr: 't_r', di: 'ΔI', vb: 'V_gb' }[k], primary: true, solved: true, note: `for ${fV(s.vb, 3)} of ground bounce` }));
  res.push(item('vb', 'Ground bounce', s.vb, 'V', fV(s.vb), { symbol: 'V_gb', primary: true, solved: k === 'vb', note: k === 'vb' ? `${fH(L, 3)} × ${si(s.di, 'A', 3)} / ${si(s.tr, 's', 3)}` : 'target' }));
  const tr = s.mode === 'strip' && s.spread === 'trace' ? traceReturnL(s.len, s.w, s.h) : null;
  res.push(item('L', s.mode === 'strip' ? (tr ? 'Net plane inductance' : 'Partial inductance') : 'Slot inductance', L, 'H', fH(L), { symbol: s.mode === 'strip' ? (tr ? 'L_p − M' : 'L_p') : 'L_slot', primary: true, note: s.mode === 'strip' ? (tr ? 'plane share, mutual with the trace removed' : 'uniform current, thin strip') : 'added by the detour' }));
  if (s.mode === 'strip') {
    const at = stripRX(s, s.f);
    const z = Math.hypot(at.r, 2 * Math.PI * s.f * L + at.x);
    const rdc = stripRX(s, 0).r;
    const fx = crossover(s, L);
    res.push(
      item('zf', `|Z| at ${si(s.f, 'Hz', 3)}`, z, 'Ω', si(z, 'Ω', 4), { symbol: '|Z|', primary: true, note: `R ${si(at.r, 'Ω', 3)} · ωL ${si(2 * Math.PI * s.f * L, 'Ω', 3)}` }),
      item('fx', 'Inductance dominates above', fx, 'Hz', si(fx, 'Hz', 3), { symbol: 'f_x', primary: true, note: 'ωL = R(f)' }),
    );
    const g = 'Strip';
    const delta = skinDepth(s.f, s.sigma);
    res.push(
      item('rdc', 'DC resistance', rdc, 'Ω', si(rdc, 'Ω', 4), { symbol: 'R_dc', group: g }),
      item('rac', `Resistance at ${si(s.f, 'Hz', 3)}`, at.r, 'Ω', si(at.r, 'Ω', 4), { symbol: 'R_ac', group: g, note: `${(at.r / rdc).toFixed(2)} × R_dc` }),
      item('rs', 'Sheet resistance at f', surfaceZ(s.f, s.sigma, s.t, s.faces).re, 'Ω', `${si(surfaceZ(s.f, s.sigma, s.t, s.faces).re, 'Ω', 3)}/□`, { symbol: 'R_□', group: g, note: `DC ${si(1 / (s.sigma * s.t), 'Ω', 3)}/□` }),
      item('delta', 'Skin depth at f', delta, 'm', si(delta, 'm', 3), { symbol: 'δ', group: g, note: delta < s.t ? `thinner than the copper (${si(s.t, 'm', 3)})` : 'thicker than the copper' }),
      item('lint', 'Internal inductance at f', at.x / (2 * Math.PI * s.f), 'H', fH(at.x / (2 * Math.PI * s.f), 3), { symbol: 'L_int', group: g }),
      item('lGrover', 'Grover thin-tape estimate', groverTape(s.len, s.w), 'H', fH(groverTape(s.len, s.w), 4), { symbol: 'L_G', group: g, note: s.len > 2 * s.w ? 'ℓ ≫ w approximation' : 'not valid for ℓ ≲ w' }),
      item('squares', 'Squares', s.len / s.w, '', (s.len / s.w).toPrecision(3), { symbol: 'ℓ/w', group: g }),
      ...(tr
        ? [
            item('lpJ', 'Plane partial inductance', tr.lp, 'H', fH(tr.lp, 4), { symbol: 'L_p', group: g, note: 'current concentrated under the trace' }),
            item('mJ', 'Mutual with the trace', tr.m, 'H', fH(tr.m, 4), { symbol: 'M', group: g }),
          ]
        : []),
    );
    if (s.spread === 'trace' && s.w > 20 * s.h) rep.notes.push(`The return current under the trace spreads only about ±3h (${si(3 * s.h, 'm', 3)}) to each side; most of the ${fL(s.w)} width carries little current, so it adds little.`);
    if (s.len < s.w) rep.notes.push('The strip is wider than it is long: the current spreads in from the narrower contacts in practice, so treat the inductance as a lower bound.');
  } else {
    const gm = slotGeom(s);
    const sl = slotLs(s);
    // the slot-line impedance scaled to the inductance in use (same resonance, larger level for Hall–Hall–McCall)
    const z = abs(slotZ(gm, s.f)) * (sl.line > 0 ? sl.used / sl.line : 1);
    const fr = slotResonance(gm);
    const v = C0 / Math.sqrt(s.eeff);
    res.push(
      item('zf', `|Z| at ${si(s.f, 'Hz', 3)}`, z, 'Ω', si(z, 'Ω', 4), { symbol: '|Z_slot|', primary: true, tone: s.f > 0.5 * fr ? 'warn' : '', note: s.f > 0.5 * fr ? 'near the slot resonance' : 'inductive' }),
      item('fres', 'Slot resonance', fr, 'Hz', si(fr, 'Hz', 3), { symbol: 'f_slot', primary: true, note: s.ends === 'closed' ? 'half-wave: λ/2 = ℓ_slot' : 'quarter-wave (one end open)' }),
    );
    const g = 'Slot line';
    res.push(
      item('lp', 'Inductance per length', gm.lp, 'H/m', `${si(gm.lp * 1e-3, 'H', 3)}/mm`, { symbol: 'L′', group: g, note: 'μ₀K(k)/K(k′)' }),
      item('zsl', 'Slot-line impedance', gm.lp * v, 'Ω', si(gm.lp * v, 'Ω', 3), { symbol: 'Z_sl', group: g }),
      item('a', 'Detour to the near end', gm.a, 'm', fL(gm.a), { symbol: 'a', group: g }),
      item('b', 'Detour to the far end', gm.b, 'm', s.ends === 'open' ? 'open (off the plane)' : fL(gm.b), { symbol: 'b', group: g }),
      item('weEff', 'Copper beside slot used', weEff(s), 'm', fL(weEff(s)), { symbol: 'W_e', group: g, note: s.we > s.slen ? 'capped at the slot length' : undefined }),
    );
    const g3 = 'Slot estimates';
    res.push(
      item('lLine', 'Slot-line model', sl.line, 'H', fH(sl.line, 3), { symbol: 'L_sl', group: g3, note: s.slotModel === 'hhm' ? '' : sl.used === sl.line ? 'used' : '' }),
      item('lHhm', 'Hall–Hall–McCall', sl.hhm, 'H', fH(sl.hhm, 3), { symbol: 'L_HHM', group: g3, note: `5·D·ln(D/W) nH, D = ${fL(s.ends === 'open' ? s.dEnd : s.slen / 2)}${sl.used === sl.hhm && s.slotModel !== 'line' ? ' · used' : ''}` }),
      item('lRatio', 'Spread between them', Math.max(sl.line, sl.hhm) / Math.max(Math.min(sl.line, sl.hhm), 1e-30), '', `${(Math.max(sl.line, sl.hhm) / Math.max(Math.min(sl.line, sl.hhm), 1e-30)).toFixed(1)} ×`, { group: g3 }),
    );
    rep.notes.push(`The slot inductance is an estimate: the slot-line model gives ${fH(sl.line, 3)} and the Hall–Hall–McCall rule ${fH(sl.hhm, 3)}; published estimates for crossing a split run to 5–10 nH (Ott). ${s.slotModel === 'max' ? 'The page uses the larger one.' : 'The page uses the one you chose.'}`);
    rep.warnings.push(`The trace’s return current cannot flow under it across the slot and detours ${fL(gm.a)} to the slot end and back, adding ${fH(L, 3)}. Route the trace around the slot, close the slot, or put a stitching capacitor (or a bridge of copper) next to the crossing.`);
    if (s.f > 0.5 * fr) rep.warnings.push(`At ${si(s.f, 'Hz', 3)} the slot is near its resonance (${si(fr, 'Hz', 3)}): it then radiates as a slot antenna and the lumped inductance no longer describes it.`);
  }
  const g2 = 'Switching';
  res.push(
    item('didt', 'Current slope', s.di / s.tr, 'A/s', `${((s.di / s.tr) * 1e-9).toPrecision(3)} A/ns`, { symbol: 'ΔI/t_r', group: g2 }),
    item('fknee', 'Knee frequency of the edge', 0.35 / s.tr, 'Hz', si(0.35 / s.tr, 'Hz', 3), { symbol: 'f_knee', group: g2, note: '0.35/t_r' }),
  );
  rep.results = res;
  if (s.vb > 0.3 && k === 'vb') rep.warnings.push(`${fV(s.vb, 3)} of ground bounce is a large share of a logic noise margin (a few hundred mV). ${s.mode === 'strip' ? 'Widen or shorten the return path, or keep the return in a solid plane under the signal.' : ''}`.trim());
  rep.notes.push(
    s.mode === 'strip' && s.spread === 'trace'
      ? 'Under a trace the plane’s own partial inductance is almost cancelled by its mutual inductance with the trace above (for an infinite plane exactly): only the finite plane’s ends and edges leave the small net value.'
      : 'Partial inductance is the right quantity for the voltage between two points of one return conductor; a signal current running close by in the opposite direction cancels part of it (mutual inductance), so this is an upper estimate.',
    'For the impedance of a power/ground plane pair (cavity and spreading inductance) see the power-plane impedance page.',
  );
  rep.summary = `${s.mode === 'strip' ? `strip ${fL(s.len)} × ${fL(s.w)}` : `slot ${fL(s.slen)}, crossing ${fL(s.dEnd)} from the end`} · L ${fH(L, 3)} · ${si(s.di, 'A', 3)} in ${si(s.tr, 's', 3)} → ${fV(vb, 3)}`;
  rep.details = { L };
  rep.graphs = graphs(s, L);
  return rep;
}

/** Frequency above which ωL exceeds the strip resistance (skin effect included). */
export function crossover(s: GpState, L: number): number {
  const g = (lf: number) => {
    const f = 10 ** lf;
    const rx = stripRX(s, f);
    return 2 * Math.PI * f * L + rx.x - rx.r;
  };
  // no crossover when the net inductance is ~0 (a wide plane under a trace): report it above the range
  if (!(g(12) > 0)) return 1e12;
  if (g(-3) >= 0) return 1e-3;
  return 10 ** brent(g, -3, 12, 1e-12);
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(s: GpState, L: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  if (s.mode === 'strip') {
    const fx = crossover(s, L);
    const fs = logspace(Math.max(1, Math.min(fx, s.f) / 1e3), Math.max(fx, s.f) * 1e3, 241);
    const rx = fs.map((f) => stripRX(s, f));
    out.push({
      id: 'impedance',
      title: 'Return-path impedance',
      subtitle: `${fL(s.len)} × ${fL(s.w)} · ${si(s.t, 'm', 3)} copper`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'z', label: 'Impedance', unit: 'Ω', log: true }],
      series: [
        { label: '|Z|', x: fs, y: fs.map((f, i) => Math.hypot(rx[i].r, 2 * Math.PI * f * L + rx[i].x)), axis: 'z', width: 2.2 },
        { label: 'R (skin effect)', x: fs, y: rx.map((q) => q.r), axis: 'z', color: '#c47b17', width: 1.5 },
        { label: 'ωL', x: fs, y: fs.map((f, i) => 2 * Math.PI * f * L + rx[i].x), axis: 'z', color: '#4f8a8b', width: 1.5, dash: [5, 3] },
      ],
      vlines: [{ value: fx, label: `f_x ${si(fx, 'Hz', 3)}`, dash: [2, 3], color: '#9a8f7a' }, { value: s.f, label: `f ${si(s.f, 'Hz', 3)}` }],
      markers: [{ x: s.f, y: Math.hypot(stripRX(s, s.f).r, 2 * Math.PI * s.f * L + stripRX(s, s.f).x), axis: 'z', label: si(Math.hypot(stripRX(s, s.f).r, 2 * Math.PI * s.f * L + stripRX(s, s.f).x), 'Ω', 3) }],
    });
  } else {
    const gm = slotGeom(s);
    const fr = slotResonance(gm);
    const fs = logspace(fr / 1e3, fr * 1.6, 400).filter((f) => Math.abs(f / fr - 1) > 0.004);
    out.push({
      id: 'impedance',
      title: 'Slot impedance in the return path',
      subtitle: `slot ${fL(s.slen)} × ${fL(s.g)}, crossing ${fL(s.dEnd)} from the end`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'z', label: '|Z|', unit: 'Ω', log: true }],
      series: [
        { label: '|Z_slot| (slot line)', x: fs, y: fs.map((f) => Math.min(Math.max(abs(slotZ(gm, f)), 1e-6), 1e6)), axis: 'z', width: 2.2 },
        { label: 'ωL (estimate used)', x: fs, y: fs.map((f) => 2 * Math.PI * f * L), axis: 'z', color: '#c47b17', width: 1.4, dash: [5, 3] },
      ],
      vlines: [{ value: fr, label: `resonance ${si(fr, 'Hz', 3)}`, color: '#8b1e1e', dash: [6, 4] }, ...(s.f < fr * 1.6 && s.f > fr / 1e3 ? [{ value: s.f, label: `f ${si(s.f, 'Hz', 3)}` }] : [])],
    });
  }
  const trs = logspace(Math.min(s.tr / 30, 1e-10), Math.max(s.tr * 30, 1e-8), 121);
  out.push({
    id: 'bounce',
    title: 'Ground bounce vs edge time',
    subtitle: `ΔI = ${si(s.di, 'A', 3)}, L = ${fH(L, 3)}`,
    x: { label: 'Edge time', unit: 's', log: true },
    y: [{ id: 'v', label: 'Ground bounce', unit: 'V', log: true }],
    series: [{ label: 'V = L·ΔI/t_r', x: trs, y: trs.map((t) => (L * s.di) / t), axis: 'v', width: 2.2 }],
    hlines: s.solveFor !== 'vb' ? [{ value: s.vb, label: `target ${fV(s.vb, 3)}`, axis: 'v', color: '#8b1e1e', dash: [6, 4] }] : [],
    markers: [{ x: s.tr, y: (L * s.di) / s.tr, axis: 'v', label: fV((L * s.di) / s.tr, 3) }],
  });
  return out;
}

export const def: CalcDef<GpState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Plane-strip return path: surface impedance with skin effect (Z_s = (1+j)/(σδ)·coth((1+j)t/δ), one or both faces), return-current spread under a trace J ∝ 1/(1+(x/h)²) (Ott), exact thin-strip partial self-inductance from the filament mutual inductance (Ruehli; Paul, Inductance: Loop and Partial) checked against Grover; slot crossing as two slot-line stubs with L′ = μ₀K(k)/K(k′) (coplanar-strip conformal map, Gupta–Garg–Bahl); ground bounce V = L·ΔI/t_r (Bogatin). Solve-for by Brent or in closed form.',
  fields,
  defaults,
  solve: {
    default: 'vb',
    analysis: 'vb',
    options: [
      { key: 'vb', label: 'Ground bounce (analysis)' },
      { key: 'w', label: 'Strip width for a target bounce' },
      { key: 'len', label: 'Longest strip for a target bounce' },
      { key: 'slen', label: 'Longest slot for a target bounce' },
      { key: 'tr', label: 'Fastest edge for a target bounce' },
      { key: 'di', label: 'Largest current step for a target bounce' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: '5 mm × 20 mm ground neck, 100 mA in 1 ns', state: defaults() },
    { id: 'width', label: 'Neck width for 0.2 V of bounce', state: { ...defaults(), solveFor: 'w', vb: 0.2 } },
    { id: 'trace', label: 'Return under a 50 Ω trace (h 0.2 mm), 50 mm of plane, 1 GHz', state: { ...defaults(), len: 50e-3, w: 20e-3, faces: 'one', spread: 'trace', h: 0.2e-3, f: 1e9, fUnit: 'GHz', di: 0.02, tr: 0.2e-9, trUnit: 'ps' } },
    { id: 'slot', label: 'Clock trace crossing a 30 mm slot 10 mm from its end', state: { ...defaults(), mode: 'slot', di: 0.05, tr: 0.5e-9, f: 500e6 } },
    { id: 'split', label: 'Split plane: fastest edge for 0.1 V, crossing 40 mm from the closed end', state: { ...defaults(), mode: 'slot', solveFor: 'tr', slen: 60e-3, dEnd: 40e-3, ends: 'open', di: 0.05, vb: 0.1, f: 100e6 } },
  ],
};
