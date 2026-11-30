/** Monopole antenna over a ground plane — calculator definition (inputs, solve-for, report). DOM-free. */

import { invert } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_COND, U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { MATERIALS } from '@/calculators/dipole-antenna/def';
import { C0, calcMonopole, monoImpedance, patternF, patternMax, shortMonoR } from './model';

export interface MonopoleState {
  solveFor: 'h' | 'f' | 'xin';
  f: number;
  fUnit: string;
  h: number;
  hUnit: string;
  d: number;
  dUnit: string;
  /** feed reactance: target (h / f solve) or result (analysis) */
  xin: number;
  loading: 'none' | 'base';
  qL: number;
  rg: number;
  z0: number;
  material: string;
  sigma: number;
  sigmaUnit: string;
}

export const defaults = (): MonopoleState => ({
  solveFor: 'h',
  f: 146e6,
  fUnit: 'MHz',
  h: 0.5,
  hUnit: 'mm',
  d: 3e-3,
  dUnit: 'mm',
  xin: 0,
  loading: 'none',
  qL: 200,
  rg: 0,
  z0: 50,
  material: 'Copper',
  sigma: 5.8e7,
  sigmaUnit: 'MS/m',
});

/** Search span for the solved height / frequency, in h/λ (contains only the first series resonance). */
const HL_LO = 0.1;
const HL_HI = 0.375;

function solveHeight(f: number, d: number, x: number): number | null {
  const lam = C0 / f;
  const r = invert((h) => monoImpedance(h, f, d).xin, x, { lo: HL_LO * lam, hi: HL_HI * lam, samples: 220, log: false });
  if (!r.ok) return null;
  return r.roots.reduce((a, b) => (Math.abs(b - lam / 4) < Math.abs(a - lam / 4) ? b : a));
}

function solveFrequency(h: number, d: number, x: number): number | null {
  const f0 = C0 / (4 * h);
  const r = invert((f) => monoImpedance(h, f, d).xin, x, { lo: (HL_LO * C0) / h, hi: (HL_HI * C0) / h, samples: 220, log: false });
  if (!r.ok) return null;
  return r.roots.reduce((a, b) => (Math.abs(b - f0) < Math.abs(a - f0) ? b : a));
}

/**
 * ◎ h or ◎ f from analysis. The X_in box becomes the target. Reset it to resonance (0) when the analysed element is
 * outside the first-resonance window (0.1–0.375 λ: the target belongs to another regime, e.g. a 5/8 λ whip's
 * −260 Ω is also met by a 0.12 λ stub, which would silently shrink the element) or when the window cannot reach it.
 */
function solveFrom(s: MonopoleState, key: 'h' | 'f'): void {
  const hl = s.h > 0 && s.f > 0 ? (s.h * s.f) / C0 : NaN;
  const inWindow = hl >= HL_LO && hl <= HL_HI;
  s.solveFor = key;
  const ok = (x: number) => (key === 'h' ? s.f > 0 && solveHeight(s.f, s.d, x) != null : s.h > 0 && solveFrequency(s.h, s.d, x) != null);
  if (s.d > 0 && Number.isFinite(s.xin) && s.xin !== 0 && (!inWindow || !ok(s.xin))) s.xin = 0;
}

const isLoaded = (_s: unknown, r: any) => (r as MonopoleState).loading === 'base';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Monopole',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', solvable: true, onSolve: (_s, r) => solveFrom(r as MonopoleState, 'f'), min: 1e3, max: 1e11, help: 'Operating frequency. When solved: the frequency at which an element of height h has the target feed reactance (its first series resonance for X = 0).' },
      { kind: 'number', key: 'h', symbol: 'h', label: 'Height', units: withDefault(U_LEN, 'mm'), unitKey: 'hUnit', solvable: true, onSolve: (_s, r) => solveFrom(r as MonopoleState, 'h'), min: 1e-4, max: 1e4, help: 'Height of the element above the ground plane. When solved: the height near λ/4 with the target feed reactance; for X = 0 the resonant height, a few percent short of λ/4.' },
      { kind: 'number', key: 'd', symbol: 'd', label: 'Element diameter', units: withDefault(U_LEN, 'mm'), unitKey: 'dUnit', min: 1e-6, max: 10, help: 'Diameter of the rod, tube or wire. A thicker element resonates shorter and has a wider bandwidth.' },
      { kind: 'number', key: 'xin', symbol: 'X_in', label: 'Feed reactance', unit: 'Ω', solvable: true, min: -1e7, max: 1e7, help: 'Target reactance at the base when solving for h or f (0 = resonance). In analysis (◎ here) the calculated reactance of the given element.' },
    ],
  },
  {
    kind: 'section',
    title: 'Loading & losses',
    fields: [
      {
        kind: 'select',
        key: 'loading',
        label: 'Base loading',
        options: [
          { value: 'none', label: 'None' },
          { value: 'base', label: 'Coil (or capacitor) at the base' },
        ],
      },
      { kind: 'number', key: 'qL', symbol: 'Q_L', label: 'Coil Q', min: 1, max: 1e5, visible: isLoaded, limitNote: 'An inductor’s Q is its reactance divided by its loss resistance; real coils run from a few tens (small ferrite parts) to a few thousand (large air-wound coils of thick wire).', help: 'Unloaded Q of the loading coil at f. Its loss resistance X_L/Q_L adds to the base and lowers the efficiency. Take it from the coil’s data or a measurement.' },
      { kind: 'number', key: 'rg', symbol: 'R_g', label: 'Ground loss', unit: 'Ω', min: 0, max: 1000, limitNote: 'The ground loss is a resistance in series with the feed, so it cannot be negative; 0 is a perfect ground.', help: 'Series loss resistance of the ground system at the base: 0 for a large metal plane or a dense radial system; ground-mounted verticals with few radials can have many ohms. Measure or estimate.' },
      {
        kind: 'select',
        key: 'material',
        label: 'Conductor',
        options: Object.keys(MATERIALS),
        apply: (v, s) => {
          const m = MATERIALS[v];
          if (m) s.sigma = m;
        },
      },
      { kind: 'number', key: 'sigma', symbol: 'σ', label: 'Conductivity', units: U_COND, unitKey: 'sigmaUnit', min: 1e4, max: 1e9, limitNote: 'Metals used for antennas range from about 1 MS/m (stainless steel) to 63 MS/m (silver); copper is 58 MS/m.', help: 'Sets the skin-effect loss of the element.' },
      { kind: 'number', key: 'z0', symbol: 'Z₀', label: 'Feed-line impedance', unit: 'Ω', min: 1, max: 1000, limitNote: 'Real feed lines run from about 25 Ω to 600 Ω; 50 Ω coax is the usual choice for a monopole.', help: 'Reference for the SWR (usually 50 Ω coax).' },
    ],
  },
];

const LABEL = { f: 'Frequency', h: 'Height', d: 'Element diameter', xin: 'Feed reactance', qL: 'Coil Q', rg: 'Ground loss', sigma: 'Conductivity', z0: 'Feed-line impedance' } as const;
const fmtLen = (m: number) => si(m, 'm', 4);
const REACT = 'A monopole near a quarter wavelength high is capacitive (negative reactance) when it is a little short and inductive when it is a little long; it is resonant (0 Ω) just below λ/4. This calculator searches heights from 0.1 to 0.375 wavelengths, which hold the first resonance only.';
const reachable = (a: number, b: number) => `${si(Math.min(a, b), 'Ω', 3)} to ${si(Math.max(a, b), 'Ω', 3)}`;

function xSpan(x: (v: number) => number, lo: number, hi: number): [number, number] {
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i <= 80; i++) {
    const v = x(lo + ((hi - lo) * i) / 80);
    if (Number.isFinite(v)) {
      mn = Math.min(mn, v);
      mx = Math.max(mx, v);
    }
  }
  return [mn, mx];
}

export function compute(st: MonopoleState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number, such as 146M, 0.5 or 3m.`]);
  }
  if (st.solveFor !== 'f' && !(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the wavelength, and the wavelength sets everything else about the monopole. At 0 Hz nothing radiates.']);
  if (st.solveFor !== 'h' && !(st.h > 0)) throw new InputError('Height must be more than 0.', ['The height is the length of the element above the ground plane. An element of zero height does not radiate.']);
  if (!(st.d > 0)) throw new InputError('Element diameter must be more than 0.', ['The element thickness sets the feed reactance, the resonant height and the skin-effect loss.']);
  if (!(st.sigma > 0)) throw new InputError('Conductivity must be more than 0.', ['The conductivity sets the skin-effect loss of the element. Copper is 58 MS/m, aluminium 35 MS/m.']);
  if (!(st.z0 > 0)) throw new InputError('Feed-line impedance must be more than 0.', ['The feed-line impedance is the reference for the SWR: usually 50 Ω coax.']);
  if (st.loading === 'base' && !(st.qL > 0)) throw new InputError('Coil Q must be more than 0.', ['The coil Q is its reactance divided by its loss resistance. A Q of 0 would mean infinite loss.']);
  if (!(st.rg >= 0)) throw new InputError('Ground loss cannot be negative.', ['The ground loss is a resistance in series with the feed; 0 is a perfect ground.']);

  const s: MonopoleState = { ...st };
  const calc = 'antenna/monopole-antenna';
  const warnings: string[] = [];
  const notes: string[] = [];
  const report: CalcReport = { calc, ok: true, solveFor: s.solveFor, results: [], graphs: [], tables: [], warnings, notes };

  if (s.solveFor === 'h') {
    const h = solveHeight(s.f, s.d, s.xin);
    if (h == null) {
      const lam = C0 / s.f;
      const [a, b] = xSpan((h) => monoImpedance(h, s.f, s.d).xin, HL_LO * lam, HL_HI * lam);
      return failReport(calc, `No height gives a feed reactance of ${si(s.xin, 'Ω')}: with this element and frequency it only reaches ${reachable(a, b)}.`, [
        REACT,
        `For a ${si(s.d, 'm')} element at ${si(s.f, 'Hz')} the feed reactance over that range of heights runs from ${reachable(a, b)}, so the ${si(s.xin, 'Ω')} you asked for is out of reach.`,
        'To fix it, set the feed reactance within that range, or to 0 Ω for the resonant height.',
      ], { solveFor: s.solveFor });
    }
    s.h = h;
  } else if (s.solveFor === 'f') {
    const f = solveFrequency(s.h, s.d, s.xin);
    if (f == null) {
      const [a, b] = xSpan((f) => monoImpedance(s.h, f, s.d).xin, (HL_LO * C0) / s.h, (HL_HI * C0) / s.h);
      return failReport(calc, `No frequency gives a feed reactance of ${si(s.xin, 'Ω')}: this element only reaches ${reachable(a, b)}.`, [
        REACT,
        `For a ${fmtLen(s.h)} element of ${si(s.d, 'm')} diameter, the frequencies that make it 0.1 to 0.375 wavelengths high give a feed reactance from ${reachable(a, b)}, so the ${si(s.xin, 'Ω')} you asked for is out of reach.`,
        'To fix it, set the feed reactance within that range, or to 0 Ω for the resonant frequency.',
      ], { solveFor: s.solveFor });
    }
    s.f = f;
  }

  const hl = (s.h * s.f) / C0;
  const sizeEq = (): ErrorDetailItem => ({ eq: `h/λ = ${fmtLen(s.h)} × ${si(s.f, 'Hz', 4)} / c = ${hl.toPrecision(3)}` });
  const SIZE = 'What matters to an antenna is its height in wavelengths, λ = c / f:';
  if (hl < 0.0025 * (1 - 1e-9))
    throw new InputError(`The height (${fmtLen(s.h)}) is far too short for the frequency (${si(s.f, 'Hz', 4)}): only ${hl.toPrecision(2)} wavelengths.`, [
      SIZE,
      sizeEq(),
      `Below 0.0025 wavelengths the radiation resistance is a few milliohms, far below any coil or ground loss, so the element is no longer a useful antenna and this calculator stops. Check the units; at this frequency the height should be at least ${fmtLen((0.0025 * C0) / s.f)}.`,
    ]);
  if (hl > 2.5)
    throw new InputError(`The height (${fmtLen(s.h)}) is too tall for the frequency (${si(s.f, 'Hz', 4)}): ${hl.toPrecision(3)} wavelengths.`, [
      SIZE,
      sizeEq(),
      `This calculator handles monopoles up to 2.5 wavelengths high; taller elements need a different model. Check the units; at this frequency the height should be at most ${fmtLen((2.5 * C0) / s.f)}.`,
    ]);
  if (s.d >= s.h)
    throw new InputError(`The element diameter (${si(s.d, 'm', 3)}) must be much smaller than the height (${fmtLen(s.h)}).`, [
      'The model treats the element as a thin wire carrying a smooth standing wave of current. An element as thick as it is high is not a wire, and the results would mean nothing.',
      `Monopoles are usually 50 to 10 000 times taller than they are thick. Check the units of the diameter (mm, not m) and use a value well below ${si(s.h / 50, 'm', 3)}.`,
    ]);

  const o = calcMonopole(s.h, s.f, s.d, s.sigma);
  if (hl > 0.25 && o.feedFactor < 1e-8)
    throw new InputError(`The height (${fmtLen(s.h)}) is a whole number of half wavelengths (${Math.round(2 * hl)} × λ/2), where this model gives no feed impedance.`, [
      'The current on a monopole is a standing wave that is zero at the tip. When the height is a whole number of half wavelengths, the current is also zero at the base, where the feed is, so the ideal model gives an infinite feed impedance:',
      { eq: 'R_in = R_r / (2 sin²(k h)),  sin(k h) = 0' },
      'A real element has a high but finite impedance there (hundreds to thousands of ohms, set by its thickness). To fix it, change the height or the frequency slightly, or use a matching network designed for a half-wave vertical.',
    ]);
  if (s.solveFor === 'xin') s.xin = Math.abs(o.xin) < 1e-9 * Math.hypot(o.rin, o.xin) ? 0 : o.xin;

  // ── loading element at the base: cancels X_in at f
  const loaded = s.loading === 'base';
  const xLoad = loaded ? -s.xin : 0;
  const omega = 2 * Math.PI * s.f;
  const lCoil = loaded && xLoad > 0 ? xLoad / omega : 0;
  const cSeries = loaded && xLoad < 0 ? 1 / (omega * -xLoad) : null;
  const rCoil = loaded && xLoad > 0 ? xLoad / s.qL : 0;
  const rTot = o.rin + o.rCond + s.rg + rCoil;
  const eff = o.rin / rTot;
  const xTot = loaded ? 0 : s.xin;
  const g = Math.hypot(rTot - s.z0, xTot) / Math.hypot(rTot + s.z0, xTot);
  const swr = g >= 1 ? Infinity : (1 + g) / (1 - g);
  const dBi = 10 * Math.log10(o.directivity);
  const pct = (x: number) => (x >= 0.1 ? `${(x * 100).toFixed(2)} %` : `${(x * 100).toPrecision(3)} %`);
  const gain = o.directivity * eff;
  const lam = o.lambda;

  // ── validity
  const ld = (2 * s.h) / s.d;
  if (ld < 100) warnings.push(`2h/d = ${ld.toFixed(0)}: a thick element. The sinusoidal-current, induced-EMF model is a thin-wire result (2h/d ≳ 100); expect the resonant height to differ by a few percent and the impedance by 10 % or more.`);
  if (hl > 0.25 && o.feedFactor < 0.1) warnings.push(`h/λ = ${hl.toFixed(3)} is near a half-wave antiresonance, where the base current nearly vanishes. The ideal feed resistance (${si(o.rin, 'Ω', 3)}) is not reliable there; real values are hundreds to thousands of ohms.`);
  if (o.skinDepth > s.d / 6) warnings.push(`Skin depth ${si(o.skinDepth, 'm', 3)} is not small compared with the element radius; the conductor loss is approximate.`);
  if (eff < 0.5) warnings.push(`Only ${pct(eff)} of the power is radiated: ${si(o.rin, 'Ω', 3)} radiation resistance against ${si(rTot - o.rin, 'Ω', 3)} of loss. Make the element taller, add top loading, improve the ground system${loaded ? ' or use a higher-Q coil' : ''}.`);
  if (!loaded && hl < 0.2 && s.xin < -5 * o.rin) notes.push(`The element is short and strongly capacitive (${si(s.xin, 'Ω', 3)}); choose Base loading to see the coil that resonates it.`);
  if (hl < 0.1) notes.push(`Short-monopole check: 40π²(h/λ)² = ${si(shortMonoR(hl), 'Ω', 3)} (triangular current, Balanis §4.7).`);
  if (Math.abs(o.thetaMax - Math.PI / 2) > 1e-3) notes.push(`The strongest lobe points ${(90 - (o.thetaMax * 180) / Math.PI).toFixed(1)}° above the horizon, not along the ground (this happens above h/λ ≈ 0.72).`);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  const shortening = s.h / (lam / 4);
  if (s.solveFor === 'h') primary.push(item('h', 'Height', s.h, 'm', fmtLen(s.h), { symbol: 'h', solved: true, primary: true, note: `${(shortening * 100).toFixed(2)} % of λ/4` }));
  if (s.solveFor === 'f') primary.push(item('f', 'Frequency', s.f, 'Hz', si(s.f, 'Hz', 5), { symbol: 'f', solved: true, primary: true, note: `h = ${(shortening * 100).toFixed(2)} % of λ/4` }));
  primary.push(item('rin', 'Feed resistance', o.rin, 'Ω', si(o.rin, 'Ω', 4), { symbol: 'R_in', primary: true, note: `radiation only; + ${si(rTot - o.rin, 'Ω', 3)} loss` }));
  primary.push(item('xin', 'Feed reactance', s.xin, 'Ω', si(s.xin, 'Ω', 4), { symbol: 'X_in', primary: true, solved: s.solveFor === 'xin', note: s.solveFor === 'xin' ? 'induced-EMF method' : s.xin === 0 ? 'target: resonance' : 'target' }));
  if (loaded) {
    if (cSeries == null) primary.push(item('lCoil', 'Loading inductance', lCoil, 'H', si(lCoil, 'H', 4), { symbol: 'L_c', primary: true, note: `X_L = ${si(xLoad, 'Ω', 3)} · R_coil = ${si(rCoil, 'Ω', 3)}` }));
    else primary.push(item('cSeries', 'Series capacitance', cSeries, 'F', si(cSeries, 'F', 4), { symbol: 'C_s', primary: true, note: `element is inductive: X_C = ${si(-xLoad, 'Ω', 3)}` }));
  }
  primary.push(item('eff', 'Efficiency', eff, '', pct(eff), { symbol: 'η', primary: true, tone: eff < 0.5 ? 'warn' : '', note: `gain ${(10 * Math.log10(gain)).toFixed(2)} dBi` }));

  const rest: ResultItem[] = [
    item('lambda', 'Free-space wavelength', lam, 'm', fmtLen(lam), { symbol: 'λ', group: 'Electrical size' }),
    item('quarter', 'Quarter wavelength', lam / 4, 'm', fmtLen(lam / 4), { symbol: 'λ/4', group: 'Electrical size' }),
    item('hOverLambda', 'Electrical height', hl, '', `${hl.toFixed(4)} λ`, { symbol: 'h/λ', group: 'Electrical size' }),
    item('shortening', 'Height / (λ/4)', shortening, '', shortening.toFixed(4), { symbol: 'K', group: 'Electrical size', note: 'end-effect shortening when solved for resonance' }),
    item('rm', 'Radiation resistance (I max)', o.rm, 'Ω', si(o.rm, 'Ω', 4), { symbol: 'R_r', group: 'Impedance & loss', note: 'referred to the current maximum' }),
    item('rCond', 'Conductor loss', o.rCond, 'Ω', si(o.rCond, 'Ω', 3), { symbol: 'R_cond', group: 'Impedance & loss', note: 'at the base, skin effect' }),
    item('rg', 'Ground loss', s.rg, 'Ω', si(s.rg, 'Ω', 3), { symbol: 'R_g', group: 'Impedance & loss' }),
    item('rTot', 'Total base resistance', rTot, 'Ω', si(rTot, 'Ω', 4), { symbol: 'R_tot', group: 'Impedance & loss', note: loaded ? 'reactance tuned out' : undefined }),
    item('swr', `SWR on ${si(s.z0, 'Ω')}`, Number.isFinite(swr) ? swr : null, '', Number.isFinite(swr) ? swr.toFixed(3) : '∞', { symbol: 'SWR', group: 'Impedance & loss', tone: swr > 3 ? 'warn' : '' }),
    item('directivity', 'Directivity', o.directivity, '', `${o.directivity.toFixed(3)} (${dBi.toFixed(2)} dBi)`, { symbol: 'D', group: 'Pattern', note: 'infinite perfect ground' }),
    item('gainDbi', 'Gain', 10 * Math.log10(gain), 'dBi', `${(10 * Math.log10(gain)).toFixed(2)} dBi`, { symbol: 'G', group: 'Pattern' }),
    item('elev', 'Main-lobe elevation', 90 - (o.thetaMax * 180) / Math.PI, '°', `${(90 - (o.thetaMax * 180) / Math.PI).toFixed(1)}°`, { symbol: 'el', group: 'Pattern', note: 'above the ground plane' }),
    item('skinDepth', 'Skin depth', o.skinDepth, 'm', si(o.skinDepth, 'm', 3), { symbol: 'δ', group: 'Pattern' }),
  ];
  report.results = [...primary, ...rest];
  report.summary = `h = ${fmtLen(s.h)} (${hl.toFixed(3)} λ) at ${si(s.f, 'Hz', 4)} · Z_in = ${si(o.rin, 'Ω', 3)} ${s.xin >= 0 ? '+' : '−'} j${si(Math.abs(s.xin), 'Ω', 3)} · η ${pct(eff)}`;
  notes.push(
    'Ideal monopole over an infinite, perfectly conducting ground plane: by image theory half the impedance and twice the directivity of a dipole of length 2h (Balanis §4.7). Over real ground or a few radials the pattern lifts off the horizon and the feed resistance rises; ground loss is entered as R_g.',
    'Reactance and the resonant height come from the induced-EMF method on the same sinusoidal current (Carter 1932; Balanis §8.5): good for thin elements near λ/4, approximate for thick ones.',
  );
  report.details = { ...o, hl, swr, eff, lCoil, cSeries, rCoil, rTot, xLoad };
  report.graphs = graphs(s);
  return report;
}

function linspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

function graphs(s: MonopoleState): GraphSpec[] {
  const lam = C0 / s.f;
  const hlNow = s.h / lam;
  const hls = linspace(0.02, Math.max(0.6, hlNow * 1.1), 300);
  const clamp = (v: number) => Math.max(-3000, Math.min(3000, v));
  const zs = hls.map((x) => monoImpedance(x * lam, s.f, s.d));
  const g1: GraphSpec = {
    id: 'z-vs-h',
    title: 'Feed impedance vs height',
    subtitle: `d = ${si(s.d, 'm', 3)} at ${si(s.f, 'Hz', 4)} · λ/4 = ${si(lam / 4, 'm', 4)}`,
    x: { label: 'Height h', unit: 'm' },
    y: [{ id: 'z', label: 'Impedance', unit: 'Ω', min: -1500, max: 1500 }],
    series: [
      { label: 'R_in', x: hls.map((x) => x * lam), y: zs.map((z) => clamp(z.rin)), axis: 'z', width: 2.2 },
      { label: 'X_in', x: hls.map((x) => x * lam), y: zs.map((z) => clamp(z.xin)), axis: 'z', color: '#c47b17', width: 1.8 },
    ],
    vlines: [{ value: s.h, label: `h = ${si(s.h, 'm', 4)}` }],
    legend: 'below',
  };
  // Efficiency of a base-loaded element vs height: radiation resistance against conductor, ground and coil loss
  const hs2 = linspace(0.02, 0.25, 160);
  const qL = s.loading === 'base' ? s.qL : 200;
  const ef: number[] = [];
  for (const x of hs2) {
    const o = calcMonopole(x * lam, s.f, s.d, s.sigma);
    const rc = o.xin < 0 ? -o.xin / qL : 0;
    ef.push((100 * o.rin) / (o.rin + o.rCond + s.rg + rc));
  }
  const g2: GraphSpec = {
    id: 'eff-vs-h',
    title: 'Efficiency of a base-loaded element',
    subtitle: `coil Q = ${qL}${s.loading === 'base' ? '' : ' (assumed)'}, R_g = ${si(s.rg, 'Ω', 3)}`,
    x: { label: 'Height h', unit: 'm' },
    y: [{ id: 'e', label: 'Efficiency', unit: '%', min: 0, max: 100 }],
    series: [{ label: 'η', x: hs2.map((x) => x * lam), y: ef, axis: 'e', width: 2.2 }],
    vlines: hlNow <= 0.25 ? [{ value: s.h, label: `h = ${si(s.h, 'm', 3)}` }] : [],
  };
  // Elevation pattern above the ground plane (normalised power, dB)
  const els = linspace(0, 90, 181);
  const kl = (4 * Math.PI * s.h) / lam;
  const fMax = patternMax(kl).fMax;
  const db = (v: number) => Math.max(10 * Math.log10(Math.max(v, 1e-30)), -40);
  const g3: GraphSpec = {
    id: 'pattern',
    title: 'Elevation pattern',
    subtitle: 'normalised power, elevation above an infinite perfect ground plane',
    x: { label: 'Elevation', unit: '°' },
    y: [{ id: 'p', label: 'Relative power', unit: 'dB', min: -40, max: 0 }],
    series: [
      { label: `h/λ = ${hlNow.toFixed(3)}`, x: els, y: els.map((e) => db(patternF(kl, ((90 - e) * Math.PI) / 180) / fMax)), axis: 'p', width: 2.2 },
      { label: 'λ/4 monopole', x: els, y: els.map((e) => db(patternF(Math.PI, ((90 - e) * Math.PI) / 180))), axis: 'p', color: '#9a8f7a', width: 1.2, dash: [5, 3] },
    ],
    hlines: [{ value: -3.0103, label: '−3 dB', axis: 'p', color: '#9a8f7a', dash: [2, 3] }],
  };
  return [g1, g2, g3];
}

export const def: CalcDef<MonopoleState> = {
  id: 'antenna/monopole-antenna',
  version: '0.1.1',
  method:
    'Thin-wire monopole over an infinite perfect ground: image of a dipole of length 2h (Balanis, Antenna Theory §4.7), so R_in, X_in and D are half / half / twice the sinusoidal-current dipole values (Si/Ci closed forms, Balanis §4.5; induced-EMF reactance, Carter 1932 / Balanis §8.5). The resonant height (X_in = 0) and its thickness-dependent shortening come from the same model, by bracketed Brent root finding. Base loading: series coil X_L = −X_in with loss X_L/Q_L; efficiency R_r/(R_r + R_cond + R_g + R_coil).',
  fields,
  defaults,
  // Harness notes (§12.3): round trips "solveFor h / f" from the 5/8 λ example cannot return its 0.625 λ height,
  // because the solve window (0.1–0.375 λ) holds only the first resonance; ◎ then targets resonance: legitimate.
  // Typed extremes (f = 1 kHz → h > 10 km, 100 GHz on a 3 mm rod with no resonance) are the user's own numbers.
  solve: {
    default: 'h',
    analysis: 'xin',
    options: [
      { key: 'h', label: 'Resonant height h for frequency f' },
      { key: 'f', label: 'Resonant frequency f of height h' },
      { key: 'xin', label: 'Impedance of a given h at f (analysis)' },
    ],
  },
  compute,
  sync: (s) => {
    const m = MATERIALS[s.material];
    if (m != null && Math.abs(m - s.sigma) > 1) s.material = 'Custom';
  },
  examples: [
    { id: 'vhf-2m', label: '2 m band λ/4 ground plane (146 MHz, 3 mm rod)', state: defaults() },
    { id: 'ideal-quarter', label: 'Exactly λ/4: 36.5 + j21.3 Ω, 5.16 dBi (Balanis)', state: { ...defaults(), solveFor: 'xin', f: 300e6, h: C0 / 300e6 / 4, hUnit: 'mm', d: 1e-3, loading: 'none', rg: 0 } },
    { id: 'cb-loaded', label: '27 MHz CB: 1.2 m whip, base coil Q 200', state: { ...defaults(), solveFor: 'xin', f: 27.185e6, h: 1.2, hUnit: 'm', d: 10e-3, loading: 'base', qL: 200, rg: 0, material: 'Stainless steel', sigma: 1.4e6 } },
    { id: 'hf-short', label: '40 m: 5 m vertical, base coil, 2 Ω ground loss', state: { ...defaults(), solveFor: 'xin', f: 7.1e6, h: 5, hUnit: 'm', d: 25e-3, loading: 'base', qL: 300, rg: 2, material: 'Aluminium', sigma: 3.5e7 } },
    { id: 'five-eighths', label: '5/8 λ whip at 146 MHz (capacitive: base coil)', state: { ...defaults(), solveFor: 'xin', f: 146e6, h: (0.625 * C0) / 146e6, hUnit: 'mm', d: 3e-3, loading: 'base', qL: 200, rg: 0 } },
    { id: 'ism-868', label: '868 MHz ISM λ/4 whip, 1 mm wire: resonant height', state: { ...defaults(), solveFor: 'h', f: 868e6, d: 1e-3, xin: 0, loading: 'none', rg: 0 } },
  ],
};
