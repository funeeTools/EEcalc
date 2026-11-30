/** Yagi–Uda antenna after NBS TN 688 — calculator definition (inputs, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { feedImpedance } from '@/calculators/dipole-antenna/model';
import {
  C0,
  CURVES,
  DESIGNS,
  DESIGN_KEYS,
  DIPOLE_DBI,
  REFLECTOR_SPACING,
  TABLE_DL,
  U0,
  DU,
  boomCorrection,
  curveL,
  curveRange,
  designForGain,
  maxElementDl,
  transpose,
  type CurveId,
  type DesignKey,
} from './model';

export const ID = 'antenna/yagi-antenna';

export interface YagiState {
  design: 'auto' | DesignKey;
  /** target gain over a dipole, dBd (design = auto) */
  gainTarget: number;
  f: number;
  fUnit: string;
  d: number;
  dUnit: string;
  boomType: 'metal' | 'insulated';
  bd: number;
  bdUnit: string;
}

export const defaults = (): YagiState => ({
  design: '0.8',
  gainTarget: 10,
  f: 144.3e6,
  fUnit: 'MHz',
  d: 6e-3,
  dUnit: 'mm',
  boomType: 'metal',
  bd: 20e-3,
  bdUnit: 'mm',
});

const U_DIM = withDefault(U_LEN, 'mm');
const fmtLen = (m: number) => si(m, 'm', 4);
const elemCount = (k: DesignKey) => DESIGNS[k].directors.length + 2;

/** Round down to 3 significant figures (a value written into an input must stay inside the limit). */
const floor3 = (x: number) => {
  const p = 10 ** (Math.floor(Math.log10(x)) - 2);
  return Math.floor(x / p) * p;
};

/** Design used for a target gain: the shortest that reaches it and accepts this element diameter (else the shortest that reaches it). */
function pickDesign(target: number, dl: number): DesignKey | null {
  const first = designForGain(target);
  if (!first) return null;
  const ok = DESIGN_KEYS.filter((k) => DESIGNS[k].gainDbd >= DESIGNS[first].gainDbd && dl <= maxElementDl(k));
  return ok[0] ?? first;
}

/**
 * A design or boom switch must not turn a working page into an error (style guide §5a): elements too thick for
 * the newly chosen design are thinned to the largest diameter its design curve accepts, and a metal boom too
 * thick for the Fig. 10 correction is thinned to D/λ = 0.04. Typed values still report their own errors.
 */
function fitDesign(st: YagiState): void {
  if (!(st.f > 0) || !(st.d > 0)) return;
  const lam = C0 / st.f;
  const key = st.design === 'auto' ? pickDesign(st.gainTarget, st.d / lam) : st.design;
  if (key) {
    const dMax = maxElementDl(key) * lam;
    if (st.d > dMax) st.d = floor3(dMax * 0.99);
  }
  if (st.boomType === 'metal' && st.bd > 0.04 * lam) st.bd = floor3(0.04 * lam * 0.99);
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Design',
    fields: [
      {
        kind: 'select',
        key: 'design',
        label: 'TN 688 design',
        options: [
          { value: 'auto', label: 'Shortest one for a target gain' },
          ...DESIGN_KEYS.map((k) => ({ value: k, label: `${k}λ boom · ${elemCount(k)} elements · ${DESIGNS[k].gainDbd} dBd` })),
        ],
        apply: (v, s) => {
          const t = { ...(s as unknown as YagiState), design: v as YagiState['design'] };
          fitDesign(t);
          Object.assign(s, { d: t.d, bd: t.bd });
        },
      },
      { kind: 'number', key: 'gainTarget', symbol: 'G_t', label: 'Target gain', suffix: 'dBd', min: -10, max: 30, visible: (s) => s.design === 'auto', help: 'Gain over a half-wave dipole you need. The page picks the shortest of the six measured TN 688 designs that reaches it (7.1 to 14.2 dBd).' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e5, max: 1e11, help: 'Design frequency. TN 688 measured its designs at 400 MHz; everything scales with the wavelength.' },
    ],
  },
  {
    kind: 'section',
    title: 'Construction',
    fields: [
      { kind: 'number', key: 'd', symbol: 'd', label: 'Element diameter', units: U_DIM, unitKey: 'dUnit', min: 1e-5, max: 1, limitNote: 'Yagi elements are wires, rods or tubes from about 0.01 mm (microwave models) to a metre (large HF arrays); thicker parts are not elements.', help: 'Diameter of the reflector and director rods or tubes. Thicker elements must be shorter; the TN 688 curves cover d/λ = 0.001 to about 0.04.' },
      {
        kind: 'select',
        key: 'boomType',
        label: 'Boom',
        options: [
          { value: 'metal', label: 'Metal, elements through or on it' },
          { value: 'insulated', label: 'Non-conducting, or elements insulated' },
        ],
        apply: (v, s) => {
          const t = { ...(s as unknown as YagiState), boomType: v as YagiState['boomType'] };
          fitDesign(t);
          Object.assign(s, { d: t.d, bd: t.bd });
        },
      },
      { kind: 'number', key: 'bd', symbol: 'D', label: 'Boom diameter', units: U_DIM, unitKey: 'bdUnit', min: 0, max: 10, visible: (s) => s.boomType === 'metal', limitNote: 'The boom diameter cannot be negative; 0 means no boom correction.', help: 'Outside diameter of a round metal boom (TN 688 found square booms behave alike). Every parasitic element is lengthened by the Fig. 10 correction, up to D/λ = 0.04.' },
    ],
  },
];

/** How to fix elements too thick for a design: only name another design if its curve really accepts them. */
function fixThick(key: DesignKey, dl: number, dMax: number, lam: number): string {
  const g = DESIGNS[key].gainDbd;
  const cands = DESIGN_KEYS.filter((k) => k !== key && DESIGNS[k].gainDbd >= g);
  const alt = cands.find((k) => dl <= maxElementDl(k));
  const here = `To fix it, use elements of at most ${si(dMax * lam, 'm', 3)} diameter`;
  if (alt) return `${here}, or choose the ${alt}λ design (${DESIGNS[alt].gainDbd} dBd), whose curve accepts them.`;
  const best = cands.reduce<DesignKey | null>((b, k) => (maxElementDl(k) > (b ? maxElementDl(b) : dMax) ? k : b), null);
  return best
    ? `${here}. No TN 688 design with ${g} dBd or more takes elements this thick; the most tolerant, the ${best}λ design, takes up to ${si(maxElementDl(best) * lam, 'm', 3)}.`
    : `${here}. No TN 688 design with ${g} dBd or more takes thicker elements.`;
}

const LABEL = { gainTarget: 'Target gain', f: 'Frequency', d: 'Element diameter', bd: 'Boom diameter' } as const;
const TN = 'NBS Technical Note 688 gives element lengths from design curves measured for element diameters of 0.001 to about 0.04 wavelengths. Outside them there is no data to design from.';

/** Free-space resonant length of a straight dipole of diameter d (dipole page's induced-EMF model), or null. */
function resonantDipole(f: number, d: number): number | null {
  const lam = C0 / f;
  const r = invert((len) => feedImpedance(len, f, d).xin, 0, { lo: 0.38 * lam, hi: 0.52 * lam, samples: 60, log: false });
  if (!r.ok) return null;
  return r.roots.reduce((a, b) => (Math.abs(b - lam / 2) < Math.abs(a - lam / 2) ? b : a));
}

export function compute(st: YagiState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 144M, 6m or 20m.`]);
  }
  if (!(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the wavelength, and every Yagi dimension is a fraction of the wavelength.']);
  if (!(st.d > 0)) throw new InputError('Element diameter must be more than 0.', ['The element diameter sets how much the parasitic elements must be shortened; it is read off the TN 688 design curves as d/λ.']);
  const metal = st.boomType === 'metal';
  if (metal && !(st.bd >= 0)) throw new InputError('Boom diameter cannot be negative.', ['0 means no boom correction; a real boom has a positive diameter.']);

  const s = { ...st };
  const warnings: string[] = [];
  const notes: string[] = [];
  const lam = C0 / s.f;
  const dl = s.d / lam;
  const Dl = metal ? s.bd / lam : 0;

  let key: DesignKey;
  if (s.design === 'auto') {
    const k = pickDesign(s.gainTarget, dl);
    if (!k)
      return failReport(ID, `No TN 688 design reaches a gain of ${s.gainTarget} dBd: the longest gives 14.2 dBd.`, [
        'NBS Technical Note 688 measured six optimised Yagis, from a 0.4λ boom (3 elements, 7.1 dBd) to a 4.2λ boom (15 elements, 14.2 dBd). A longer Yagi gains only slowly, about 1 dB for each further wavelength of boom, and TN 688 has no data for one.',
        'To fix it, lower the target gain to 14.2 dBd or less, or stack two or four Yagis: TN 688 measured up to 2.5 dB more for a stacked pair and up to 5.2 dB more for four.',
      ]);
    key = k;
  } else key = s.design;
  const des = DESIGNS[key];

  // ── d/λ and D/λ against the extent of the TN 688 curves
  const dlEq: ErrorDetailItem = { eq: `d/λ = ${si(s.d, 'm', 3)} / ${fmtLen(lam)} = ${dl.toPrecision(3)}` };
  const [dMin] = curveRange(des.curve);
  if (dl < dMin * (1 - 1e-9))
    throw new InputError(`The element diameter (${si(s.d, 'm', 3)}) is too thin for the frequency: ${dl.toPrecision(2)} wavelengths, below the 0.001 the design curves start at.`, [
      TN,
      dlEq,
      `To fix it, use elements of at least ${si(0.001 * lam, 'm', 3)} diameter at this frequency, or check the units of the diameter.`,
    ]);
  const dMax = maxElementDl(key);
  const tr = transpose(key, dl);
  if (!tr) {
    const reflEnd = curveRange(key === '4.2' ? 'R_D' : 'R_ABCE')[1];
    const why =
      dMax >= reflEnd * (1 - 1e-6)
        ? `The reflector curve of TN 688 Fig. 9 ends at d/λ = ${reflEnd.toFixed(3)}.`
        : `In the TN 688 procedure each director is found by moving down the design curve from the point for your diameter by the same distance as in the measured design. For the ${key}λ design the shortest directors then run off the end of curve ${des.curve} for elements thicker than d/λ = ${dMax.toFixed(4)}.`;
    return failReport(ID, `The element diameter (${si(s.d, 'm', 3)}) is too thick for the ${key}λ design at this frequency: at most ${si(dMax * lam, 'm', 3)}.`, [
      TN,
      dlEq,
      why,
      fixThick(key, dl, dMax, lam),
    ]);
  }
  const corr = metal ? boomCorrection(Dl) : 0;
  if (corr == null)
    throw new InputError(`The boom diameter (${si(s.bd, 'm', 3)}) is too thick for the frequency: ${Dl.toPrecision(2)} wavelengths, beyond the 0.04 the boom correction covers.`, [
      'A metal boom shortens the electrical length of every element that passes through it, so TN 688 lengthens the elements by an amount it measured for boom diameters up to 0.04 wavelengths (its Fig. 10).',
      { eq: `D/λ = ${si(s.bd, 'm', 3)} / ${fmtLen(lam)} = ${Dl.toPrecision(3)}` },
      `To fix it, use a boom of at most ${si(0.04 * lam, 'm', 3)} diameter, mount the elements insulated from the boom, or use a non-conducting boom.`,
    ]);

  // ── element list: reflector, driven element, directors (positions from the reflector)
  const L = (x: number) => x * lam;
  const dirs = tr.directors.map((u) => u + corr);
  const refl = tr.reflector + corr;
  const de = resonantDipole(s.f, s.d);
  const pos: number[] = [0, REFLECTOR_SPACING];
  for (let i = 0; i < dirs.length; i++) pos.push(REFLECTOR_SPACING + des.spacing * (i + 1));
  const boomLen = pos[pos.length - 1];

  // ── validity
  if (tr.overrun > 0) warnings.push(`The shortest directors fall ${(tr.overrun * 1000).toFixed(1)} mλ past the drawn end of curve ${des.curve}; the page continues the curve in a straight line there. Prefer thinner elements (below ${si(dMax * lam * 0.97, 'm', 3)}) or trim those directors by test.`);
  if (key === '0.4') warnings.push(`TN 688 disagrees with itself for the 0.4λ design: Table 1 lists a ${DESIGNS['0.4'].directors[0]}λ director for d/λ = ${TABLE_DL}, but design curve A (and the measured point on it) gives ${curveL('A', TABLE_DL)!.toFixed(3)}λ. The page follows the curve, as the TN's procedure does; trim the director for the best front-to-back ratio.`);
  if (metal && s.bd > 0 && s.bd < s.d) warnings.push(`The boom (${si(s.bd, 'm', 3)}) is thinner than the elements (${si(s.d, 'm', 3)}). TN 688 measured booms that the elements pass through; check the mounting.`);
  if (!metal) notes.push('No boom correction: the TN 688 lengths were measured on a non-conducting (plexiglass) boom, so they apply directly to a non-conducting boom. Elements insulated from a metal boom are also often built uncorrected, but TN 688 did not measure that case.');
  notes.push(
    `Gains were measured by TN 688 at 400 MHz, 3λ above ground, against a half-wave dipole at the same height; ${des.gainDbd} dBd ≈ ${(des.gainDbd + DIPOLE_DBI).toFixed(2)} dBi in free space.`,
    `The driven element is a λ/2 folded dipole in TN 688, matched to the line (double-stub tuner, balun, gamma or T match); its length is not part of the design. The length shown is the free-space resonance of a straight dipole of the same diameter (dipole page model), a starting point to trim.`,
    'Feed impedance and the full radiation pattern are not computed: with this many coupled elements they need a moment-method solver (NEC), not a closed-form formula.',
    `Cut the parasitic elements to within 0.003λ (${si(0.003 * lam, 'm', 2)}) of these lengths, as TN 688 asks.`,
  );

  const item = (k: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key: k, label, value, unit, display, ...extra });
  const nD = dirs.length;
  const results: ResultItem[] = [
    item('gainDbd', 'Gain over a dipole', des.gainDbd, 'dB', `${des.gainDbd} dBd`, { symbol: 'G', primary: true, note: `${(des.gainDbd + DIPOLE_DBI).toFixed(2)} dBi · measured (TN 688)` }),
    item('boomLength', 'Boom length', L(boomLen), 'm', fmtLen(L(boomLen)), { symbol: 'L_boom', primary: true, note: `${key}λ · ${nD + 2} elements` }),
    item('reflector', 'Reflector', L(refl), 'm', fmtLen(L(refl)), { symbol: 'L_R', primary: true, note: `${refl.toFixed(4)} λ` }),
    item('d1', 'First director', L(dirs[0]), 'm', fmtLen(L(dirs[0])), { symbol: 'L_D1', primary: true, note: `${dirs[0].toFixed(4)} λ${nD > 1 ? ` · last ${fmtLen(L(dirs[nD - 1]))}` : ''}` }),
    item('elements', 'Elements', nD + 2, '', `${nD + 2} (1 reflector, driven, ${nD} director${nD > 1 ? 's' : ''})`, { group: 'Layout' }),
    item('spacing', 'Director spacing', L(des.spacing), 'm', `${fmtLen(L(des.spacing))} (${des.spacing}λ)`, { symbol: 'S', group: 'Layout' }),
    item('reflSpacing', 'Reflector to driven element', L(REFLECTOR_SPACING), 'm', `${fmtLen(L(REFLECTOR_SPACING))} (0.2λ)`, { symbol: 'S_R', group: 'Layout' }),
    item('lastDirector', 'Last director', L(dirs[nD - 1]), 'm', fmtLen(L(dirs[nD - 1])), { symbol: `L_D${nD}`, group: 'Layout' }),
    item('driven', 'Driven element (start length)', de, 'm', de == null ? '—' : `${fmtLen(de)} (${(de / lam).toFixed(4)} λ)`, { symbol: 'L_DE', group: 'Layout', note: 'straight-dipole resonance; trim for match' }),
    item('lambda', 'Wavelength', lam, 'm', fmtLen(lam), { symbol: 'λ', group: 'Design data' }),
    item('dl', 'Element diameter / λ', dl, '', dl.toPrecision(3), { symbol: 'd/λ', group: 'Design data', note: `this design accepts up to ${dMax.toFixed(4)} (${si(dMax * lam, 'm', 3)})` }),
    item('Dl', 'Boom diameter / λ', Dl, '', metal ? Dl.toPrecision(3) : '— (no correction)', { symbol: 'D/λ', group: 'Design data' }),
    item('boomCorr', 'Boom correction', L(corr), 'm', `+${fmtLen(L(corr))} (${corr.toFixed(4)} λ)`, { symbol: 'ΔL', group: 'Design data', note: 'added to every parasitic element (Fig. 10)' }),
    item('curve', 'Design curve', des.curve, '', `${des.curve} (Fig. 9)`, { group: 'Design data', note: des.tableCurve !== des.curve ? `Table 1 says ${des.tableCurve}; the figure legend and example 1 say ${des.curve}` : undefined }),
  ];
  if (des.measured)
    results.push(
      item('hpbwE', 'Beamwidth, E-plane', des.measured.e, '°', `${des.measured.e}°`, { symbol: 'θ_E', group: 'Measured pattern (TN 688)' }),
      item('hpbwH', 'Beamwidth, H-plane', des.measured.h, '°', `${des.measured.h}°`, { symbol: 'θ_H', group: 'Measured pattern (TN 688)' }),
      item('fb', 'Front-to-back ratio', des.measured.fb, 'dB', `${des.measured.fb} dB`, { symbol: 'F/B', group: 'Measured pattern (TN 688)' }),
    );

  const names = ['Reflector', 'Driven element', ...dirs.map((_, i) => `Director ${i + 1}`)];
  const lens: (number | null)[] = [refl, de == null ? null : de / lam, ...dirs];
  const unc: (number | null)[] = [tr.reflector, null, ...tr.directors];
  const tab: (number | null)[] = [des.reflector, null, ...des.directors];
  const table: TableSpec = {
    id: 'elements',
    title: `Elements of the ${key}λ Yagi at ${si(s.f, 'Hz', 4)}`,
    columns: [
      { key: 'name', label: 'Element', align: 'left' },
      { key: 'pos', label: 'Position', unit: 'm' },
      { key: 'len', label: 'Length', unit: 'm' },
      { key: 'lenL', label: 'Length (λ)' },
      { key: 'unc', label: 'Before boom corr. (λ)' },
      { key: 'tab', label: `Table 1, d/λ = ${TABLE_DL} (λ)` },
    ],
    rows: names.map((n, i) => ({ name: n, pos: L(pos[i]), len: lens[i] == null ? null : L(lens[i]!), lenL: lens[i], unc: unc[i], tab: tab[i] })),
    display: names.map((n, i) => ({
      name: n,
      pos: fmtLen(L(pos[i])),
      len: lens[i] == null ? '—' : fmtLen(L(lens[i]!)),
      lenL: lens[i] == null ? '—' : lens[i]!.toFixed(4),
      unc: unc[i] == null ? '—' : unc[i]!.toFixed(4),
      tab: tab[i] == null ? '—' : tab[i]!.toFixed(3),
    })),
    note: 'Positions are measured from the reflector along the boom. The driven element is not part of the TN 688 design: its length is a starting point to trim for match.',
  };

  const report: CalcReport = {
    calc: ID,
    ok: true,
    results,
    graphs: graphs(key, dl, tr, dirs, refl, corr, pos),
    tables: [table],
    warnings,
    notes,
    summary: `${key}λ Yagi, ${nD + 2} elements at ${si(s.f, 'Hz', 4)} · ${des.gainDbd} dBd · boom ${fmtLen(L(boomLen))}`,
    details: { key, lam, dl, Dl, corr, refl, dirs, uncDirs: tr.directors, uncRefl: tr.reflector, dlAt: tr.dlAt, pos, de, overrun: tr.overrun, dMax },
  };
  return report;
}

const CURVE_NAME: Record<CurveId, string> = { A: 'A (0.4λ)', B: 'B (2.2λ)', C: 'C (0.8, 1.2, 3.2λ)', D: 'D (4.2λ)', R_ABCE: 'Reflector', R_D: 'Reflector (4.2λ)' };

function graphs(key: DesignKey, dl: number, tr: { dlAt: number[]; directors: number[]; reflector: number }, dirs: number[], refl: number, corr: number, pos: number[]): GraphSpec[] {
  const des = DESIGNS[key];
  const rCurve: CurveId = key === '4.2' ? 'R_D' : 'R_ABCE';
  const ser = (id: CurveId) => {
    const c = CURVES[id];
    const x = c.L.map((_, i) => 1000 * 10 ** (U0 + DU * i));
    const y = [...c.L];
    if (c.end) {
      x.push(1000 * 10 ** c.end[0]);
      y.push(c.end[1]);
    }
    const used = id === des.curve || id === rCurve;
    return { label: CURVE_NAME[id], x, y, axis: 'l', width: used ? 2.4 : 1, color: used ? undefined : '#9a8f7a', dash: used ? undefined : [4, 3] };
  };
  const order: CurveId[] = [des.curve, rCurve, ...(['A', 'B', 'C', 'D', 'R_ABCE', 'R_D'] as CurveId[]).filter((c) => c !== des.curve && c !== rCurve)];
  const n = tr.directors.length;
  const g1: GraphSpec = {
    id: 'design-curves',
    title: 'TN 688 design curves (Fig. 9)',
    subtitle: `uncompensated lengths · directors transposed down curve ${des.curve}`,
    x: { label: 'Element diameter d/λ', unit: '×10⁻³', log: true },
    y: [{ id: 'l', label: 'Element length', unit: 'λ', min: 0.37, max: 0.5 }],
    series: order.map(ser),
    vlines: [{ value: 1000 * dl, label: `d/λ = ${dl.toPrecision(3)}` }],
    markers: [
      { x: 1000 * dl, y: tr.reflector, axis: 'l', label: 'R' },
      { x: 1000 * tr.dlAt[0], y: tr.directors[0], axis: 'l', label: 'D1' },
      ...(n > 1 && tr.dlAt[n - 1] > tr.dlAt[0] * 1.01 ? [{ x: 1000 * tr.dlAt[n - 1], y: tr.directors[n - 1], axis: 'l', label: `D${n}` }] : []),
    ],
    legend: 'below',
  };
  const parasitic = [0, ...dirs.map((_, i) => i + 2)];
  const xs = parasitic.map((i) => pos[i]);
  const g2: GraphSpec = {
    id: 'lengths',
    title: 'Parasitic element lengths along the boom',
    subtitle: `boom correction +${corr.toFixed(4)} λ`,
    x: { label: 'Position from the reflector', unit: 'λ' },
    y: [{ id: 'l', label: 'Length', unit: 'λ' }],
    series: [
      { label: 'Cut length', x: xs, y: [refl, ...dirs], axis: 'l', width: 2.4 },
      { label: 'Before boom correction', x: xs, y: [tr.reflector, ...tr.directors], axis: 'l', color: '#c47b17', width: 1.6, dash: [5, 3] },
      { label: `Table 1 (d/λ = ${TABLE_DL})`, x: xs, y: [des.reflector, ...des.directors], axis: 'l', color: '#9a8f7a', width: 1.2, dash: [2, 3] },
    ],
    legend: 'below',
  };
  const g3: GraphSpec = {
    id: 'gain',
    title: 'Measured gain of the six TN 688 designs',
    x: { label: 'Boom length', unit: 'λ' },
    y: [{ id: 'g', label: 'Gain over a dipole', unit: 'dBd', min: 6, max: 15 }],
    series: [{ label: 'TN 688 Table 1', x: DESIGN_KEYS.map((k) => DESIGNS[k].boom), y: DESIGN_KEYS.map((k) => DESIGNS[k].gainDbd), axis: 'g', width: 2.2 }],
    markers: [{ x: des.boom, y: des.gainDbd, axis: 'g', label: `${des.gainDbd} dBd` }],
  };
  return [g1, g2, g3];
}

export const def: CalcDef<YagiState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Viezbicke, NBS Technical Note 688 (1976): the six measured gain-optimised designs of Table 1 (0.4–4.2λ booms, 7.1–14.2 dBd), scaled to the element diameter by the Sec. 4 procedure on the Fig. 9 design curves (directors transposed along the curve by the measured spacing between Table 1 points) and lengthened by the Fig. 10 boom correction. Curves digitised by the builder from NIST’s scan (±0.0005λ); both TN worked examples reproduced within 0.0015λ. Driven-element start length: straight-dipole resonance (induced-EMF model, Balanis §8.5). No impedance or pattern (needs a moment-method solver).',
  fields,
  defaults,
  compute,
  examples: [
    { id: '2m-5el', label: '2 m band, 5 elements (0.8λ), 6 mm rods, 20 mm metal boom', state: defaults() },
    { id: 'tn688-ex1', label: 'TN 688 example 1: 50.1 MHz, 0.8λ, 1″ elements, 2″ boom', state: { ...defaults(), design: '0.8', f: 50.1e6, d: 0.0254, dUnit: 'mm', boomType: 'metal', bd: 0.0508, bdUnit: 'mm' } },
    { id: 'tn688-ex2', label: 'TN 688 example 2: 827 MHz, 4.2λ, 3/16″ elements, ½″ boom', state: { ...defaults(), design: '4.2', f: 827e6, d: 0.0048, dUnit: 'mm', boomType: 'metal', bd: 0.0127, bdUnit: 'mm' } },
    { id: '70cm-gain', label: '70 cm (432 MHz): shortest design for 12 dBd, insulated elements', state: { ...defaults(), design: 'auto', gainTarget: 12, f: 432e6, d: 4e-3, dUnit: 'mm', boomType: 'insulated', bd: 20e-3, bdUnit: 'mm' } },
    { id: '6m-3el', label: '6 m (50.1 MHz) 3-element 0.4λ, 12 mm tube (TN data conflict shown)', state: { ...defaults(), design: '0.4', f: 50.1e6, d: 12e-3, dUnit: 'mm', boomType: 'metal', bd: 40e-3, bdUnit: 'mm' } },
    { id: '23cm-long', label: '23 cm (1296 MHz) 4.2λ long Yagi, 3 mm rods, insulated', state: { ...defaults(), design: '4.2', f: 1296e6, d: 3e-3, dUnit: 'mm', boomType: 'insulated', bd: 20e-3, bdUnit: 'mm' } },
  ],
};
