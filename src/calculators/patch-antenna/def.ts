/** Rectangular microstrip patch antenna — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN_PCB, U_THICK, withDefault } from '@/core/unitsets';
import { epsEffKJ, microstripStatic } from '@/calculators/microstrip/model';
import { C0, PROBE_KA_MAX, calcPatch, jacksonCad, deltaL, epsEff, feedPosition, feedResistance, freqFor, lengthFor, probeReactance, widthOpt } from './model';

/**
 * Substrate presets: Dk and loss tangent at 10 GHz from the manufacturers' data sheets (Rogers RO4000 series:
 * design Dk; RT/duroid 5870/5880: process Dk, which Rogers also gives as the 8–40 GHz design value). FR-4 is a
 * generic typical value (no single data sheet); air is a suspended patch.
 */
export const MATERIALS: Record<string, { er: number; tanD: number } | null> = {
  Custom: null,
  'FR-4 (typical)': { er: 4.4, tanD: 0.02 },
  RO4003C: { er: 3.55, tanD: 0.0027 },
  RO4350B: { er: 3.66, tanD: 0.0037 },
  'RT/duroid 5870': { er: 2.33, tanD: 0.0012 },
  'RT/duroid 5880': { er: 2.2, tanD: 0.0009 },
  'Air (suspended)': { er: 1, tanD: 0 },
};

export type Feed = 'inset' | 'qw' | 'probe';

export interface PatchState {
  solveFor: 'w' | 'l' | 'f';
  f: number;
  fUnit: string;
  w: number;
  wUnit: string;
  l: number;
  lUnit: string;
  material: string;
  er: number;
  tanD: number;
  h: number;
  hUnit: string;
  t: number;
  tUnit: string;
  feed: Feed;
  /** which feed quantity is calculated: the position for a target resistance, or the resistance at a position */
  feedSolve: 'y0' | 'rin';
  y0: number;
  y0Unit: string;
  rin: number;
  z0: number;
  dProbe: number;
  dProbeUnit: string;
}

export const defaults = (): PatchState => ({
  solveFor: 'w',
  f: 2.45e9,
  fUnit: 'GHz',
  w: 37.26e-3,
  wUnit: 'mm',
  l: 28.8e-3,
  lUnit: 'mm',
  material: 'FR-4 (typical)',
  er: 4.4,
  tanD: 0.02,
  h: 1.6e-3,
  hUnit: 'mm',
  t: 35e-6,
  tUnit: 'µm',
  feed: 'inset',
  feedSolve: 'y0',
  y0: 10e-3,
  y0Unit: 'mm',
  rin: 50,
  z0: 50,
  dProbe: 1.27e-3,
  dProbeUnit: 'mm',
});

const hasPos = (_s: unknown, r: any) => (r as PatchState).feed !== 'qw';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Patch',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', solvable: true, onUnsolve: (_s, r) => (r.solveFor = 'l'), min: 1e6, max: 3e11, help: 'Resonant frequency of the TM₀₁₀ mode (the one the length L sets). When solved: the frequency at which a patch of length L and width W resonates, fringing included.' },
      { kind: 'number', key: 'w', symbol: 'W', label: 'Width (non-resonant)', units: withDefault(U_LEN_PCB, 'mm'), unitKey: 'wUnit', solvable: true, onUnsolve: (_s, r) => (r.solveFor = 'l'), min: 1e-5, max: 3, help: 'Width of the radiating edges. When solved: the width for an efficient radiator, W = c/(2f)·√(2/(εr + 1)) (Balanis). A wider patch has a lower edge resistance and more bandwidth.' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Length (resonant)', units: withDefault(U_LEN_PCB, 'mm'), unitKey: 'lUnit', solvable: true, solvedWhen: (_s, r) => r.solveFor === 'w' || r.solveFor === 'l', onSolve: (_s, r) => (r.solveFor = 'l'), onUnsolve: (_s, r) => (r.solveFor = 'f'), min: 1e-5, max: 3, help: 'Length between the two radiating edges, along the feed. Slightly shorter than half a guided wavelength because the fields fringe past each edge by ΔL.' },
    ],
  },
  {
    kind: 'section',
    title: 'Substrate',
    fields: [
      {
        kind: 'select',
        key: 'material',
        label: 'Laminate',
        options: Object.keys(MATERIALS),
        apply: (v, s) => {
          const m = MATERIALS[v];
          if (m) {
            s.er = m.er;
            s.tanD = m.tanD;
          }
        },
      },
      { kind: 'number', key: 'er', symbol: 'ε_r', label: 'Relative permittivity', min: 1, max: 30, limitNote: 'No substrate has a permittivity below that of vacuum (1); microwave laminates and ceramics run from about 2 to 25.', help: 'Dielectric constant of the substrate. Use the manufacturer’s design Dk. Lower εr gives a bigger, more efficient, wider-band patch.' },
      { kind: 'number', key: 'tanD', symbol: 'tan δ', label: 'Loss tangent', min: 0, max: 0.1, limitNote: 'Loss tangents of real laminates are between about 0.0001 (PTFE, ceramics) and 0.03 (cheap FR-4); 0 means lossless.', help: 'Dielectric loss factor. Sets the dielectric part of the efficiency and widens the bandwidth (by wasting power).' },
      { kind: 'number', key: 'h', symbol: 'h', label: 'Substrate thickness', units: withDefault(U_LEN_PCB, 'mm'), unitKey: 'hUnit', min: 1e-5, max: 0.05, help: 'Height of the patch above the ground plane. Bandwidth grows roughly in proportion to h/λ₀.' },
      { kind: 'number', key: 't', symbol: 't', label: 'Copper thickness', units: U_THICK, unitKey: 'tUnit', min: 0, max: 5e-4, help: 'Used only for the feed-line and transformer widths (1 oz = 35 µm). The patch formulas treat the copper as thin.' },
    ],
  },
  {
    kind: 'section',
    title: 'Feed',
    fields: [
      {
        kind: 'select',
        key: 'feed',
        label: 'Feed',
        options: [
          { value: 'inset', label: 'Inset microstrip' },
          { value: 'qw', label: 'Edge + λ/4 transformer' },
          { value: 'probe', label: 'Coaxial probe' },
        ],
      },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Feed-line impedance', unit: 'Ω', min: 10, max: 200, limitNote: 'Microstrip lines are practical from about 10 Ω (very wide) to 200 Ω (very narrow); 50 Ω is the usual choice.', help: 'Impedance of the line or coax that feeds the patch. Also the reference for the SWR.' },
      { kind: 'number', key: 'y0', symbol: 'y₀', label: 'Feed position', units: withDefault(U_LEN_PCB, 'mm'), unitKey: 'y0Unit', visible: hasPos, solvable: true, solvedWhen: (_s, r) => r.feedSolve === 'y0', onSolve: (_s, r) => (r.feedSolve = 'y0'), onUnsolve: (_s, r) => (r.feedSolve = 'rin'), min: 0, max: 1, help: 'Distance of the feed point from the radiating edge: the depth of the inset notch, or the probe position along L. When solved: the position that gives the target input resistance.' },
      { kind: 'number', key: 'rin', symbol: 'R_in', label: 'Input resistance', unit: 'Ω', visible: hasPos, solvable: true, solvedWhen: (_s, r) => r.feedSolve === 'rin', onSolve: (_s, r) => (r.feedSolve = 'rin'), onUnsolve: (_s, r) => (r.feedSolve = 'y0'), min: 0, max: 1e15, help: 'Resonant input resistance at the feed point. Target when the feed position is solved (usually the feed-line impedance); the result when the position is given.' },
      { kind: 'number', key: 'dProbe', symbol: 'd_p', label: 'Probe diameter', units: withDefault(U_LEN_PCB, 'mm'), unitKey: 'dProbeUnit', visible: (_s, r) => r.feed === 'probe', min: 1e-5, max: 0.02, help: 'Diameter of the coax centre pin that runs through the substrate (SMA ≈ 1.27 mm). Sets the probe inductance.' },
    ],
  },
];

const LABEL = { f: 'Frequency', w: 'Width', l: 'Length', er: 'Relative permittivity', tanD: 'Loss tangent', h: 'Substrate thickness', t: 'Copper thickness', y0: 'Feed position', rin: 'Input resistance', z0: 'Feed-line impedance', dProbe: 'Probe diameter' } as const;
const fmtL = (m: number) => si(m, 'm', 4);

/** Width of a microstrip of impedance z on this substrate (H&J, static), or null if out of reach. */
function lineWidth(z: number, h: number, t: number, er: number): number | null {
  const r = invert((w) => microstripStatic(w, h, t, er).z0, z, { lo: h * 1e-3, hi: h * 200, samples: 120, log: true });
  return r.ok ? r.roots[0] : null;
}

export function compute(st: PatchState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 2.45G, 1.6m or 50.`]);
  }
  if (st.solveFor !== 'f' && !(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the free-space wavelength, and the patch is about half a wavelength in the substrate long. At 0 Hz there is no wavelength and nothing resonates.']);
  if (st.solveFor === 'f' && !(st.l > 0)) throw new InputError('Length must be more than 0.', ['The length between the two radiating edges sets the resonant frequency. A patch of zero length has no resonance.']);
  if (st.solveFor !== 'w' && !(st.w > 0)) throw new InputError('Width must be more than 0.', ['The width is the length of the two radiating edges. A patch of zero width radiates nothing.']);
  if (!(st.h > 0)) throw new InputError('Substrate thickness must be more than 0.', ['The patch radiates from the fringing field in the gap between its edges and the ground plane. With no gap there is no field and no antenna.']);
  if (!(st.er >= 1)) throw new InputError('Relative permittivity must be at least 1.', ['No material has a permittivity below that of vacuum. Use 1 for an air-spaced patch.']);

  const s: PatchState = { ...st };
  const warnings: string[] = [];
  const notes: string[] = [];
  const calc = 'antenna/patch-antenna';
  const report: CalcReport = { calc, ok: true, solveFor: s.solveFor, results: [], graphs: [], tables: [], warnings, notes };

  // ── dimensions
  if (s.solveFor === 'w') s.w = widthOpt(s.f, s.er);
  if (s.solveFor === 'w' || s.solveFor === 'l') {
    const L = lengthFor(s.f, s.w, s.h, s.er);
    if (!(L > 1e-5)) {
      const ee = epsEff(s.er, s.h, s.w);
      return failReport(calc, `The substrate (${fmtL(s.h)}) is too thick for ${si(s.f, 'Hz', 4)}: the fringing at the edges alone is longer than the patch can be.`, [
        'A patch resonates when its length plus the fringing field at both radiating edges is half a wavelength in the substrate. The fringing extends each edge by roughly 0.4 to 0.5 substrate thicknesses:',
        { eq: `L = c / (2f√ε_reff) − 2ΔL = ${fmtL(C0 / (2 * s.f * Math.sqrt(ee)))} − ${fmtL(2 * deltaL(s.h, s.w, ee))}` },
        `To fix it, use a thinner substrate (patches use about 0.003 to 0.05 wavelengths, ${fmtL((0.05 * C0) / s.f)} at this frequency) or a lower frequency.`,
      ], { solveFor: s.solveFor });
    }
    s.l = L;
  } else s.f = freqFor(s.l, s.w, s.h, s.er);

  const o = calcPatch({ f: s.f, w: s.w, l: s.l, h: s.h, er: s.er, tanD: s.tanD });
  const hl = s.h / o.lambda0;

  // ── feed
  const wf = lineWidth(s.z0, s.h, s.t, s.er);
  let zt: number | null = null;
  let wt: number | null = null;
  let lt: number | null = null;
  let xProbe: number | null = null;
  // Feed design uses the loss-including cavity edge resistance (Jackson): on lossy laminates the lossless slot
  // value (Balanis) is far too high. Inset feeds follow cos⁴ (Basilio et al. 2001), probes cos² (cavity model).
  const rEdge = o.rEdgeCad;
  const nLaw = s.feed === 'inset' ? 4 : 2;
  const law = nLaw === 4 ? 'cos⁴' : 'cos²';
  if (s.feed !== 'qw') {
    if (s.feedSolve === 'y0') {
      if (s.rin > rEdge)
        return failReport(calc, `The input resistance (${si(s.rin, 'Ω', 3)}) cannot be more than the resistance at the radiating edge (${si(rEdge, 'Ω', 3)}).`, [
          'The resonant input resistance is highest at the radiating edge, where the voltage under the patch is largest, and falls to zero at the centre of the patch:',
          { eq: `R_in(y₀) = R_edge × ${law}(π y₀ / L),  R_edge = ${si(rEdge, 'Ω', 3)}` },
          `Moving the feed point cannot raise it above the edge value. Dielectric and copper loss appear in parallel with the radiation and pull the edge resistance down, so a thin or lossy substrate (${(o.effRad * 100).toFixed(0)} % efficient here) may not reach the target at all.`,
          `To fix it, set the target below ${si(rEdge, 'Ω', 3)}, or use the edge feed with a λ/4 transformer (it matches any edge resistance: here ${si(Math.sqrt(rEdge * s.z0), 'Ω', 3)}), or a thicker, lower-loss substrate.`,
        ], { solveFor: s.solveFor });
      s.y0 = feedPosition(s.rin, rEdge, s.l, nLaw);
    } else {
      if (s.y0 > s.l)
        throw new InputError(`The feed position (${fmtL(s.y0)}) is beyond the far edge of the patch (length ${fmtL(s.l)}).`, [
          'The feed position is measured from the radiating edge along the patch length. The input resistance falls from its edge value to zero at the centre and rises again symmetrically towards the other edge, so the feed point must lie on the patch.',
          `To fix it, enter a position between 0 and ${fmtL(s.l / 2)} (the near half; a point past the centre is the same as its mirror image).`,
        ]);
      if (s.y0 > s.l / 2) notes.push(`The feed point is past the centre of the patch; it behaves like its mirror image ${fmtL(s.l - s.y0)} from the other radiating edge.`);
      s.rin = feedResistance(s.y0, rEdge, s.l, nLaw);
    }
    if (s.feed === 'probe') xProbe = probeReactance(s.f, s.h, s.er, s.dProbe);
  } else {
    zt = Math.sqrt(rEdge * s.z0);
    wt = lineWidth(zt, s.h, s.t, s.er);
    if (wt != null) {
      const st0 = microstripStatic(wt, s.h, s.t, s.er);
      lt = C0 / (4 * s.f * Math.sqrt(epsEffKJ(st0.epsEff, s.er, wt / s.h, s.h, s.f)));
    }
  }
  const rFeed = s.feed === 'qw' ? rEdge : s.rin;
  const xFeed = xProbe ?? 0;
  const zLoad = s.feed === 'qw' ? s.z0 : rFeed; // a λ/4 transformer matches the edge to Z₀ exactly at f
  const gam = Math.hypot(zLoad - s.z0, xFeed) / Math.hypot(zLoad + s.z0, xFeed);
  const swr = gam >= 1 ? Infinity : (1 + gam) / (1 - gam);

  // ── validity
  if (s.w / s.h < 1) warnings.push(`W/h = ${(s.w / s.h).toFixed(2)}: the εreff and fringing formulas assume a patch much wider than the substrate is thick (W/h > 1). Expect the resonant length to be off by several percent; check with a field solver.`);
  if (hl > 0.05) warnings.push(`h = ${(hl * 100).toFixed(1)} % of λ₀: a thick substrate. The transmission-line and CAD formulas are thin-substrate results (h ≲ 0.05 λ₀); surface waves grow and a probe feed becomes strongly inductive. Use a field solver for the final dimensions.`);
  if (hl < 0.003) notes.push(`h = ${(hl * 1000).toFixed(2)} ‰ of λ₀: a very thin substrate, so the bandwidth is narrow and conductor and dielectric loss take a large share of the power (efficiency ${(o.effRad * 100).toFixed(0)} %).`);
  if (s.w >= 2 * s.l) warnings.push(`W ≥ 2L: the mode with two half-waves across the width (≈ c/(W√εreff) = ${si(C0 / (s.w * Math.sqrt(o.ee)), 'Hz', 3)}) is at or below the operating frequency and can be excited by a centred feed. Keep W below 2L.`);
  if (wf != null && wf > s.w) warnings.push(`The ${si(s.z0, 'Ω')} feed line (${fmtL(wf)}) is wider than the patch: use a higher-impedance feed or a thicker substrate.`);
  if (s.feed === 'qw' && wt != null && wt < 0.1e-3) warnings.push(`The λ/4 transformer (${si(zt!, 'Ω', 3)}) is only ${fmtL(wt)} wide, hard to etch reliably. Consider an inset feed instead.`);
  const kaProbe = Math.sqrt(s.er) * ((2 * Math.PI * s.f) / C0) * (s.dProbe / 2);
  if (s.feed === 'probe' && kaProbe > PROBE_KA_MAX)
    warnings.push(`The probe is thick for this frequency and substrate (√εr·k₀a = ${kaProbe.toFixed(2)}, above 1.12): the probe-reactance formula is outside its validity and gives ${si(xProbe!, 'Ω', 3)}. Use a thinner pin or a field solver for the feed.`);
  else if (s.feed === 'probe' && xProbe != null && xProbe > 0.5 * Math.max(rFeed, 1)) warnings.push(`The probe reactance (+j${si(xProbe, 'Ω', 3)}) is large compared with the input resistance; the match shifts up in frequency. Feed slightly below resonance, use a thinner substrate or compensate the probe with a series capacitor.`);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pct = (x: number) => `${(x * 100).toFixed(2)} %`;
  const dbi = (x: number) => `${(10 * Math.log10(x)).toFixed(2)} dBi`;
  const primary: ResultItem[] = [];
  if (s.solveFor === 'w') primary.push(item('w', 'Width', s.w, 'm', fmtL(s.w), { symbol: 'W', solved: true, primary: true, note: 'efficient-radiator width' }));
  if (s.solveFor !== 'f') primary.push(item('l', 'Length', s.l, 'm', fmtL(s.l), { symbol: 'L', solved: true, primary: true, note: `L + 2ΔL = ${fmtL(o.leff)}` }));
  else primary.push(item('f', 'Resonant frequency', s.f, 'Hz', si(s.f, 'Hz', 5), { symbol: 'f_r', solved: true, primary: true, note: `without fringing ${si(C0 / (2 * s.l * Math.sqrt(o.ee)), 'Hz', 4)}` }));
  primary.push(item('rEdge', 'Edge resistance', rEdge, 'Ω', si(rEdge, 'Ω', 4), { symbol: 'R_edge', primary: true, note: `with loss (cavity CAD) · lossless slot model ${si(o.rEdge, 'Ω', 3)}` }));
  if (s.feed !== 'qw') {
    const sol = s.feedSolve;
    if (sol === 'y0') primary.push(item('y0', s.feed === 'probe' ? 'Probe position' : 'Inset depth', s.y0, 'm', fmtL(s.y0), { symbol: 'y₀', solved: true, primary: true, note: `from the radiating edge, for ${si(s.rin, 'Ω', 3)}` }));
    else primary.push(item('rin', 'Input resistance', s.rin, 'Ω', si(s.rin, 'Ω', 4), { symbol: 'R_in', solved: true, primary: true, note: `at y₀ = ${fmtL(s.y0)}` }));
  } else primary.push(item('zt', 'λ/4 transformer', zt, 'Ω', si(zt!, 'Ω', 4), { symbol: 'Z_t', primary: true, note: wt != null && lt != null ? `${fmtL(wt)} wide × ${fmtL(lt)} long` : 'line width out of reach' }));
  primary.push(item('bw', 'Bandwidth (SWR ≤ 2)', o.bw, '', `${(o.bw * 100).toFixed(2)} %`, { symbol: 'BW', primary: true, note: `${si(o.bw * s.f, 'Hz', 3)} · Jackson CAD` }));

  const rest: ResultItem[] = [
    item('ee', 'Effective permittivity', o.ee, '', o.ee.toFixed(4), { symbol: 'ε_reff', group: 'Patch' }),
    item('dL', 'Fringing extension', o.dL, 'm', fmtL(o.dL), { symbol: 'ΔL', group: 'Patch', note: 'each radiating edge' }),
    item('leff', 'Effective length', o.leff, 'm', fmtL(o.leff), { symbol: 'L_eff', group: 'Patch' }),
    item('lambda0', 'Free-space wavelength', o.lambda0, 'm', fmtL(o.lambda0), { symbol: 'λ₀', group: 'Patch' }),
    item('hOverLambda', 'Thickness / λ₀', hl, '', hl.toPrecision(3), { symbol: 'h/λ₀', group: 'Patch' }),
    item('wOverL', 'Aspect ratio', s.w / s.l, '', (s.w / s.l).toFixed(3), { symbol: 'W/L', group: 'Patch' }),
    item('rEdgeSlot', 'Edge resistance, lossless', o.rEdge, 'Ω', si(o.rEdge, 'Ω', 4), { symbol: 'R_edge,0', group: 'Slot model (Balanis)', note: `1/[2(G₁ + G₁₂)]; ${si(o.rEdgeNoMutual, 'Ω', 3)} without G₁₂ · comparison only` }),
    item('g1', 'Slot conductance', o.g1, 'S', si(o.g1, 'S', 4), { symbol: 'G₁', group: 'Slot model (Balanis)' }),
    item('g12', 'Mutual conductance', o.g12, 'S', si(o.g12, 'S', 4), { symbol: 'G₁₂', group: 'Slot model (Balanis)' }),
    item('d0', 'Directivity, one slot', o.d0, '', dbi(o.d0), { symbol: 'D₀', group: 'Slot model (Balanis)' }),
    item('d2', 'Directivity, two slots', o.d2, '', dbi(o.d2), { symbol: 'D₂', group: 'Slot model (Balanis)', note: `${o.d2.toFixed(3)} (linear)` }),
    item('q', 'Quality factor', o.q, '', o.q.toFixed(1), { symbol: 'Q', group: 'Cavity CAD model (Jackson)' }),
    item('effRad', 'Radiation efficiency', o.effRad, '', pct(o.effRad), { symbol: 'e_r', group: 'Cavity CAD model (Jackson)', tone: o.effRad < 0.5 ? 'warn' : '' }),
    item('dCad', 'Directivity', o.dCad, '', dbi(o.dCad), { symbol: 'D', group: 'Cavity CAD model (Jackson)' }),
    item('gain', 'Gain', o.dCad * o.effRad, '', dbi(o.dCad * o.effRad), { symbol: 'G', group: 'Cavity CAD model (Jackson)', note: 'D × e_r' }),
    item('wf', `Feed line width (${si(s.z0, 'Ω')})`, wf, 'm', wf != null ? fmtL(wf) : '—', { symbol: 'W_f', group: 'Feed' }),
  ];
  if (s.feed === 'qw') {
    rest.push(item('wt', 'Transformer width', wt, 'm', wt != null ? fmtL(wt) : '—', { symbol: 'W_t', group: 'Feed' }));
    rest.push(item('lt', 'Transformer length', lt, 'm', lt != null ? fmtL(lt) : '—', { symbol: 'L_t', group: 'Feed', note: 'λg/4 with dispersion (Kirschning–Jansen)' }));
  } else {
    if (s.feedSolve === 'y0') rest.push(item('rinOut', 'Input resistance', s.rin, 'Ω', si(s.rin, 'Ω', 4), { symbol: 'R_in', group: 'Feed', note: 'target' }));
    else rest.push(item('y0Out', 'Feed position', s.y0, 'm', fmtL(s.y0), { symbol: 'y₀', group: 'Feed' }));
    if (xProbe != null) rest.push(item('xProbe', 'Probe reactance', xProbe, 'Ω', `${xProbe >= 0 ? '+' : '−'}j${si(Math.abs(xProbe), 'Ω', 3)}`, { symbol: 'X_p', group: 'Feed', note: `L_p = ${si(xProbe / (2 * Math.PI * s.f), 'H', 3)}` }));
  }
  rest.push(item('swr', `SWR on ${si(s.z0, 'Ω')} at f`, Number.isFinite(swr) ? swr : null, '', Number.isFinite(swr) ? swr.toFixed(3) : '∞', { symbol: 'SWR', group: 'Feed', tone: swr > 2 ? 'warn' : '' }));
  report.results = [...primary, ...rest];
  report.summary = `${fmtL(s.w)} × ${fmtL(s.l)} patch on ${fmtL(s.h)} εr ${s.er} at ${si(s.f, 'Hz', 4)} · R_edge ${si(rEdge, 'Ω', 3)} · BW ${(o.bw * 100).toFixed(1)} %`;
  notes.push(
    'Dimensions, edge resistance and the inset law come from the transmission-line model (Balanis ch. 14): two radiating slots of width W, spaced by the patch length, with the Hammerstad fringing extension.',
    'Bandwidth, efficiency, the cavity edge resistance and the directivity D come from the Jackson–Alexopoulos CAD formulas, which include dielectric, copper (σ = 58 MS/m, smooth) and surface-wave loss; they are most accurate for thin substrates.',
    'The feed is designed with the loss-including cavity edge resistance; the lossless slot-model value is shown for comparison only. Prototype and trim the resonance and the feed position.',
  );
  if (s.feed === 'inset') notes.push('Inset feed: R_in follows cos⁴(πy₀/L) (Basilio et al. 2001), not the cos² of an ideal probe. The notch gap is not modelled; a gap about as wide as the feed line is common.');
  report.details = { ...o, l: s.l, w: s.w, f: s.f, y0: s.y0, rin: s.rin, wf, zt, wt, lt, xProbe, swr };
  report.graphs = graphs(s, rEdge, o.rEdge, nLaw);
  return report;
}

function linspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

function graphs(s: PatchState, rEdge: number, rEdgeSlot: number, n: number): GraphSpec[] {
  const law = n === 4 ? 'cos⁴' : 'cos²';
  const ys = linspace(0, s.l / 2, 121);
  const g1: GraphSpec = {
    id: 'rin-vs-y0',
    title: 'Input resistance vs feed position',
    subtitle: `R_in = R_edge·${law}(πy₀/L) (${s.feed === 'inset' ? 'inset feed' : 'probe'})`,
    x: { label: 'Feed position from radiating edge y₀', unit: 'm' },
    y: [{ id: 'r', label: 'Input resistance', unit: 'Ω', min: 0 }],
    series: [
      { label: 'R_in(y₀), with loss', x: ys, y: ys.map((y) => feedResistance(y, rEdge, s.l, n)), axis: 'r', width: 2.2 },
      { label: 'lossless slot model', x: ys, y: ys.map((y) => feedResistance(y, rEdgeSlot, s.l, n)), axis: 'r', color: '#9a8f7a', width: 1.2, dash: [5, 3] },
    ],
    legend: 'inside',
    hlines: [{ value: s.z0, label: `Z₀ = ${si(s.z0, 'Ω')}`, axis: 'r', color: '#9a8f7a', dash: [4, 3] }],
    vlines: s.feed !== 'qw' ? [{ value: s.y0, label: `y₀ = ${si(s.y0, 'm', 3)}` }] : [],
    markers: s.feed !== 'qw' ? [{ x: s.y0, y: s.rin, axis: 'r', label: si(s.rin, 'Ω', 3) }] : [],
  };
  // Bandwidth and efficiency against substrate thickness, the patch re-resonated at f for each h (W fixed)
  const lam = C0 / s.f;
  const hs = linspace(Math.max(0.001 * lam, 1e-5), Math.max(0.08 * lam, 1.2 * s.h), 160);
  const bw: number[] = [];
  const ef: number[] = [];
  const hx: number[] = [];
  for (const h of hs) {
    const L = lengthFor(s.f, s.w, h, s.er);
    if (!(L > 0)) continue;
    const o = jacksonCad(s.f, s.w, L, h, s.er, s.tanD);
    hx.push(h);
    bw.push(o.bw * 100);
    ef.push(o.effRad * 100);
  }
  const here = jacksonCad(s.f, s.w, s.l, s.h, s.er, s.tanD);
  const g2: GraphSpec = {
    id: 'bw-vs-h',
    title: 'Bandwidth & efficiency vs thickness',
    subtitle: `εr = ${s.er}, tan δ = ${s.tanD}, W = ${si(s.w, 'm', 3)}, L re-sized for ${si(s.f, 'Hz', 4)}`,
    x: { label: 'Substrate thickness h', unit: 'm' },
    y: [
      { id: 'bw', label: 'Bandwidth (SWR ≤ 2)', unit: '%', min: 0 },
      { id: 'e', label: 'Radiation efficiency', unit: '%', side: 'right', min: 0, max: 100 },
    ],
    series: [
      { label: 'Bandwidth', x: hx, y: bw, axis: 'bw', width: 2.2 },
      { label: 'Efficiency', x: hx, y: ef, axis: 'e', color: '#c47b17', width: 1.8 },
    ],
    vlines: [{ value: s.h, label: `h = ${si(s.h, 'm', 3)}` }],
    markers: [{ x: s.h, y: here.bw * 100, axis: 'bw', label: `${(here.bw * 100).toFixed(2)} %` }],
    legend: 'below',
  };
  return [g1, g2];
}

export const def: CalcDef<PatchState> = {
  id: 'antenna/patch-antenna',
  version: '0.1.1',
  method:
    'Rectangular microstrip patch, TM₀₁₀ mode. Width, εreff, Hammerstad fringing ΔL, length, slot conductances G₁/G₁₂, lossless edge resistance 1/[2(G₁+G₁₂)] (comparison) and two-slot directivity from the transmission-line model (Balanis, Antenna Theory, ch. 14); bandwidth, radiation efficiency, cavity edge resistance, directivity and probe reactance from the Jackson–Alexopoulos CAD formulas (IEEE Trans. AP-39, 1991); feed design on the loss-including cavity edge resistance with cos⁴ for inset feeds (Basilio et al., IEEE Trans. AP-49, 2001) and cos² for probes; feed and λ/4 transformer widths from Hammerstad–Jensen microstrip. L and f are exact inverses (closed form).',
  fields,
  defaults,
  // Harness note (§12.3): "solveFor w" round trips from a state whose W is not the efficient-radiator width
  // (e.g. the 31 × 40 mm example) report W, L, y₀ or R_in changing. That is the design rule doing its job: W is
  // then computed from f and εr, not inverted from a target held in the state. Legitimate, not a bug.
  solve: {
    default: 'w',
    analysis: 'f',
    options: [
      { key: 'w', label: 'Design W and L for frequency f' },
      { key: 'l', label: 'Length L for f (W given)' },
      { key: 'f', label: 'Resonant frequency of a W × L patch (analysis)' },
    ],
  },
  compute,
  controls: {
    feedSolve: (raw) => {
      if (raw !== 'y0' && raw !== 'rin') throw new Error('must be "y0" (solve the feed position) or "rin" (solve the input resistance)');
      return raw;
    },
  },
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m != null && (Math.abs(m.er - s.er) > 1e-9 || Math.abs(m.tanD - s.tanD) > 1e-12)) s.material = 'Custom';
  },
  examples: [
    { id: 'wifi-fr4', label: '2.45 GHz on 1.6 mm FR-4, 50 Ω inset', state: defaults() },
    { id: 'balanis-10g', label: 'Balanis example: 10 GHz, εr 2.2, h 1.588 mm', state: { ...defaults(), solveFor: 'w', f: 10e9, material: 'RT/duroid 5880', er: 2.2, tanD: 0.0009, h: 1.588e-3, feed: 'inset', feedSolve: 'y0', rin: 50, z0: 50 } },
    { id: 'gps-ro4003', label: 'GPS L1 on 1.524 mm RO4003C, coax probe', state: { ...defaults(), solveFor: 'w', f: 1575.42e6, fUnit: 'MHz', material: 'RO4003C', er: 3.55, tanD: 0.0027, h: 1.524e-3, feed: 'probe', feedSolve: 'y0', rin: 50, z0: 50, dProbe: 1.27e-3 } },
    { id: 'qw-5g8', label: '5.8 GHz on 0.762 mm RO4350B, λ/4 transformer', state: { ...defaults(), solveFor: 'w', f: 5.8e9, material: 'RO4350B', er: 3.66, tanD: 0.0037, h: 0.762e-3, feed: 'qw', z0: 50 } },
    { id: 'what-freq', label: 'Where does a 31 × 40 mm patch on 1.524 mm RO4350B resonate?', state: { ...defaults(), solveFor: 'f', w: 40e-3, l: 31e-3, material: 'RO4350B', er: 3.66, tanD: 0.0037, h: 1.524e-3, feed: 'inset', feedSolve: 'rin', y0: 7.5e-3 } },
    { id: 'thin-fr4', label: 'Edge case: 0.2 mm FR-4 (loss-dominated, edge only 22 Ω: λ/4 feed)', state: { ...defaults(), solveFor: 'w', h: 0.2e-3, feed: 'qw' } },
  ],
};
