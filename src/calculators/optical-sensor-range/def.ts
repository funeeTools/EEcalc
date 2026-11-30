/** Optical (reflective) sensor range — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { type Link, alphaOf, ambient, beamOrder, currentForSnr, noiseCurrent, received, totalPower } from './model';

export const ID = 'sensor/optical-sensor-range';

export interface OsrState {
  /** signal: link budget at distance d (analysis) · range: largest distance that meets the criterion · ie: emitter intensity for distance d */
  solveFor: 'signal' | 'range' | 'ie';
  emitter: string;
  /** on-axis radiant intensity, W/sr */
  ie: number;
  ieUnit: string;
  /** angle of half intensity, ° */
  half: number;
  target: string;
  /** reflectance, % */
  rho: number;
  /** target diameter (m), null = larger than the beam and the field of view */
  diam: number | null;
  diamUnit: string;
  d: number;
  dUnit: string;
  pd: string;
  /** receiver aperture area, m² */
  ar: number;
  arUnit: string;
  /** A/W */
  resp: number;
  /** optics transmission, % */
  tau: number;
  /** receiver half field of view, °; null = hemisphere */
  fov: number | null;
  idark: number;
  idarkUnit: string;
  /** in-band ambient irradiance on the scene, W/m² */
  eamb: number;
  bw: number;
  bwUnit: string;
  /** amplifier input noise current density, A/√Hz */
  iamp: number;
  iampUnit: string;
  crit: 'snr' | 'current';
  /** amplitude SNR, dB */
  snrMin: number;
  imin: number;
  iminUnit: string;
  /** safety factor on the signal (excess gain) */
  sf: number;
  /** I_s / (SF·I_req): an answer in the analysis, the target of the range and intensity solves (1 = just detected) */
  margin: number;
}

/** Vishay data sheets: TSAL6200 (doc. 81010 rev. 2.4) and VSLY5850 (doc. 83160 rev. 1.2), typical I_e. */
export const EMITTERS: Record<string, { ie: number; half: number } | null> = {
  Custom: null,
  'TSAL6200, 100 mA': { ie: 72e-3, half: 17 },
  'TSAL6200, 1 A pulse': { ie: 600e-3, half: 17 },
  'VSLY5850, 100 mA': { ie: 600e-3, half: 3 },
  'VSLY5850, 1 A pulse': { ie: 5.1, half: 3 },
};
/** The two sides of the standard photographic grey card, the usual test targets in sensor data sheets. */
export const TARGETS: Record<string, number | null> = { Custom: null, 'White card (90 %)': 90, 'Grey card (18 %)': 18 };
/** BPW34: Vishay 81521 (7.5 mm², 50 µA at 1 mW/cm², 950 nm → 0.67 A/W); S5971: Hamamatsu KPIN1025E (1.1 mm², 0.64 A/W at 920 nm). */
export const PDS: Record<string, { ar: number; resp: number; idark: number } | null> = {
  Custom: null,
  'BPW34 (950 nm)': { ar: 7.5e-6, resp: 0.67, idark: 2e-9 },
  'S5971 (920 nm)': { ar: 1.1e-6, resp: 0.64, idark: 0.07e-9 },
};

export const defaults = (): OsrState => ({
  solveFor: 'signal',
  emitter: 'TSAL6200, 100 mA',
  ie: 72e-3,
  ieUnit: 'mW/sr',
  half: 17,
  target: 'White card (90 %)',
  rho: 90,
  diam: null,
  diamUnit: 'cm',
  d: 0.5,
  dUnit: 'm',
  pd: 'BPW34 (950 nm)',
  ar: 7.5e-6,
  arUnit: 'mm²',
  resp: 0.67,
  tau: 80,
  fov: null,
  idark: 2e-9,
  idarkUnit: 'nA',
  eamb: 0.1,
  bw: 10e3,
  bwUnit: 'kHz',
  iamp: 1e-12,
  iampUnit: 'pA/√Hz',
  crit: 'snr',
  snrMin: 20,
  imin: 10e-9,
  iminUnit: 'nA',
  sf: 1.5,
  margin: 1,
});

const U_IE: Record<string, number> = { 'mW/sr': 1e-3, 'W/sr': 1, 'µW/sr': 1e-6 };
const U_AREA: Record<string, number> = { 'mm²': 1e-6, 'cm²': 1e-4, 'm²': 1 };
// no mil: a solved range in mils is unreadable (the core can only rescale SI prefixes)
const U_DIST: Record<string, number> = { m: 1, mm: 1e-3, cm: 1e-2, km: 1e3, in: 0.0254, ft: 0.3048 };
const U_I: Record<string, number> = { nA: 1e-9, pA: 1e-12, 'µA': 1e-6, mA: 1e-3 };
const U_IN: Record<string, number> = { 'pA/√Hz': 1e-12, 'fA/√Hz': 1e-15, 'nA/√Hz': 1e-9 };
const D_MIN = 1e-4;
const D_MAX = 1e4;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Emitter',
    fields: [
      {
        kind: 'select', key: 'emitter', label: 'Emitter preset', options: Object.keys(EMITTERS),
        apply: (v, s) => {
          const p = EMITTERS[v as string];
          if (!p) return;
          s.ie = p.ie;
          s.half = p.half;
          if (s.solveFor === 'ie') s.solveFor = 'signal'; // a part swap is a new analysis, not an intensity target
        },
        help: 'Typical radiant intensity from the Vishay data sheets: TSAL6200 (940 nm, ±17°) and VSLY5850 (850 nm, ±3°), at 100 mA DC or 1 A in 100 µs pulses.',
      },
      { kind: 'number', key: 'ie', symbol: 'I_e', label: 'Radiant intensity', units: U_IE, unitKey: 'ieUnit', solvable: true, min: 1e-9, max: 1e4, limitNote: 'The radiant intensity must be more than 0; above 10 kW/sr it is not an LED or a laser diode.', onUnsolve: (_s, r) => (r.solveFor = 'signal'), help: 'On-axis radiant intensity from the data sheet (at your drive current; pulses give more).' },
      { kind: 'number', key: 'half', symbol: 'φ_½', label: 'Half-intensity angle', suffix: '°', min: 0.1, max: 85, limitNote: 'The angle of half intensity lies between 0° (a perfect beam) and 90° (a flat emitter); 60° is a Lambertian LED.', help: 'Angle off axis where the intensity is half the on-axis value (the data sheet’s ±φ).' },
    ],
  },
  {
    kind: 'section',
    title: 'Target',
    fields: [
      {
        kind: 'select', key: 'target', label: 'Target', options: Object.keys(TARGETS),
        apply: (v, s) => {
          const p = TARGETS[v as string];
          if (p != null) s.rho = p;
        },
        help: 'Data sheets quote range on the white (90 %) and grey (18 %) sides of the photographic test card.',
      },
      { kind: 'number', key: 'rho', symbol: 'ρ', label: 'Reflectance', suffix: '%', min: 0.01, max: 100, limitNote: 'A diffuse reflectance lies between 0 % and 100 %.', help: 'Diffuse (Lambertian) reflectance at the emitter wavelength.' },
      { kind: 'number', key: 'diam', symbol: 'D_t', label: 'Target diameter', units: U_LEN, unitKey: 'diamUnit', optional: true, zeroHint: 'large', min: 1e-5, max: 1e4, limitNote: 'A target diameter must be more than 0.', help: 'Optional. Blank: the target is larger than the beam and the receiver’s view (a wall). A small target falls off as 1/d⁴ instead of 1/d².' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Distance', units: U_DIST, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: D_MIN, max: D_MAX, limitNote: 'The distance must be more than 0.1 mm; beyond 10 km the atmosphere, not the geometry, sets the range.', solvedWhen: (_s, r) => r.solveFor === 'range', onSolve: (_s, r) => (r.solveFor = 'range'), onUnsolve: (_s, r) => (r.solveFor = 'signal'), help: 'Sensor-to-target distance. Solved: the largest distance that still meets the detection criterion.' },
    ],
  },
  {
    kind: 'section',
    title: 'Receiver',
    fields: [
      {
        kind: 'select', key: 'pd', label: 'Photodiode preset', options: Object.keys(PDS),
        apply: (v, s) => {
          const p = PDS[v as string];
          if (!p) return;
          Object.assign(s, p);
        },
        help: 'BPW34 (Vishay 81521: 7.5 mm², 0.67 A/W at 950 nm from its 50 µA at 1 mW/cm², 2 nA dark at 10 V); S5971 (Hamamatsu: 1.1 mm², 0.64 A/W at 920 nm, 0.07 nA).',
      },
      { kind: 'number', key: 'ar', symbol: 'A_r', label: 'Collecting area', units: U_AREA, unitKey: 'arUnit', min: 1e-10, max: 1, limitNote: 'The collecting area must be more than 0; above 1 m² it is a telescope.', help: 'The photodiode’s active area, or the lens aperture area when a lens focuses onto it.' },
      { kind: 'number', key: 'resp', symbol: 'ℛ', label: 'Responsivity', suffix: 'A/W', min: 1e-4, max: 1.5, limitNote: 'Silicon reaches about 0.7 A/W near 900 nm; no photodiode without gain exceeds about 1.3 A/W.' },
      { kind: 'number', key: 'tau', symbol: 'τ', label: 'Optics transmission', suffix: '%', min: 0.1, max: 100, limitNote: 'A transmission lies between 0 % and 100 %.', help: 'Window, filter and lens losses together.' },
      { kind: 'number', key: 'fov', symbol: 'β', label: 'Half field of view', suffix: '°', optional: true, zeroHint: '90° (bare)', min: 0.1, max: 90, limitNote: 'A half field of view lies between 0° and 90°.', help: 'Optional. A lens or tube that limits the view to ±β collects less ambient light and only the target inside the cone.' },
      { kind: 'number', key: 'idark', symbol: 'I_d', label: 'Dark current', units: U_I, unitKey: 'idarkUnit', min: 0, max: 1e-3, limitNote: 'Dark current cannot be negative.' },
    ],
  },
  {
    kind: 'section',
    title: 'Ambient and detection',
    fields: [
      { kind: 'number', key: 'eamb', symbol: 'E_a', label: 'Ambient irradiance', unit: 'W/m²', min: 0, max: 2000, limitNote: 'Full sunlight is about 1000 W/m² over all wavelengths; more than 2000 W/m² does not occur outdoors.', help: 'Light on the scene inside the receiver’s passband. Full sun ≈ 1000 W/m² in total, of which a narrow IR filter passes a few percent; indoor lighting gives far less.' },
      { kind: 'number', key: 'bw', symbol: 'B', label: 'Noise bandwidth', units: withDefault(U_FREQ, 'kHz'), unitKey: 'bwUnit', unitFamily: 'none', min: 1e-3, max: 1e10, limitNote: 'The bandwidth must be more than 0.' },
      { kind: 'number', key: 'iamp', symbol: 'i_amp', label: 'Amplifier noise', units: U_IN, unitKey: 'iampUnit', min: 0, max: 1e-6, limitNote: 'Noise density cannot be negative.', help: 'Input-referred noise current density of the receiver amplifier (the TIA page gives it).' },
      { kind: 'select', key: 'crit', label: 'Detection criterion', options: [{ value: 'snr', label: 'Minimum SNR' }, { value: 'current', label: 'Minimum signal current' }] },
      { kind: 'number', key: 'snrMin', symbol: 'SNR_min', label: 'Minimum SNR', suffix: 'dB', min: -20, max: 100, visible: (s) => s.crit === 'snr', help: 'Amplitude SNR (20·log) the detector needs, e.g. 20 dB for a clean comparator decision.' },
      { kind: 'number', key: 'imin', symbol: 'I_min', label: 'Minimum signal current', units: U_I, unitKey: 'iminUnit', min: 1e-15, max: 1, visible: (s) => s.crit === 'current', limitNote: 'The minimum current must be more than 0.', help: 'Smallest photocurrent the receiver chip or threshold detects.' },
      { kind: 'number', key: 'sf', symbol: 'SF', label: 'Safety factor', suffix: '×', min: 1, max: 1000, limitNote: 'A safety factor below 1 would accept a signal smaller than the detector needs.', help: 'Excess gain kept for dirt, ageing, tolerance and alignment: the signal must be this many times the required current.' },
      { kind: 'number', key: 'margin', symbol: 'M', label: 'Margin', suffix: '×', solvable: true, min: 1e-30, max: 1e30, solvedWhen: (_s, r) => r.solveFor === 'signal', onSolve: (_s, r) => (r.solveFor = 'signal'), onUnsolve: (_s, r) => (r.solveFor = 'range'), help: 'Signal over the safety-factor threshold, I_s/(SF·I_req). An answer at the entered distance; the target (1 = just detected) when solving for the range or the intensity.' },
    ],
  },
];

export function compute(st: OsrState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const fA = (x: number, d = 3) => si(x, 'A', d);
const fM = (x: number, d = 4) => si(x, 'm', d);

function linkOf(s: OsrState): Link {
  return { i0: s.ie, m: beamOrder(rad(s.half)), rho: s.rho / 100, diam: s.diam == null ? Infinity : s.diam, ar: s.ar, fov: s.fov == null ? Math.PI / 2 : rad(s.fov) };
}

// Mode-switch harness: the remaining error-after-edit flags are typed numbers (a margin of 1e-30 or 1e30, 1 km,
// a 0.1° beam) whose solve needs an intensity or a range outside what the page accepts; each has its own message.
function run(st: OsrState): CalcReport {
  const s: OsrState = { ...st };
  for (const [k, n] of [['ie', 'Radiant intensity'], ['half', 'Half-intensity angle'], ['rho', 'Reflectance'], ['d', 'Distance'], ['ar', 'Collecting area'], ['resp', 'Responsivity'], ['tau', 'Optics transmission'], ['idark', 'Dark current'], ['eamb', 'Ambient irradiance'], ['bw', 'Noise bandwidth'], ['iamp', 'Amplifier noise'], ['sf', 'Safety factor']] as const)
    if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) throw new InputError(`${n} is not a number.`, [`${n} needs a finite number.`]);
  const k = s.resp * (s.tau / 100);
  let l = linkOf(s);
  const ia = k * ambient(l, s.eamb);
  const ib = ia + s.idark;
  const ireq = s.crit === 'snr' ? currentForSnr(10 ** (s.snrMin / 20), ib, s.bw, s.iamp) : s.imin;
  // threshold for detection (margin 1) and the target of the solves
  const need = s.sf * ireq;
  const needT = need * (s.solveFor === 'signal' ? 1 : s.margin);
  const isAt = (lk: Link, d: number) => k * received(lk, d);
  const critText = s.crit === 'snr' ? `an SNR of ${s.snrMin} dB` : `${fA(s.imin)} of signal`;

  if (s.solveFor === 'ie') {
    s.ie = (s.ie * needT) / isAt(l, s.d);
    if (s.ie > 1e4)
      return failReport(ID, `Detection at ${fM(s.d, 3)} would need a radiant intensity of ${si(s.ie, 'W/sr', 3)}, beyond any LED or laser diode (this page accepts up to 10 kW/sr).`, [
        'The received power is proportional to the emitter’s radiant intensity and falls as 1/d² (1/d⁴ for a small target), so a long range or a dark, small target asks for enormous intensity:',
        { eq: `I_e = SF × I_req / (ℛ·τ·P_r per W/sr) = ${si(s.ie, 'W/sr', 3)}` },
        'To fix it, shorten the distance, use a larger collecting area (a lens), a narrower receiver bandwidth, or a target of higher reflectance.',
      ], { solveFor: s.solveFor });
    l = linkOf(s);
  }
  const range = (lk: Link, thr: number): number | null => {
    const h = (ld: number) => Math.log(isAt(lk, Math.exp(ld)) / thr);
    const a = Math.log(D_MIN);
    const b = Math.log(D_MAX);
    if (h(a) < 0 || h(b) > 0) return null;
    return Math.exp(brent(h, a, b, 1e-13));
  };
  const dMax = range(l, need);
  if (s.solveFor === 'range') {
    const dT = range(l, needT);
    if (dT == null) {
      const tooFar = isAt(l, D_MAX) >= needT;
      const detail = [
        'A reflective sensor’s signal falls with distance: as 1/d² from a target larger than the beam, and as 1/d⁴ from a small one. The range is where the photocurrent falls to the safety factor times the current the detector needs:',
        { eq: `I_s(d_max) = M × SF × I_req = ${+s.margin.toPrecision(4)} × ${s.sf} × ${fA(ireq)} = ${fA(needT)}` },
      ];
      if (tooFar)
        return failReport(ID, `The signal still meets the criterion at 10 km (${fA(isAt(l, D_MAX))} against ${fA(needT)} needed), farther than this page models.`, [...detail, 'Beyond a few hundred metres the atmosphere, beam alignment and the target size decide the range, which this geometric model ignores.', 'Check the radiant intensity and the collecting area for a unit slip.'], { solveFor: s.solveFor });
      return failReport(ID, `The signal is too weak at any distance: even at 0.1 mm it is ${fA(isAt(l, D_MIN))}, below the ${fA(needT)} needed for ${critText}.`, [...detail, 'To fix it, raise the radiant intensity (more current or pulses), use a larger collecting area or lens, a whiter target, a narrower receiver bandwidth, or a smaller safety factor.'], { solveFor: s.solveFor });
    }
    s.d = dT;
  }
  const pr = received(l, s.d);
  const is = k * pr;
  const inoise = noiseCurrent(is, ib, s.bw, s.iamp);
  const snr = 20 * Math.log10(is / inoise);
  const margin = is / need;
  s.margin = margin;
  const pe = totalPower(l.i0, l.m);
  const spot = 2 * s.d * Math.tan(rad(s.half));
  const alpha = alphaOf(l, s.d);
  const sv = s.solveFor;

  const report: CalcReport = { ...emptyReport(ID), solveFor: sv };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const res: ResultItem[] = [];
  if (sv === 'range') res.push(item('d', 'Maximum range', s.d, 'm', fM(s.d), { symbol: 'd_max', solved: true, primary: true, note: `margin ${+(margin).toPrecision(4)} for ${critText} × ${s.sf}` }));
  if (sv === 'ie') res.push(item('ie', 'Radiant intensity needed', s.ie, 'W/sr', si(s.ie, 'W/sr', 4), { symbol: 'I_e', solved: true, primary: true, note: `for ${critText} × ${s.sf} at ${fM(s.d, 3)}` }));
  res.push(item('is', 'Signal photocurrent', is, 'A', fA(is, 4), { symbol: 'I_s', primary: true, note: `${si(pr, 'W', 3)} received` }));
  res.push(item('snr', 'SNR', snr, 'dB', `${snr.toFixed(1)} dB`, { symbol: 'SNR', primary: true, note: `noise ${fA(inoise)} rms in ${si(s.bw, 'Hz', 3)}` }));
  res.push(item('margin', 'Margin', margin, '', `${margin.toPrecision(4)}× (${(20 * Math.log10(margin)).toFixed(1)} dB)`, { symbol: 'M', solved: sv === 'signal', primary: true, note: `I_s / (SF × I_req)`, tone: margin < 1 - 1e-9 ? 'fail' : 'pass' }));
  if (sv !== 'range') res.push(item('dMax', 'Maximum range', dMax, 'm', dMax == null ? (isAt(l, D_MAX) >= need ? '> 10 km' : '< 0.1 mm') : fM(dMax), { symbol: 'd_max', primary: true, note: `for ${critText} × ${s.sf}` }));
  const gO = 'Optical';
  res.push(
    item('pe', 'Emitter total power', pe, 'W', si(pe, 'W', 3), { symbol: 'P_e', group: gO, note: `2πI_e/(m+1), m = ${l.m.toPrecision(3)}` }),
    item('irr', 'Irradiance on target (axis)', l.i0 / (s.d * s.d), 'W/m²', si(l.i0 / (s.d * s.d), 'W/m²', 3), { symbol: 'E_t = I_e/d²', group: gO }),
    item('spot', 'Beam diameter at target', spot, 'm', fM(spot, 3), { symbol: '2d·tan φ_½', group: gO, note: 'to half intensity' }),
    item('pr', 'Received power', pr, 'W', si(pr, 'W', 3), { symbol: 'P_r', group: gO, note: alpha < Math.PI / 2 - 1e-9 ? `target seen within ±${((alpha * 180) / Math.PI).toPrecision(3)}°` : 'target fills the view' }),
  );
  const gN = 'Ambient and noise';
  res.push(
    item('ia', 'Ambient photocurrent', ia, 'A', fA(ia), { symbol: 'I_a', group: gN }),
    item('inoise', 'Noise current (rms)', inoise, 'A', fA(inoise), { symbol: 'i_n', group: gN, note: 'shot of I_s + I_a + I_d, and amplifier' }),
    item('ireq', 'Required signal current', ireq, 'A', fA(ireq), { symbol: 'I_req', group: gN, note: s.crit === 'snr' ? `for SNR ${s.snrMin} dB` : 'entered' }),
    item('need', 'With the safety factor', need, 'A', fA(need), { symbol: 'SF·I_req', group: gN }),
  );
  report.results = res;

  // range by reflectance (the classic data-sheet table)
  const rhos = [90, 50, 18, 5];
  const rows = rhos.map((r) => {
    const lk = { ...l, rho: r / 100 };
    const iaR = k * ambient(lk, s.eamb);
    const ir = (s.crit === 'snr' ? currentForSnr(10 ** (s.snrMin / 20), iaR + s.idark, s.bw, s.iamp) : s.imin) * s.sf;
    const h = (ld: number) => Math.log((k * received(lk, Math.exp(ld))) / ir);
    const dm = h(Math.log(D_MIN)) >= 0 && h(Math.log(D_MAX)) <= 0 ? Math.exp(brent(h, Math.log(D_MIN), Math.log(D_MAX), 1e-12)) : null;
    return { rho: r, dmax: dm, is: k * received(lk, s.d) };
  });
  const tbl: TableSpec = {
    id: 'byReflectance',
    title: 'Range by target reflectance',
    columns: [{ key: 'rho', label: 'Reflectance', unit: '%' }, { key: 'dmax', label: 'Maximum range', unit: 'm' }, { key: 'is', label: `Signal at ${fM(s.d, 3)}`, unit: 'A' }],
    rows,
    display: rows.map((r) => ({ rho: `${r.rho} %`, dmax: r.dmax == null ? '—' : fM(r.dmax, 3), is: fA(r.is) })),
    note: 'Same emitter, receiver and criterion; the ambient light reflected by the scene changes with the reflectance too.',
  };
  report.tables = [tbl];

  // ── warnings & notes
  if (margin < 1 - 1e-9) warnings.push(`At ${fM(s.d, 3)} the signal (${fA(is)}) is below the ${fA(need)} needed for ${critText} with the ${s.sf}× safety factor (margin ${margin.toPrecision(3)}). Move closer${dMax != null ? ` (within ${fM(dMax, 3)})` : ''}, raise the emitter intensity, or enlarge the collecting area.`);
  if (s.d < 0.02) warnings.push('At a few centimetres the spacing between emitter and receiver and their fields of view (parallax) decide the signal; this model assumes them side by side and far from the target. Measure, or use the part’s data-sheet curve.');
  if (ia > 100 * is) warnings.push(`Ambient light gives ${ia / is >= 100 ? Math.round(ia / is) : (ia / is).toPrecision(2)}× more photocurrent than the signal. Pulse or modulate the emitter and filter synchronously, add an optical band-pass filter, or narrow the field of view; check that the DC current does not saturate the amplifier.`);
  if (Number.isFinite(l.diam) && alphaOf({ ...l, fov: Math.PI / 2 }, s.d) < rad(s.half) / 3) notes.push('The target is much smaller than the beam here, so the signal falls as 1/d⁴.');
  notes.push('Assumes a flat, diffuse (Lambertian) target square to the axis, emitter and receiver side by side, and no atmospheric loss. Glossy targets return far more (or nothing) depending on angle.');
  if (sv === 'range' || dMax != null) notes.push('Maximum range uses the noise at that range: the signal’s own shot noise shrinks with it.');
  report.summary = `I_s ${fA(is)} at ${fM(s.d, 3)} · SNR ${snr.toFixed(1)} dB · range ${dMax == null ? (isAt(l, D_MAX) >= need ? '> 10 km' : '< 0.1 mm') : fM(dMax, 3)} (ρ ${s.rho} %)`;
  report.details = { m: l.m, pe, pr, is, ia, ib, ireq, need, inoise, snr, margin, dMax, alpha, state: s };
  report.graphs = [signalGraph(s, l, k, ia, need, dMax), snrGraph(s, l, k, ib, dMax)];
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function span(s: OsrState, dMax: number | null): [number, number] {
  const hi = Math.min(D_MAX, Math.max(s.d, dMax ?? s.d) * 4);
  return [Math.max(D_MIN, hi / 1e3), hi];
}

function signalGraph(s: OsrState, l: Link, k: number, ia: number, need: number, dMax: number | null): GraphSpec {
  const [a, b] = span(s, dMax);
  const ds = logspace(a, b, 200);
  return {
    id: 'signal',
    title: 'Signal vs distance',
    subtitle: 'Photocurrent from the target; red dashed: the current needed (with the safety factor)',
    x: { label: 'Distance', unit: 'm', log: true },
    y: [{ id: 'i', label: 'Photocurrent', unit: 'A', log: true }],
    series: [{ label: 'Signal I_s', x: ds, y: ds.map((d) => k * received(l, d)), axis: 'i', color: '#1f4e5f', width: 2.2 }],
    hlines: [{ value: need, label: 'SF·I_req', axis: 'i', color: '#8b1e1e', dash: [5, 4] }, ...(ia > 0 ? [{ value: ia, label: 'ambient I_a', axis: 'i', color: '#9a8f7a', dash: [2, 3] }] : [])],
    vlines: dMax != null ? [{ value: dMax, label: `d_max ${fM(dMax, 3)}`, color: '#8b1e1e', dash: [4, 4] }] : [],
    markers: [{ x: s.d, y: k * received(l, s.d), axis: 'i', label: fA(k * received(l, s.d)) }],
  };
}

function snrGraph(s: OsrState, l: Link, k: number, ib: number, dMax: number | null): GraphSpec {
  const [a, b] = span(s, dMax);
  const ds = logspace(a, b, 200);
  const snr = (d: number) => {
    const is = k * received(l, d);
    return 20 * Math.log10(is / noiseCurrent(is, ib, s.bw, s.iamp));
  };
  return {
    id: 'snr',
    title: 'SNR vs distance',
    x: { label: 'Distance', unit: 'm', log: true },
    y: [{ id: 's', label: 'SNR', unit: 'dB' }],
    series: [{ label: 'SNR', x: ds, y: ds.map(snr), axis: 's', color: '#1f4e5f', width: 2.2 }],
    hlines: s.crit === 'snr' ? [{ value: s.snrMin, label: 'SNR_min', axis: 's', color: '#8b1e1e', dash: [5, 4] }] : [],
    markers: [{ x: s.d, y: snr(s.d), axis: 's', label: `${snr(s.d).toFixed(1)} dB` }],
  };
}

export const def: CalcDef<OsrState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Reflective link budget: cosᵐ emitter beam (m = −ln2/ln cos φ½), flat Lambertian disc target, receiver beside the emitter; received power P_r = 2ρA_rI₀(1 − cos^{m+5}α)/((m+5)d²) from the inverse-square and cosine laws (McCluney, Introduction to Radiometry and Photometry), ambient ρE_aA_r sin²β, shot and amplifier noise; range and emitter intensity for a current or SNR criterion with a safety factor (Brent’s method on the same forward model).',
  fields,
  defaults,
  solve: {
    default: 'signal',
    analysis: 'signal',
    options: [
      { key: 'signal', label: 'Signal, SNR and range at a distance (analysis)' },
      { key: 'range', label: 'Maximum range for the criterion' },
      { key: 'ie', label: 'Emitter intensity for detection at a distance' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: 'TSAL6200 at 100 mA, BPW34, white wall at 0.5 m', state: defaults() },
    { id: 'grey-range', label: 'Range on an 18 % grey card, 1 A pulses', state: { ...defaults(), solveFor: 'range', emitter: 'TSAL6200, 1 A pulse', ie: 0.6, target: 'Grey card (18 %)', rho: 18, d: 2 } },
    { id: 'small-target', label: 'Small target (2 cm) with a narrow VSLY5850 beam: 1/d⁴', state: { ...defaults(), emitter: 'VSLY5850, 100 mA', ie: 0.6, half: 3, diam: 0.02, diamUnit: 'cm', d: 1 } },
    { id: 'sunlight', label: 'Outdoors: 30 W/m² in-band sun, lens with ±10° view', state: { ...defaults(), eamb: 30, fov: 10, ar: 1e-4, arUnit: 'cm²', d: 3, crit: 'snr', snrMin: 20 } },
    { id: 'ie-needed', label: 'Emitter intensity to detect a grey card at 5 m', state: { ...defaults(), solveFor: 'ie', emitter: 'Custom', target: 'Grey card (18 %)', rho: 18, d: 5 } },
  ],
};
