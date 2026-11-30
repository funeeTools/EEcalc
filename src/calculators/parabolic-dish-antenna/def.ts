/** Parabolic dish (prime focus) — calculator definition (inputs, solve-for diameter, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_LEN, withDefault } from '@/core/unitsets';
import { C0, beamParams, beamwidthFromU, depth, exponentForTaper, feedEfficiency, patternFactory, ruze, theta0 } from './model';

export const ID = 'antenna/parabolic-dish-antenna';
const DEG = 180 / Math.PI;

export type SolveKey = 'gain' | 'diam' | 'diamBw';

export interface DishState {
  solveFor: SolveKey;
  /** gain, dBi: result, or target (solve diam) */
  gain: number;
  /** half-power beamwidth, degrees: result, or target (solve diamBw) */
  hpbw: number;
  f: number;
  fUnit: string;
  diam: number;
  diamUnit: string;
  fd: number;
  effMode: 'feed' | 'entered';
  feedSpec: 'taper' | 'n';
  feedTaper: number;
  n: number;
  /** aperture efficiency (entered mode), % */
  eff: number;
  /** taper constant (entered mode), degrees: HPBW = k λ/D */
  kbw: number;
  eps: number;
  epsUnit: string;
  lossDb: number;
}

export const defaults = (): DishState => ({
  solveFor: 'gain',
  gain: 42.4,
  hpbw: 1.5,
  f: 11.7e9,
  fUnit: 'GHz',
  diam: 1.2,
  diamUnit: 'm',
  fd: 0.4,
  effMode: 'feed',
  feedSpec: 'taper',
  feedTaper: -10,
  n: 2,
  eff: 60,
  kbw: 70,
  eps: 0.5e-3,
  epsUnit: 'mm',
  lossDb: 0.5,
});

const U_D = withDefault(U_LEN, 'm');
const U_EPS = withDefault(U_LEN, 'mm');
const isFeed = (s: any) => s.effMode === 'feed';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Dish',
    fields: [
      {
        kind: 'number',
        key: 'gain',
        symbol: 'G',
        label: 'Gain',
        suffix: 'dBi',
        solvable: true,
        min: -50,
        max: 170,
        solvedWhen: (_s, r) => r.solveFor === 'gain' || r.solveFor === 'diamBw',
        onSolve: (_s, r) => {
          r.solveFor = 'gain';
        },
        onUnsolve: (_s, r) => {
          r.solveFor = 'diam';
        },
        help: 'Antenna gain. Click ◎ while it is computed to make it a target and solve for the diameter.',
      },
      {
        kind: 'number',
        key: 'hpbw',
        symbol: 'θ_HP',
        label: 'Beamwidth (−3 dB)',
        suffix: '°',
        solvable: true,
        min: 1e-5,
        max: 180,
        solvedWhen: (_s, r) => r.solveFor === 'gain' || r.solveFor === 'diam',
        onSolve: (_s, r) => {
          r.solveFor = 'gain';
        },
        onUnsolve: (_s, r) => {
          r.solveFor = 'diamBw';
        },
        help: 'Full half-power beamwidth. Click ◎ while it is computed to make it a target and solve for the diameter.',
      },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_FREQ, unitKey: 'fUnit', min: 1e6, max: 1e12, help: 'Operating frequency.' },
      {
        kind: 'number',
        key: 'diam',
        symbol: 'D',
        label: 'Diameter',
        units: U_D,
        unitKey: 'diamUnit',
        solvable: true,
        min: 1e-4,
        max: 1e4,
        solvedWhen: (_s, r) => r.solveFor === 'diam' || r.solveFor === 'diamBw',
        onSolve: (_s, r) => {
          r.solveFor = 'diam';
        },
        onUnsolve: (_s, r) => {
          r.solveFor = 'gain';
        },
        limitNote: 'Dishes range from a few millimetres (sub-millimetre-wave) to a few hundred metres (radio telescopes).',
        help: 'Projected aperture diameter. When solved: the diameter for the target gain or beamwidth.',
      },
      { kind: 'number', key: 'fd', symbol: 'f/D', label: 'Focal ratio', min: 0.25, max: 3, limitNote: 'Prime-focus dishes run from f/D = 0.25 (focus in the rim plane) to about 1; below 0.25 the rim is behind the focus and a cosⁿ feed cannot light it.', help: 'Focal length over diameter. 0.3–0.45 for prime-focus dishes; offset-fed TV dishes behave like 0.6–0.8.' },
    ],
  },
  {
    kind: 'section',
    title: 'Feed & efficiency',
    fields: [
      {
        kind: 'select',
        key: 'effMode',
        label: 'Efficiency from',
        options: [
          { value: 'feed', label: 'Feed pattern (cosⁿ model)' },
          { value: 'entered', label: 'Entered efficiency and taper constant' },
        ],
      },
      {
        kind: 'select',
        key: 'feedSpec',
        label: 'Feed given as',
        visible: isFeed,
        options: [
          { value: 'taper', label: 'Taper at the rim (dB)' },
          { value: 'n', label: 'cosⁿ exponent n' },
        ],
        apply: (v, s) => {
          // keep the same feed when switching how it is entered
          const st = s as unknown as DishState;
          if (v === 'n') {
            const n = exponentForTaper(st.feedTaper, st.fd);
            if (n != null) st.n = +n.toPrecision(6);
          } else {
            const c = Math.cos(theta0(st.fd));
            if (c > 1e-9) st.feedTaper = +(10 * st.n * Math.log10(c)).toPrecision(6);
            // at f/D = 0.25 (rim at 90°) no taper describes the feed; compute keeps using n and warns
          }
        },
      },
      { kind: 'number', key: 'feedTaper', symbol: 'FT', label: 'Feed taper at rim', suffix: 'dB', min: -60, max: -0.01, visible: (s) => isFeed(s) && s.feedSpec === 'taper', limitNote: 'The feed pattern is strongest on axis, so its level toward the rim is below 0 dB; −8 to −14 dB is usual.', help: 'Feed pattern level toward the rim, relative to its axis (−10 dB is the classic choice). The rim also gets less power because it is further away (space loss).' },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Feed exponent', min: 0, max: 200, visible: (s) => isFeed(s) && s.feedSpec === 'n', limitNote: 'n = 0 is a feed that radiates evenly over the forward half-space; larger n is a narrower feed beam.', help: 'Feed power pattern cosⁿθ′ (n = 2 is a typical open waveguide; larger n a narrower horn).' },
      { kind: 'number', key: 'eff', symbol: 'η_ap', label: 'Aperture efficiency', suffix: '%', min: 0.1, max: 100, visible: (s) => !isFeed(s), limitNote: 'An efficiency is a fraction of the ideal gain: between 0 and 100 %.', help: 'Illumination × spillover × blockage efficiency, without surface error (that is added below). 55–70 % is usual.' },
      { kind: 'number', key: 'kbw', symbol: 'k', label: 'Taper constant', suffix: '°', min: 50, max: 120, visible: (s) => !isFeed(s), limitNote: 'Uniform illumination gives the narrowest beam, 58.9° × λ/D; tapered dishes run 65–75°, heavily tapered ones up to about 90°.', help: 'Beamwidth = k × λ/D. About 70° for a typical −10 dB edge taper.' },
    ],
  },
  {
    kind: 'section',
    title: 'Losses',
    fields: [
      { kind: 'number', key: 'eps', symbol: 'ε', label: 'RMS surface error', units: U_EPS, unitKey: 'epsUnit', min: 0, max: 1, limitNote: 'The surface error is an rms deviation, so it cannot be negative; 0 is a perfect surface.', help: 'Random rms deviation of the surface from the paraboloid (normal to it). Ruze: ε = λ/16 costs 2.7 dB.' },
      { kind: 'number', key: 'lossDb', symbol: 'L_o', label: 'Other losses', suffix: 'dB', min: 0, max: 30, limitNote: 'Losses are entered as positive dB; 0 means none.', help: 'Feed blockage, strut blockage, feed ohmic and mismatch loss, combined.' },
    ],
  },
];

const LABEL = { gain: 'Gain', hpbw: 'Beamwidth', f: 'Frequency', diam: 'Diameter', fd: 'Focal ratio', feedTaper: 'Feed taper at rim', n: 'Feed exponent', eff: 'Aperture efficiency', kbw: 'Taper constant', eps: 'RMS surface error', lossDb: 'Other losses' } as const;

export function compute(st: DishState): CalcReport {
  for (const k of Object.keys(LABEL) as (keyof typeof LABEL)[]) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${LABEL[k]} is not a number.`, [`${LABEL[k]} needs a finite number.`]);
  }
  if (!(st.f > 0)) throw new InputError('Frequency must be more than 0.', ['The frequency sets the wavelength; the gain and beamwidth depend on the diameter in wavelengths.']);
  if (st.solveFor === 'gain' && !(st.diam > 0)) throw new InputError('Diameter must be more than 0.', ['A dish needs a positive diameter to collect anything.']);
  if (!(st.fd >= 0.25)) throw new InputError('Focal ratio must be at least 0.25.', ['At f/D = 0.25 the focus lies in the plane of the rim. A deeper dish puts the rim behind the feed, where a forward-looking feed does not radiate.']);
  if (!(st.eps >= 0)) throw new InputError('RMS surface error cannot be negative.', ['It is an rms deviation; 0 is a perfect surface.']);
  if (!(st.lossDb >= 0)) throw new InputError('Other losses cannot be negative.', ['Enter losses as positive dB; 0 means none.']);
  const feed = st.effMode === 'feed';
  if (!feed && !(st.eff > 0 && st.eff <= 100)) throw new InputError('Aperture efficiency must be more than 0 % and at most 100 %.', ['The aperture efficiency is the fraction of the ideal gain (πD/λ)² that the dish achieves.']);
  if (!feed && !(st.kbw > 0)) throw new InputError('Taper constant must be more than 0.', ['The beamwidth is k × λ/D with k about 59° to 90°.']);

  const s: DishState = { ...st };
  const lam = C0 / s.f;
  const warnings: string[] = [];
  const notes: string[] = [];

  // ── feed and efficiency
  let n = s.n;
  const th0 = theta0(s.fd);
  if (feed && s.feedSpec === 'taper') {
    const nn = exponentForTaper(s.feedTaper, s.fd);
    // f/D = 0.25 puts the rim at 90°, where a rim taper means nothing: keep the cosⁿ feed last entered (§5a)
    if (nn == null) warnings.push(`At f/D = ${s.fd} the rim is ${(th0 * DEG).toFixed(0)}° off the feed axis, where any cosⁿ feed is zero, so a rim taper cannot describe the feed. The page uses the cosⁿ exponent n = ${+s.n.toPrecision(4)} instead; give the feed as an exponent, or use f/D above 0.25.`);
    else n = nn;
    if (n > 200)
      throw new InputError(`The feed taper (${String(+s.feedTaper.toPrecision(3)).replace('-', '−')} dB) needs an extremely narrow feed beam on this shallow dish: cos^${n.toFixed(0)}.`, [
        `A dish with f/D = ${s.fd} subtends only ±${(th0 * DEG).toFixed(1)}° at the focus, so reaching ${String(+s.feedTaper.toPrecision(3)).replace('-', '−')} dB at the rim needs a feed beam of about ${(2 * th0 * DEG).toFixed(1)}° between those points.`,
        'This page accepts cosⁿ feeds up to n = 200. To fix it, use a smaller taper (closer to 0 dB) or a deeper dish (smaller f/D).',
      ]);
  }
  if (s.eps >= lam / 4)
    throw new InputError(`The surface error (${si(s.eps, 'm', 3)}) is a quarter wavelength (${si(lam / 4, 'm', 3)}) or more at this frequency: the dish no longer focuses.`, [
      'A dish focuses because every path from the feed to the aperture plane has the same length. A random surface error ε adds a path error of about 2ε, and Ruze’s tolerance theory gives the loss of gain:',
      { eq: 'η_r = exp(−(4π ε / λ)²)' },
      `At ε = λ/4 that is already −43 dB, and the theory itself only holds for errors much smaller than the wavelength. To fix it, check the units of the surface error, or use the dish at a lower frequency: below ${si(C0 / (16 * s.eps), 'Hz', 3)} the error is under λ/16 and costs at most 2.7 dB.`,
    ]);
  const fe = feed ? feedEfficiency(n, s.fd) : null;
  const etaAp = fe ? fe.ap : s.eff / 100;
  const etaR = ruze(s.eps, lam);
  const etaO = 10 ** (-s.lossDb / 10);
  const etaT = etaAp * etaR * etaO;
  const bp = fe ? beamParams(n, s.fd) : null;
  const uOf = bp ? bp.u3 : null;

  // ── solve for the diameter (exact inverses of G = η (πD/λ)² and of the beamwidth relation)
  if (s.solveFor === 'diam') {
    const G = 10 ** (s.gain / 10);
    s.diam = (lam / Math.PI) * Math.sqrt(G / etaT);
  } else if (s.solveFor === 'diamBw') {
    const hb = (s.hpbw * Math.PI) / 180;
    if (bp) s.diam = (bp.u3 * lam) / (Math.PI * Math.sin(hb / 2));
    else s.diam = (s.kbw * lam) / s.hpbw;
  }
  const Dl = s.diam / lam;
  if (!(s.diam > 0) || !Number.isFinite(s.diam)) throw new InputError('Diameter must be more than 0.', ['A dish needs a positive diameter.']);
  if (Dl < 1)
    throw new InputError(s.solveFor === 'gain' ? `The diameter (${si(s.diam, 'm', 3)}) is smaller than one wavelength (${si(lam, 'm', 3)}).` : `The target ${s.solveFor === 'diam' ? `gain (${+s.gain.toPrecision(4)} dBi)` : `beamwidth (${+s.hpbw.toPrecision(4)}°)`} needs a dish of ${si(s.diam, 'm', 3)}, smaller than one wavelength (${si(lam, 'm', 3)}).`, [
      'The gain and beamwidth of a dish come from aperture theory, which treats the dish as a large opening that radiates a plane wave. Below about a wavelength across it is not a reflector antenna any more: the feed itself and diffraction at the rim dominate.',
      s.solveFor === 'gain' ? `To fix it, use a dish of at least ${si(lam, 'm', 3)} (a few wavelengths for these formulas to be accurate), or a higher frequency.` : 'The target asks for a dish below one wavelength; ask for more gain or a narrower beam, or use a horn or patch instead.',
    ]);
  const ideal = (Math.PI * Dl) ** 2;
  const G = etaT * ideal;
  const gDb = 10 * Math.log10(G);
  const bw = bp ? beamwidthFromU(bp.u3, s.diam, lam) : ((s.kbw / Dl) * Math.PI) / 180;
  if (bw == null || !(bw < Math.PI))
    throw new InputError(`The diameter (${si(s.diam, 'm', 3)}) is too small to form a beam at ${si(s.f, 'Hz', 4)}.`, [
      'With this few wavelengths across, the half-power point of the computed pattern lies beyond 90° off axis, so there is no main beam to speak of.',
      `Use a dish of several wavelengths (λ = ${si(lam, 'm', 3)}) or more.`,
    ]);
  if (s.solveFor !== 'diam') s.gain = gDb;
  if (s.solveFor !== 'diamBw') s.hpbw = bw * DEG;
  const kEff = s.hpbw * Dl;
  const F = s.fd * s.diam;
  const dep = depth(s.diam, F);
  const ff = (2 * s.diam * s.diam) / lam;

  // ── validity
  if (Dl < 10) warnings.push(`The dish is only ${Dl.toFixed(1)} wavelengths across: aperture theory is rough below about 10λ, and the feed blocks a large part of it. Expect the real gain to be lower.`);
  if (fe && fe.edgeDb > -6) warnings.push(`Edge illumination ${fe.edgeDb.toFixed(1)} dB: the rim is lit almost as strongly as the centre, so much of the feed power spills past the rim (${((1 - fe.spill) * 100).toFixed(0)} %) and the sidelobes and noise pick-up rise. −10 to −12 dB at the edge is the usual compromise.`);
  if (fe && fe.edgeDb < -20) warnings.push(`Edge illumination ${fe.edgeDb.toFixed(1)} dB: the outer dish is hardly used (illumination efficiency ${(fe.taper * 100).toFixed(0)} %). Use a wider feed beam or a deeper dish.`);
  if (s.eps > lam / 16) warnings.push(`Surface error ${si(s.eps, 'm', 3)} is more than λ/16 (${si(lam / 16, 'm', 3)}): the dish loses ${(-10 * Math.log10(etaR)).toFixed(1)} dB to it. Use it at a lower frequency or with a better surface (λ/30 or better costs < 1 dB).`);
  if (!feed && (s.eff > 85)) warnings.push(`An aperture efficiency of ${s.eff} % is above what a tapered single-reflector dish reaches (about 80 % at most with a cosⁿ feed); check the value.`);
  notes.push(
    'Scalar aperture theory: the feed sits at the focus, its phase centre exactly there; cross-polarisation, feed and strut blockage (enter them as other losses) and rim diffraction are not modelled.',
    `Measure the gain at least 2D²/λ = ${si(ff, 'm', 3)} away (far field).`,
  );
  if (feed) notes.push('cosⁿ feed model: a rotationally symmetric feed pattern cosⁿθ′ forward and nothing behind, as in Balanis §15.4.1; real horns have sidelobes and a back lobe.');

  const solved = (k: SolveKey) => s.solveFor === k;
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
  const dbOf = (x: number) => `${(10 * Math.log10(x)).toFixed(2)} dB`;
  const results: ResultItem[] = [];
  if (solved('diam') || solved('diamBw')) results.push(item('diam', 'Diameter', s.diam, 'm', si(s.diam, 'm', 4), { symbol: 'D', solved: true, primary: true, note: `${Dl.toFixed(1)} λ · for the target ${solved('diam') ? 'gain' : 'beamwidth'}` }));
  results.push(
    item('gain', 'Gain', s.gain, 'dBi', `${s.gain.toFixed(2)} dBi`, { symbol: 'G', primary: true, solved: !solved('diam'), note: solved('diam') ? 'target' : `${pct(etaT)} of (πD/λ)²` }),
    item('hpbw', 'Beamwidth (−3 dB)', s.hpbw, '°', `${s.hpbw.toPrecision(4)}°`, { symbol: 'θ_HP', primary: true, solved: !solved('diamBw'), note: solved('diamBw') ? 'target' : `k = ${kEff.toFixed(1)}° × λ/D` }),
    item('etaTotal', 'Total efficiency', etaT, '', pct(etaT), { symbol: 'η', primary: true, note: fe ? `edge ${fe.edgeDb.toFixed(1)} dB` : 'entered × Ruze × other' }),
  );
  if (fe)
    results.push(
      item('nFeed', 'Feed exponent', n, '', `cos^${n.toFixed(2)}`, { symbol: 'n', group: 'Feed and illumination' }),
      item('feedTaperDb', 'Feed taper at rim', Number.isFinite(fe.feedTaperDb) ? fe.feedTaperDb : null, 'dB', Number.isFinite(fe.feedTaperDb) ? `${fe.feedTaperDb.toFixed(2)} dB` : '— (rim at 90°: no feed power)', { symbol: 'FT', group: 'Feed and illumination' }),
      item('spaceDb', 'Space loss at rim', fe.spaceDb, 'dB', `${fe.spaceDb.toFixed(2)} dB`, { symbol: 'SL', group: 'Feed and illumination', note: 'rim further from the focus than the vertex' }),
      item('edgeDb', 'Edge illumination', Number.isFinite(fe.edgeDb) ? fe.edgeDb : null, 'dB', Number.isFinite(fe.edgeDb) ? `${fe.edgeDb.toFixed(2)} dB` : '—', { symbol: 'EI', group: 'Feed and illumination', tone: fe.edgeDb > -6 || fe.edgeDb < -20 ? 'warn' : '' }),
      item('etaIll', 'Illumination efficiency', fe.taper, '', pct(fe.taper), { symbol: 'η_t', group: 'Feed and illumination' }),
      item('etaSpill', 'Spillover efficiency', fe.spill, '', pct(fe.spill), { symbol: 'η_s', group: 'Feed and illumination' }),
      item('etaAp', 'Aperture efficiency', fe.ap, '', pct(fe.ap), { symbol: 'η_ap', group: 'Feed and illumination', note: 'illumination × spillover' }),
    );
  results.push(
    item('etaRuze', 'Surface (Ruze)', etaR, '', `${pct(etaR)} (${dbOf(etaR)})`, { symbol: 'η_r', group: 'Losses' }),
    item('etaOther', 'Other losses', etaO, '', `${pct(etaO)} (${dbOf(etaO)})`, { symbol: 'η_o', group: 'Losses' }),
    item('lambda', 'Wavelength', lam, 'm', si(lam, 'm', 4), { symbol: 'λ', group: 'Geometry' }),
    item('focal', 'Focal length', F, 'm', si(F, 'm', 4), { symbol: 'F', group: 'Geometry' }),
    item('depth', 'Depth', dep, 'm', si(dep, 'm', 4), { symbol: 'c', group: 'Geometry', note: 'vertex to rim plane' }),
    item('theta0', 'Rim angle at the feed', th0 * DEG, '°', `±${(th0 * DEG).toFixed(2)}° (${(2 * th0 * DEG).toFixed(1)}° subtended)`, { symbol: 'θ₀', group: 'Geometry' }),
    item('aeff', 'Effective area', (G * lam * lam) / (4 * Math.PI), 'm²', `${si((G * lam * lam) / (4 * Math.PI), 'm²', 4)}`, { symbol: 'A_e', group: 'Geometry' }),
    item('farField', 'Far-field distance', ff, 'm', si(ff, 'm', 4), { symbol: '2D²/λ', group: 'Geometry' }),
  );
  if (bp && bp.slDb != null) results.push(item('sidelobe', 'First sidelobe', bp.slDb, 'dB', `${bp.slDb.toFixed(1)} dB`, { symbol: 'SLL', group: 'Pattern', note: 'aperture theory, no blockage' }));
  if (bp && bp.uNull != null) {
    const x = (bp.uNull * lam) / (Math.PI * s.diam);
    if (x < 1) results.push(item('fnbw', 'Beamwidth to first minimum', 2 * Math.asin(x) * DEG, '°', `${(2 * Math.asin(x) * DEG).toPrecision(4)}°`, { symbol: 'θ_FN', group: 'Pattern' }));
  }

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results,
    graphs: graphs(s, n, fe != null, lam, uOf, etaR * etaO),
    tables: [],
    warnings,
    notes,
    summary: `D = ${si(s.diam, 'm', 4)} (${Dl.toFixed(1)}λ) at ${si(s.f, 'Hz', 4)} · ${s.gain.toFixed(1)} dBi · ${s.hpbw.toPrecision(3)}° · η ${pct(etaT)}`,
    details: { n: fe ? n : null, th0, fe, etaAp, etaR, etaO, etaT, u3: uOf, F, depth: dep, Dl, sidelobe: bp?.slDb ?? null },
  };
}

function graphs(s: DishState, n: number, feed: boolean, lam: number, u3: number | null, etaLoss: number): GraphSpec[] {
  const out: GraphSpec[] = [];
  if (feed) {
    // efficiencies vs the feed taper at this f/D
    const tapers = Array.from({ length: 81 }, (_, i) => -30 + (i * 29.75) / 80);
    const rows = tapers.map((t) => feedEfficiency(exponentForTaper(t, s.fd) ?? 0, s.fd));
    const ft = feedEfficiency(n, s.fd).feedTaperDb;
    out.push({
      id: 'efficiency',
      title: 'Efficiency vs feed taper',
      subtitle: `f/D = ${s.fd} · rim at ±${((theta0(s.fd) * 180) / Math.PI).toFixed(1)}°`,
      x: { label: 'Feed taper at rim', unit: 'dB' },
      y: [{ id: 'e', label: 'Efficiency', unit: '%', min: 0, max: 100 }],
      series: [
        { label: 'Aperture (η_ap)', x: tapers, y: rows.map((r) => r.ap * 100), axis: 'e', width: 2.4 },
        { label: 'Illumination', x: tapers, y: rows.map((r) => r.taper * 100), axis: 'e', color: '#c47b17', width: 1.6, dash: [5, 3] },
        { label: 'Spillover', x: tapers, y: rows.map((r) => r.spill * 100), axis: 'e', color: '#4f8a8b', width: 1.6, dash: [2, 3] },
      ],
      vlines: Number.isFinite(ft) && ft >= -30 ? [{ value: ft, label: `${ft.toFixed(1).replace('-', '−')} dB` }] : [],
      legend: 'below',
    });
  }
  // gain vs diameter at this frequency
  const Ds = Array.from({ length: 100 }, (_, i) => s.diam * 0.2 * 25 ** (i / 99));
  const etaAp = feed ? feedEfficiency(n, s.fd).ap : s.eff / 100;
  out.push({
    id: 'gain-vs-d',
    title: 'Gain vs diameter',
    subtitle: `${si(s.f, 'Hz', 4)} · η = ${(etaAp * etaLoss * 100).toFixed(1)} %`,
    x: { label: 'Diameter', unit: 'm', log: true },
    y: [{ id: 'g', label: 'Gain', unit: 'dBi' }],
    series: [
      { label: 'Gain', x: Ds, y: Ds.map((d) => 10 * Math.log10(etaAp * etaLoss * ((Math.PI * d) / lam) ** 2)), axis: 'g', width: 2.2 },
      { label: '100 % aperture', x: Ds, y: Ds.map((d) => 10 * Math.log10(((Math.PI * d) / lam) ** 2)), axis: 'g', color: '#9a8f7a', width: 1.2, dash: [4, 3] },
    ],
    markers: [{ x: s.diam, y: s.gain, axis: 'g', label: `${s.gain.toFixed(1)} dBi` }],
  });
  if (feed && u3 != null) {
    const P = patternFactory(n, s.fd);
    const umax = Math.min(14, (Math.PI * s.diam) / lam);
    const thMax = Math.asin(Math.min(umax / ((Math.PI * s.diam) / lam), 1)) * (180 / Math.PI);
    const th = Array.from({ length: 121 }, (_, i) => (thMax * i) / 120);
    const k = (Math.PI * s.diam) / lam;
    out.push({
      id: 'pattern',
      title: 'Radiation pattern (aperture theory)',
      subtitle: `cos^${n.toFixed(2)} feed, f/D = ${s.fd}, no blockage`,
      x: { label: 'Angle off axis', unit: '°' },
      y: [{ id: 'p', label: 'Relative power', unit: 'dB', min: -50, max: 0 }],
      series: [
        { label: 'Dish', x: th, y: th.map((t) => Math.max(20 * Math.log10(Math.abs(P(k * Math.sin((t * Math.PI) / 180))) + 1e-12), -50)), axis: 'p', width: 2.2 },
        { label: 'Uniform aperture', x: th, y: th.map((t) => Math.max(20 * Math.log10(Math.abs(uniform(k * Math.sin((t * Math.PI) / 180))) + 1e-12), -50)), axis: 'p', color: '#9a8f7a', width: 1.2, dash: [4, 3] },
      ],
      hlines: [{ value: -3.0103, label: '−3 dB', axis: 'p', color: '#9a8f7a', dash: [2, 3] }],
      vlines: [{ value: s.hpbw / 2, label: `θ_HP/2 = ${(s.hpbw / 2).toPrecision(3)}°` }],
      legend: 'below',
    });
  }
  return out;
}

/** 2 J₁(u)/u of a uniform circular aperture, via J₁ = −J₀′ from the same series as the model (small helper). */
function uniform(u: number): number {
  if (u < 1e-6) return 1;
  // J1 by the trapezoid rule on (1/π)∫₀^π cos(τ − u sin τ) dτ
  const N = 32;
  let s = 0.5 * (Math.cos(0) + Math.cos(Math.PI - u * Math.sin(Math.PI)));
  for (let i = 1; i < N; i++) {
    const t = (Math.PI * i) / N;
    s += Math.cos(t - u * Math.sin(t));
  }
  return (2 * (s / N)) / u;
}

export const def: CalcDef<DishState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Prime-focus paraboloid: G = η_ap η_Ruze η_other (πD/λ)². Feed mode: cosⁿ feed at the focus (Balanis, Antenna Theory §15.4.1): spillover 1 − cos^(n+1)θ₀, aperture efficiency cot²(θ₀/2)|∫√G_f tan(θ′/2)dθ′|², edge illumination = feed taper + space loss 20 log((1+cos θ₀)/2); beamwidth and sidelobe from the scalar radiation integral of the aperture field (Silver 1949). Ruze (1966) surface loss exp(−(4πε/λ)²). Entered mode: HPBW = k λ/D. Diameter for a target gain or beamwidth by the exact inverse.',
  fields,
  defaults,
  // Harness notes (§12.3): "error-after-edit" flags at the typed extremes (1 MHz on a 1.2 m dish, 1 THz with a 0.5 mm
  // surface, f/D = 0.25 with a rim taper) are the user's own numbers and say why; "115360 mil" after choosing mil for a
  // 3 m dish is the unit the user picked (mil has no larger prefix).
  solve: {
    default: 'gain',
    analysis: 'gain',
    options: [
      { key: 'gain', label: 'Gain and beamwidth of a given dish (analysis)' },
      { key: 'diam', label: 'Diameter for a target gain' },
      { key: 'diamBw', label: 'Diameter for a target beamwidth' },
    ],
  },
  compute,
  examples: [
    { id: 'ku-1m2', label: 'Ku-band 1.2 m dish, f/D 0.4, −10 dB feed taper', state: defaults() },
    { id: 'ku-tv', label: '60 cm TV dish at 11.7 GHz, 65 % entered, k = 70°', state: { ...defaults(), solveFor: 'gain', effMode: 'entered', eff: 65, kbw: 70, diam: 0.6, f: 11.7e9, fd: 0.6, eps: 0.3e-3, lossDb: 0 } },
    { id: 'c-band-3m', label: 'C-band 3 m earth station: diameter for 40 dBi at 4 GHz', state: { ...defaults(), solveFor: 'diam', gain: 40, f: 4e9, fd: 0.35, feedSpec: 'taper', feedTaper: -11, eps: 1e-3, lossDb: 0.7 } },
    { id: 'dsn-70m', label: '70 m dish at 8.42 GHz, 0.9 mm rms surface (Ruze), prime-focus model', state: { ...defaults(), solveFor: 'gain', diam: 70, f: 8.42e9, fd: 0.33, feedSpec: 'n', n: 4, eps: 0.9e-3, lossDb: 1 } },
    { id: 'beam-2deg', label: 'Diameter for a 2° beam at 10 GHz (cos² feed)', state: { ...defaults(), solveFor: 'diamBw', hpbw: 2, f: 10e9, fd: 0.45, feedSpec: 'n', n: 2, eps: 0.5e-3 } },
    { id: 'overlit', label: 'Over-illuminated: −3 dB feed taper (spillover warning)', state: { ...defaults(), feedSpec: 'taper', feedTaper: -3 } },
  ],
};
