/** Balun and impedance transformer — calculator definition (inputs, report). DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ, U_IND, U_LEN, withDefault } from '@/core/unitsets';
import { type Cx, abs } from '../wilkinson-power-divider/network';
import {
  C0,
  type Profile,
  type TlType,
  cascadeGamma,
  chebSec,
  coax41Zin,
  designBandwidth,
  gammaOf,
  mismatchLossDb,
  nominalRatio,
  optimumZc,
  sections,
  sleeveZ,
  stubZ,
  tlZin,
  woundZin,
} from './model';

const ID = 'rf/balun-transformer';

export type BalunType = 'qw' | TlType | 'coax41' | 'sleeve' | 'wound';

export interface BalunState {
  type: BalunType;
  zs: number;
  zl: number;
  f0: number;
  f0Unit: string;
  rl: number;
  vf: number;
  nSec: number;
  profile: Profile;
  zc: number;
  len: number;
  lenUnit: string;
  lw: number;
  lwUnit: string;
  dOut: number;
  dOutUnit: string;
  dIn: number;
  dInUnit: string;
  erSl: number;
  zcmMin: number;
  np: number;
  lp: number;
  lpUnit: string;
}

export const defaults = (): BalunState => ({
  type: 'r14',
  zs: 50,
  zl: 200,
  f0: 14.2e6,
  f0Unit: 'MHz',
  rl: 20,
  vf: 0.7,
  nSec: 1,
  profile: 'binomial',
  zc: 0,
  len: 0.5,
  lenUnit: 'm',
  lw: 10e-6,
  lwUnit: 'µH',
  dOut: 25e-3,
  dOutUnit: 'mm',
  dIn: 10.3e-3,
  dInUnit: 'mm',
  erSl: 1,
  zcmMin: 1000,
  np: 4,
  lp: 20e-6,
  lpUnit: 'µH',
});

const TYPE_LABEL: Record<BalunType, string> = {
  qw: 'λ/4 transformer (1–4 sections)',
  g11: 'Guanella 1:1 current balun',
  g14: 'Guanella 1:4 balun',
  r14: 'Ruthroff 1:4 (unun)',
  coax41: 'λ/2 coax 4:1 balun',
  sleeve: 'λ/4 sleeve (bazooka) balun',
  wound: 'Wound transformer',
};

const is = (...t: BalunType[]) => (_s: unknown, r: Record<string, any>) => t.includes(r.type);

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Transformation',
    fields: [
      { kind: 'select', key: 'type', label: 'Type', options: (Object.keys(TYPE_LABEL) as BalunType[]).map((k) => ({ value: k, label: TYPE_LABEL[k] })), structural: true, help: 'λ/4 transformer: a line section between two impedances (narrowband, any ratio). Guanella and Ruthroff: lines wound on a ferrite core, broadband 1:1 and 1:4. Coax λ/2 and sleeve: single-band baluns made of cable. Wound: a flux-coupled transformer, any ratio n².' },
      { kind: 'number', key: 'zs', symbol: 'Z_S', label: 'Source impedance', unit: 'Ω', min: 0.1, max: 1e5, limitNote: 'A transformer matches two positive resistances; the source side is usually the 50 Ω or 75 Ω cable.', help: 'The unbalanced (cable) side for the baluns; the generator side for the transformers.' },
      { kind: 'number', key: 'zl', symbol: 'Z_L', label: 'Load impedance', unit: 'Ω', min: 0.1, max: 1e5, limitNote: 'The load must be a positive resistance (an antenna’s feed resistance, an amplifier input).', help: 'The balanced side for the baluns. The 1:1 and 1:4 types are exact only at Z_L/Z_S = 1 and 4; other loads show their mismatch.' },
      { kind: 'number', key: 'f0', symbol: 'f₀', label: 'Frequency', units: U_FREQ, unitKey: 'f0Unit', min: 1e3, max: 1e11, limitNote: 'The design or operating frequency must be above 0.', help: 'Centre frequency of the λ/4, λ/2 and sleeve types; for the wound and transmission-line transformers the frequency the readouts are given at.' },
      { kind: 'number', key: 'rl', symbol: 'RL', label: 'Return-loss target', suffix: 'dB', visible: (_s, r) => r.type !== 'sleeve', min: 3, max: 60, limitNote: 'Below 3 dB return loss there is no match to speak of; above 60 dB no real transformer holds it over a band.', help: 'The band edges are where the return loss at the source falls below this. 20 dB = VSWR 1.22 = |Γ| 0.1.' },
    ],
  },
  {
    kind: 'section',
    title: 'Line',
    fields: [
      { kind: 'number', key: 'nSec', symbol: 'N', label: 'Sections', integer: true, visible: is('qw'), min: 1, max: 4, limitNote: 'The page designs one to four quarter-wave sections.' },
      { kind: 'select', key: 'profile', label: 'Response', visible: (_s, r) => r.type === 'qw' && r.nSec > 1, options: [{ value: 'binomial', label: 'Binomial (maximally flat)' }, { value: 'cheb', label: 'Chebyshev (equal ripple)' }], help: 'Binomial: flattest at f₀. Chebyshev: wider band for the same maximum reflection, the return-loss target.' },
      { kind: 'number', key: 'zc', symbol: 'Z_c', label: 'Line impedance', unit: 'Ω', zeroHint: 'optimum', visible: is('g11', 'g14', 'r14', 'coax41'), min: 0, max: 1000, limitNote: 'A line impedance is positive; 0 means the optimum value for the type.', help: 'The impedance of the line the transformer is wound with or built from. Leave 0 for the optimum: √(Z_S·Z_L) for Guanella, Z_L/2 for Ruthroff; the λ/2 balun works with any cable at f₀.' },
      { kind: 'number', key: 'len', symbol: 'ℓ', label: 'Line length', units: withDefault(U_LEN, 'm'), unitKey: 'lenUnit', visible: is('g11', 'g14', 'r14'), min: 1e-3, max: 100, limitNote: 'The wound line needs a length; the page accepts 1 mm to 100 m.', help: 'Length of each wound line (from end to end, not the core size). It sets the upper frequency limit.' },
      { kind: 'number', key: 'vf', symbol: 'VF', label: 'Velocity factor', visible: is('qw', 'g11', 'g14', 'r14', 'coax41'), min: 0.05, max: 1, limitNote: 'Waves on a line travel slower than in vacuum, so the velocity factor is between 0 and 1 (0.66 for solid-PE coax, about 0.8 for foam, 0.5–0.7 for enamelled bifilar wire).', help: 'v/c of the line: 1/√εeff. Solid PE coax 0.66, foam PE 0.78–0.85, PTFE 0.69.' },
      { kind: 'number', key: 'lw', symbol: 'L_w', label: 'Winding inductance', units: U_IND, unitKey: 'lwUnit', visible: is('g11', 'g14', 'r14'), min: 0, max: 1, limitNote: 'An inductance is positive; 0 means an ideal (infinite) choke.', help: 'Inductance of one winding on its core: A_L·N². It sets the low-frequency limit (Ruthroff) or the choking reactance (Guanella). 0 = ideal.' },
    ],
  },
  {
    kind: 'section',
    title: 'Sleeve',
    fields: [
      { kind: 'number', key: 'dOut', symbol: 'D', label: 'Sleeve inner diameter', units: withDefault(U_LEN, 'mm'), unitKey: 'dOutUnit', visible: is('sleeve'), min: 1e-4, max: 1, limitNote: 'The sleeve is a tube around the coax; enter its inside diameter.' },
      { kind: 'number', key: 'dIn', symbol: 'd', label: 'Coax outer diameter', units: withDefault(U_LEN, 'mm'), unitKey: 'dInUnit', visible: is('sleeve'), min: 1e-4, max: 1, limitNote: 'Enter the outside diameter of the coax shield (or jacket) the sleeve slides over.', help: 'Outside of the shield (or of the jacket, when the sleeve sits on it). RG-213: 10.3 mm jacket.' },
      { kind: 'number', key: 'erSl', symbol: 'εᵣ', label: 'Filling permittivity', visible: is('sleeve'), min: 1, max: 20, limitNote: 'The space between sleeve and coax is air (1) or a dielectric (higher).', help: 'Of the space between the sleeve and the coax: 1 for air. A jacket filling the gap slows the wave and shortens the sleeve.' },
      { kind: 'number', key: 'zcmMin', symbol: 'Z_cm,min', label: 'Choking target', unit: 'Ω', visible: is('sleeve'), min: 1, max: 1e6, limitNote: 'The common-mode impedance target must be positive.', help: 'The common-mode impedance the sleeve must present for the band to count, e.g. 10 × the antenna impedance. A shorted λ/4 stub is ideally infinite at f₀.' },
    ],
  },
  {
    kind: 'section',
    title: 'Windings',
    fields: [
      { kind: 'number', key: 'np', symbol: 'N_p', label: 'Primary turns', integer: true, visible: is('wound'), min: 1, max: 1000, limitNote: 'A winding has at least one turn.' },
      { kind: 'number', key: 'lp', symbol: 'L_p', label: 'Primary inductance', units: U_IND, unitKey: 'lpUnit', visible: is('wound'), min: 0, max: 10, limitNote: 'An inductance is positive; 0 means an ideal transformer.', help: 'Magnetising inductance of the primary (A_L·N_p²); it sets the low-frequency limit. 0 = ideal.' },
    ],
  },
];

const NAME: Record<string, string> = { zs: 'Source impedance', zl: 'Load impedance', f0: 'Frequency', rl: 'Return-loss target', vf: 'Velocity factor', nSec: 'Sections', zc: 'Line impedance', len: 'Line length', lw: 'Winding inductance', dOut: 'Sleeve inner diameter', dIn: 'Coax outer diameter', erSl: 'Filling permittivity', zcmMin: 'Choking target', np: 'Primary turns', lp: 'Primary inductance' };

const fmtL = (m: number) => si(m, 'm', 4);
const fmtZ = (z: Cx) => `${si(z.re, 'Ω', 4)} ${z.im < 0 ? '−' : '+'} j${si(Math.abs(z.im), 'Ω', 3)}`;
const rlOf = (g: Cx) => -20 * Math.log10(Math.max(abs(g), 1e-10));

export function compute(st: BalunState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

/**
 * Band [lo, hi] around f₀ where ok(f) holds: start at f₀ itself and walk outwards in ln f with a step that
 * starts tiny (so a band only a few ppm wide is still found) and doubles up to 1 %, then bisect each edge.
 * When ok(f₀) fails, the widest run on a 400-point log grid is reported instead.
 */
function bandLog(ok: (f: number) => boolean, f0: number, lo: number, hi: number): { lo: number; hi: number; openLo: boolean; openHi: boolean } | null {
  const refine = (inside: number, outside: number) => {
    let x = Math.log(inside);
    let y = Math.log(outside);
    for (let i = 0; i < 50; i++) {
      const m = (x + y) / 2;
      if (ok(Math.exp(m))) x = m;
      else y = m;
    }
    return Math.exp((x + y) / 2);
  };
  if (ok(f0)) {
    const edge = (dir: 1 | -1, lim: number): { f: number; open: boolean } => {
      const lnLim = Math.log(lim);
      let last = Math.log(f0);
      let step = 1e-7;
      for (;;) {
        const nx = last + dir * step;
        if (dir > 0 ? nx >= lnLim : nx <= lnLim) return ok(lim) ? { f: lim, open: true } : { f: refine(Math.exp(last), lim), open: false };
        if (!ok(Math.exp(nx))) return { f: refine(Math.exp(last), Math.exp(nx)), open: false };
        last = nx;
        step = Math.min(step * 2, 0.01);
      }
    };
    const l = edge(-1, lo);
    const h = edge(1, hi);
    return { lo: l.f, hi: h.f, openLo: l.open, openHi: h.open };
  }
  const n = 400;
  const fs = Array.from({ length: n + 1 }, (_, i) => lo * (hi / lo) ** (i / n));
  const v = fs.map(ok);
  const runs: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    if (!v[i]) continue;
    let j = i;
    while (j < n && v[j + 1]) j++;
    runs.push([i, j]);
    i = j;
  }
  if (!runs.length) return null;
  const [a, b] = runs.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p));
  return { lo: a > 0 ? refine(fs[a], fs[a - 1]) : fs[0], hi: b < n ? refine(fs[b], fs[b + 1]) : fs[n], openLo: a === 0, openHi: b === n };
}

function bandText(b: { lo: number; hi: number; openLo: boolean; openHi: boolean } | null): string {
  if (!b) return 'not met';
  return `${b.openLo ? '≤ ' : ''}${si(b.lo, 'Hz', 4)} – ${b.openHi ? '≥ ' : ''}${si(b.hi, 'Hz', 4)}`;
}

function run(s: BalunState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof BalunState)[]) {
    const v = s[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`, 'The input boxes refuse such values; this happens only through the AI API or a damaged saved calculation. Enter a real value.']);
  }
  switch (s.type) {
    case 'qw':
      return quarterWave(s);
    case 'g11':
    case 'g14':
    case 'r14':
      return tlTransformer(s, s.type);
    case 'coax41':
      return coaxBalun(s);
    case 'sleeve':
      return sleeve(s);
    case 'wound':
      return wound(s);
  }
  throw new InputError('Unknown transformer type.', ['Pick one of the types in the list.']);
}

const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });

function report(results: ResultItem[], graphs: GraphSpec[], warnings: string[], notes: string[], summary: string, details: Record<string, unknown>, tables: TableSpec[] = []): CalcReport {
  return { calc: ID, ok: true, results, graphs, tables, warnings, notes, summary, details };
}

/** Return-loss / mismatch-loss graph at the source port. */
function rlGraph(f0: number, fs: number[], gam: (f: number) => Cx, rl: number, log: boolean, title = 'Return loss vs frequency'): GraphSpec {
  const g = fs.map(gam);
  return {
    id: 'rl',
    title,
    x: { label: 'Frequency', unit: 'Hz', log },
    y: [
      { id: 'rl', label: 'Return loss', unit: 'dB', min: 0, max: 60 },
      { id: 'il', label: 'Mismatch loss', unit: 'dB', side: 'right', min: 0, max: 10 },
    ],
    series: [
      { label: 'Return loss', x: fs, y: g.map((x) => Math.min(rlOf(x), 80)), axis: 'rl', width: 2.4 },
      { label: 'Mismatch loss', x: fs, y: g.map((x) => Math.min(mismatchLossDb(x), 12)), axis: 'il', width: 1.6, color: '#c47b17', dash: [5, 3] },
    ],
    hlines: [{ value: rl, label: `RL = ${rl} dB`, axis: 'rl', color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: f0, label: `f₀ = ${si(f0, 'Hz')}`, color: '#9a8f7a', dash: [3, 3] }],
    legend: 'below',
  };
}

function linspace(a: number, b: number, n: number) {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}
function logspace(a: number, b: number, n: number) {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

// ── λ/4 transformer ───────────────────────────────────────────────────────────────────────────────
function quarterWave(s: BalunState): CalcReport {
  const warnings: string[] = [];
  const notes: string[] = [];
  const gm = 10 ** (-s.rl / 20);
  const direct = Math.abs((s.zl - s.zs) / (s.zl + s.zs));
  let profile: Profile = s.profile;
  const n = s.nSec;
  if (n > 1 && profile === 'cheb' && chebSec(s.zs, s.zl, n, gm) <= 1) {
    profile = 'binomial';
    warnings.push(`The return-loss target (${s.rl} dB) is looser than what a ${n}-section Chebyshev design can use for this step: the design falls back to binomial.`);
  }
  if (direct <= gm) warnings.push(`Without any transformer the mismatch is already within the target (|Γ| = ${direct.toFixed(3)}, return loss ${rlOf({ re: direct, im: 0 }).toFixed(1)} dB).`);
  const sec = sections(s.zs, s.zl, n, profile, gm);
  const qLen = (s.vf * C0) / (4 * s.f0);
  const bwDesign = designBandwidth(s.zs, s.zl, n, profile, gm);
  const okAt = (x: number) => abs(cascadeGamma(s.zs, s.zl, sec.z, x)) <= gm;
  // the response is symmetric about f₀ in θ: scan up from f₀ to find the upper edge
  let hi = 1;
  let open = false;
  if (okAt(1)) {
    const step = 0.002;
    let x = 1;
    while (x + step < 1.999 && okAt(x + step)) x += step;
    if (x + step >= 1.999) open = true;
    let a = x;
    let b = x + step;
    for (let i = 0; i < 40 && !open; i++) {
      const m = (a + b) / 2;
      if (okAt(m)) a = m;
      else b = m;
    }
    hi = open ? 2 : (a + b) / 2;
  }
  const bwExact = okAt(1) ? 2 * (hi - 1) : 0;
  const gMax = (() => {
    if (!okAt(1)) return NaN;
    let m = 0;
    for (let x = 2 - hi; x <= hi; x += (hi - (2 - hi)) / 200 || 1) m = Math.max(m, abs(cascadeGamma(s.zs, s.zl, sec.z, x)));
    return m;
  })();
  if (sec.z.some((z) => z > 200 || z < 10)) warnings.push(`A section impedance (${sec.z.map((z) => si(z, 'Ω', 3)).join(', ')}) is outside the roughly 10–200 Ω that coax and printed lines offer.`);
  const results: ResultItem[] = sec.z.map((z, i) => item(`z${i + 1}`, n === 1 ? 'Section impedance' : `Section ${i + 1} impedance`, z, 'Ω', si(z, 'Ω', 4), { symbol: n === 1 ? 'Z₁ = √(Z_S Z_L)' : `Z_${i + 1}`, primary: i < 3 || n === 1, solved: false, note: i === 0 ? 'next to the source' : i === n - 1 ? 'next to the load' : '' }));
  results.push(
    item('qLen', 'Section length λ/4', qLen, 'm', fmtL(qLen), { symbol: 'ℓ', primary: true, note: `VF ${s.vf} at ${si(s.f0, 'Hz')}` }),
    item('bw', `Bandwidth, RL ≥ ${s.rl} dB`, bwExact * s.f0, 'Hz', okAt(1) ? (open ? 'whole span 0–2f₀' : `${si(bwExact * s.f0, 'Hz', 3)} (${(bwExact * 100).toFixed(1)} %)`) : 'not met', { symbol: 'BW', primary: true, note: 'exact response' }),
    item('bwDesign', 'Design bandwidth (formula)', bwDesign == null ? null : bwDesign * s.f0, 'Hz', bwDesign == null ? '—' : `${(bwDesign * 100).toFixed(1)} %`, { group: 'Band', note: n === 1 ? 'Pozar, TEM λ/4' : profile === 'binomial' ? 'Pozar, binomial' : 'Pozar, Chebyshev' }),
    item('gMax', 'Largest |Γ| in the band', Number.isFinite(gMax) ? gMax : null, '', Number.isFinite(gMax) ? gMax.toFixed(4) : '—', { group: 'Band', note: `target ${gm.toFixed(4)}` }),
    item('direct', 'Without transformer', rlOf({ re: direct, im: 0 }), 'dB', `${rlOf({ re: direct, im: 0 }).toFixed(2)} dB return loss`, { group: 'Band' }),
    item('totalLen', 'Total length', n * qLen, 'm', fmtL(n * qLen), { group: 'Band' }),
  );
  if (n > 1) notes.push('Section impedances use the small-reflection (logarithmic) design formulas of Pozar §5.6–5.7; the response and band edges shown are the exact cascade of those lines.');
  notes.push('Lossless lines, each exactly λ/4 at f₀; junction discontinuities between sections are not modelled.');
  const fs = linspace(0.02 * s.f0, 1.98 * s.f0, 300);
  const g = rlGraph(s.f0, fs, (f) => cascadeGamma(s.zs, s.zl, sec.z, f / s.f0), s.rl, false);
  const tbl: TableSpec = {
    id: 'sections',
    title: 'Sections',
    columns: [{ key: 'n', label: 'Section', align: 'left' }, { key: 'z', label: 'Z', unit: 'Ω' }, { key: 'len', label: 'Length', unit: 'm' }],
    rows: sec.z.map((z, i) => ({ n: i + 1, z, len: qLen })),
    display: sec.z.map((z, i) => ({ n: String(i + 1), z: si(z, 'Ω', 5), len: fmtL(qLen) })),
    note: 'Section 1 is next to the source.',
  };
  return report(results, [g], warnings, notes, `${n}-section ${n === 1 ? 'λ/4' : profile === 'binomial' ? 'binomial' : 'Chebyshev'} transformer · ${si(s.zs, 'Ω', 4)} → ${si(s.zl, 'Ω', 4)} at ${si(s.f0, 'Hz')}`, { sections: sec.z, profile, secM: sec.secM, qLen, bwDesign, bwExact }, [tbl]);
}

// ── Guanella / Ruthroff ───────────────────────────────────────────────────────────────────────────
function tlTransformer(s: BalunState, t: TlType): CalcReport {
  const warnings: string[] = [];
  const notes: string[] = [];
  const zopt = optimumZc(t, s.zs, s.zl);
  const zc = s.zc > 0 ? s.zc : zopt;
  const ratio = nominalRatio(t);
  const beta = (f: number) => (2 * Math.PI * f) / (s.vf * C0);
  const lw = t === 'r14' ? s.lw : 0;
  const zin = (f: number) => tlZin(t, zc, beta(f) * s.len, s.zl, 2 * Math.PI * f, lw);
  const gam = (f: number) => gammaOf(zin(f), s.zs);
  const z0 = zin(s.f0);
  const g0 = gammaOf(z0, s.zs);
  const gm = 10 ** (-s.rl / 20);
  const lambda = (s.vf * C0) / s.f0;
  const band = bandLog((f) => abs(gam(f)) <= gm, s.f0, s.f0 / 1e4, s.f0 * 1e3);
  const actRatio = s.zl / s.zs;
  if (Math.abs(actRatio / ratio - 1) > 0.05) warnings.push(`Z_L/Z_S = ${actRatio.toPrecision(3)}, but this transformer is fixed at 1:${ratio}: the source sees ${si(s.zl / ratio, 'Ω', 4)} at low frequency. Use the λ/4 or wound type for other ratios.`);
  if (s.zc > 0 && Math.abs(s.zc / zopt - 1) > 0.1) warnings.push(`The line (${si(s.zc, 'Ω', 4)}) is not the optimum ${si(zopt, 'Ω', 4)}: the match degrades as the line gets electrically long. Keep ℓ short or use a ${si(zopt, 'Ω', 3)} line.`);
  if (s.len / lambda > 0.125) warnings.push(`The line is ${(s.len / lambda).toFixed(2)} λ long at ${si(s.f0, 'Hz')}; above about λ/8 the windings’ own capacitance and the core’s loss (not modelled) dominate. Shorten the line for this frequency.`);
  const xw = 2 * Math.PI * s.f0 * s.lw;
  const results: ResultItem[] = [
    item('zopt', 'Optimum line impedance', zopt, 'Ω', si(zopt, 'Ω', 4), { symbol: 'Z_c,opt', primary: true, note: t === 'r14' ? 'Z_L/2' : '√(Z_S·Z_L)' }),
    item('zin', `Input impedance at ${si(s.f0, 'Hz')}`, abs(z0), 'Ω', fmtZ(z0), { symbol: 'Z_in', primary: true, note: `RL ${Math.min(rlOf(g0), 99).toFixed(1)} dB` }),
    item('bandLo', `Lowest frequency, RL ≥ ${s.rl} dB`, band && !band.openLo ? band.lo : null, 'Hz', band ? (band.openLo ? 'no low limit (ideal choke)' : si(band.lo, 'Hz', 4)) : 'not met', { symbol: 'f_L', primary: true }),
    item('bandHi', `Highest frequency, RL ≥ ${s.rl} dB`, band && !band.openHi ? band.hi : null, 'Hz', band ? (band.openHi ? `beyond ${si(band.hi, 'Hz', 3)}` : si(band.hi, 'Hz', 4)) : 'not met', { symbol: 'f_H', primary: true }),
    item('zcUsed', 'Line impedance used', zc, 'Ω', si(zc, 'Ω', 4), { group: 'Line', note: s.zc > 0 ? 'entered' : 'optimum' }),
    item('elen', 'Electrical length at f₀', (360 * s.len) / lambda, '°', `${((360 * s.len) / lambda).toFixed(1)}° (${(s.len / lambda).toFixed(3)} λ)`, { symbol: 'βℓ', group: 'Line' }),
    item('ratio', 'Impedance ratio', ratio, '', `1:${ratio}`, { group: 'Line', note: `entered Z_L/Z_S = ${actRatio.toPrecision(4)}` }),
  ];
  if (s.lw > 0) {
    results.push(item('xw', 'Winding reactance at f₀', xw, 'Ω', si(xw, 'Ω', 4), { symbol: 'X_w', group: 'Winding', note: t === 'r14' ? 'shunts the input' : `${(xw / s.zl).toPrecision(3)} × Z_L` }));
    if (t === 'r14') {
      const fc = (s.zs * (s.zl / 4)) / (s.zs + s.zl / 4) / (2 * Math.PI * s.lw);
      results.push(item('fc', 'Low-frequency corner', fc, 'Hz', si(fc, 'Hz', 4), { symbol: 'f_c', group: 'Winding', note: '(Z_S ‖ Z_L/4)/(2π L_w)' }));
    } else notes.push('Guanella: with a floating, balanced load the windings carry only the line (differential) current, so the match does not depend on L_w; the winding reactance is the common-mode choking impedance that keeps the outer conductor’s current small when the load is not perfectly balanced.');
  } else notes.push('L_w = 0: ideal choke, no low-frequency limit modelled.');
  notes.push('Ideal transmission line (no loss), ideal core; the high-frequency limit shown comes only from the line length and its impedance. Winding capacitance, core loss and the connecting leads lower it in practice.');
  const fs = logspace(s.f0 / 1000, s.f0 * 30, 300);
  return report(results, [rlGraph(s.f0, fs, gam, s.rl, true)], warnings, notes, `${TYPE_LABEL[t]} · ${si(s.zs, 'Ω', 4)} → ${si(s.zl, 'Ω', 4)} · line ${si(zc, 'Ω', 4)}, ${fmtL(s.len)}`, { zopt, zc, band, zin: z0 });
}

// ── λ/2 coax balun ───────────────────────────────────────────────────────────────────────────────
function coaxBalun(s: BalunState): CalcReport {
  const warnings: string[] = [];
  const zc = s.zc > 0 ? s.zc : s.zs;
  const lambda = (s.vf * C0) / s.f0;
  const len = lambda / 2;
  const th = (f: number) => (Math.PI * f) / s.f0;
  const gam = (f: number) => gammaOf(coax41Zin(zc, th(f), s.zl), s.zs);
  const z0 = coax41Zin(zc, Math.PI, s.zl);
  const gm = 10 ** (-s.rl / 20);
  const band = bandLog((f) => abs(gam(f)) <= gm, s.f0, s.f0 * 0.02, s.f0 * 1.98);
  if (Math.abs(s.zl / s.zs / 4 - 1) > 0.05) warnings.push(`Z_L/Z_S = ${(s.zl / s.zs).toPrecision(3)}: the λ/2 balun always divides the balanced load by 4, so the source sees ${si(s.zl / 4, 'Ω', 4)}.`);
  const results: ResultItem[] = [
    item('loopLen', 'Loop length λ/2', len, 'm', fmtL(len), { symbol: 'ℓ', primary: true, note: `VF ${s.vf} at ${si(s.f0, 'Hz')}` }),
    item('zin', 'Input impedance at f₀', abs(z0), 'Ω', fmtZ(z0), { symbol: 'Z_in', primary: true, note: 'Z_L/4' }),
    item('zlOpt', 'Matching balanced load', 4 * s.zs, 'Ω', si(4 * s.zs, 'Ω', 4), { symbol: '4 Z_S', primary: true }),
    item('bw', `Bandwidth, RL ≥ ${s.rl} dB`, band ? band.hi - band.lo : 0, 'Hz', band ? bandText(band) : 'not met', { symbol: 'BW', primary: true, note: band ? `${(((band.hi - band.lo) / s.f0) * 100).toFixed(1)} % of f₀` : '' }),
    item('freeLen', 'Free-space half wave', C0 / (2 * s.f0), 'm', fmtL(C0 / (2 * s.f0)), { group: 'Loop' }),
    item('zcUsed', 'Loop cable impedance', zc, 'Ω', si(zc, 'Ω', 4), { group: 'Loop', note: s.zc > 0 ? 'entered' : 'same as the feed cable' }),
  ];
  const notes = ['Both shields are bonded together at the balanced terminals; the loop’s length is measured between the shield bonds. The cable impedance does not matter at f₀ but sets how fast the match degrades away from it.', 'Ideal lossless cable; the balun is single-band (narrowband) by nature.'];
  return report(results, [rlGraph(s.f0, linspace(0.3 * s.f0, 1.7 * s.f0, 281), gam, s.rl, false)], warnings, notes, `λ/2 coax balun · ${si(s.zs, 'Ω', 4)} unbalanced → ${si(s.zl, 'Ω', 4)} balanced at ${si(s.f0, 'Hz')}`, { len, zc, band, zin: z0 });
}

// ── sleeve balun ─────────────────────────────────────────────────────────────────────────────────
function sleeve(s: BalunState): CalcReport {
  if (!(s.dOut > s.dIn))
    throw new InputError(`The sleeve inner diameter (${si(s.dOut, 'm', 3)}) must be larger than the coax outer diameter (${si(s.dIn, 'm', 3)}).`, [
      'The sleeve is a tube slid over the coax and shorted to its shield at the far end. The gap between the two forms a short coaxial line, whose impedance grows with the ratio of the diameters:',
      { eq: 'Z_s = 60 Ω / √ε_r × ln(D / d)' },
      'With the sleeve no larger than the coax there is no gap and no stub. Enter a sleeve diameter about 2 to 3 times the coax diameter.',
    ]);
  const warnings: string[] = [];
  const zs = sleeveZ(s.dOut, s.dIn, s.erSl);
  const vfS = 1 / Math.sqrt(s.erSl);
  const len = (vfS * C0) / (4 * s.f0);
  const th = (f: number) => ((Math.PI / 2) * f) / s.f0;
  const zcm = (f: number) => abs(stubZ(zs, th(f)));
  const band = bandLog((f) => zcm(f) >= s.zcmMin, s.f0, s.f0 * 0.02, s.f0 * 1.98);
  if (s.dOut / s.dIn < 1.5) warnings.push(`D/d = ${(s.dOut / s.dIn).toFixed(2)}: a tight sleeve has a low stub impedance (${si(zs, 'Ω', 3)}) and a narrow choking band. A ratio of 2–4 is usual.`);
  if (s.dOut * s.f0 > 0.1 * C0) warnings.push('The sleeve diameter is more than a tenth of a wavelength: higher-order modes and radiation from the sleeve end make the stub model optimistic.');
  const results: ResultItem[] = [
    item('sleeveLen', 'Sleeve length λ/4', len, 'm', fmtL(len), { symbol: 'ℓ', primary: true, note: `velocity factor ${vfS.toPrecision(3)}` }),
    item('zStub', 'Stub impedance', zs, 'Ω', si(zs, 'Ω', 4), { symbol: 'Z_s', primary: true, note: `D/d = ${(s.dOut / s.dIn).toPrecision(3)}` }),
    item('bw', `Band with Z_cm ≥ ${si(s.zcmMin, 'Ω', 3)}`, band ? band.hi - band.lo : 0, 'Hz', band ? bandText(band) : 'not met', { symbol: 'BW', primary: true, note: band ? `${(((band.hi - band.lo) / s.f0) * 100).toFixed(1)} % of f₀` : '' }),
    item('zcm10', 'Choking impedance at ±10 %', zcm(1.1 * s.f0), 'Ω', `${si(zcm(0.9 * s.f0), 'Ω', 3)} / ${si(zcm(1.1 * s.f0), 'Ω', 3)}`, { group: 'Stub' }),
    item('freeLen', 'Free-space quarter wave', C0 / (4 * s.f0), 'm', fmtL(C0 / (4 * s.f0)), { group: 'Stub' }),
  ];
  const fs = linspace(0.3 * s.f0, 1.7 * s.f0, 281);
  const g: GraphSpec = {
    id: 'zcm',
    title: 'Common-mode impedance vs frequency',
    x: { label: 'Frequency', unit: 'Hz' },
    y: [{ id: 'z', label: 'Common-mode impedance', unit: 'Ω', log: true }],
    series: [{ label: 'Choking impedance', x: fs, y: fs.map((f) => Math.min(Math.max(zcm(f), 1e-3), 1e6)), width: 2.4 }],
    hlines: [{ value: s.zcmMin, label: `target ${si(s.zcmMin, 'Ω', 3)}`, color: '#8b1e1e', dash: [6, 4] }],
    vlines: [{ value: s.f0, label: `f₀ = ${si(s.f0, 'Hz')}`, color: '#9a8f7a', dash: [3, 3] }],
  };
  const notes = ['The sleeve is open at the feed-point end and shorted to the shield λ/4 back: the shorted stub presents a high impedance to current on the outside of the shield, which is the common-mode current that would otherwise radiate from the feed line.', 'Ideal lossless stub: in a real sleeve the peak impedance at f₀ is limited by conductor loss to a few kilohms or more, not infinity. 1:1 only — the sleeve does not transform the impedance.'];
  return report(results, [g], warnings, notes, `λ/4 sleeve balun at ${si(s.f0, 'Hz')} · Z_s ${si(zs, 'Ω', 3)}`, { len, zs, band });
}

// ── wound transformer ────────────────────────────────────────────────────────────────────────────
function wound(s: BalunState): CalcReport {
  const warnings: string[] = [];
  const n = Math.sqrt(s.zl / s.zs);
  const nsExact = n * s.np;
  const ns = Math.max(1, Math.round(nsExact));
  const nAct = ns / s.np;
  const gam = (f: number) => gammaOf(woundZin(nAct, s.zl, 2 * Math.PI * f, s.lp), s.zs);
  const gm = 10 ** (-s.rl / 20);
  const rRef = s.zl / (nAct * nAct);
  const fc = s.lp > 0 ? (s.zs * rRef) / (s.zs + rRef) / (2 * Math.PI * s.lp) : 0;
  const band = bandLog((f) => abs(gam(f)) <= gm, s.f0, s.f0 / 1e4, s.f0 * 1e3);
  if (Math.abs(nAct / n - 1) > 0.02) warnings.push(`${s.np} primary turns give ${nsExact.toFixed(2)} secondary turns; rounded to ${ns}, the ratio is ${(nAct * nAct).toPrecision(4)} instead of ${(n * n).toPrecision(4)} (return loss ${Math.min(rlOf(gammaOf({ re: rRef, im: 0 }, s.zs)), 99).toFixed(1)} dB at mid-band). Use more turns for a closer ratio.`);
  const results: ResultItem[] = [
    item('n', 'Turns ratio N_s/N_p', n, '', `1 : ${n.toPrecision(4)}`, { symbol: 'n = √(Z_L/Z_S)', primary: true, note: `impedance ratio 1 : ${(n * n).toPrecision(4)}` }),
    item('ns', 'Secondary turns', ns, '', String(ns), { symbol: 'N_s', primary: true, note: `exact ${nsExact.toFixed(3)}` }),
    item('fc', 'Low-frequency corner', fc || null, 'Hz', fc ? si(fc, 'Hz', 4) : '— (ideal, L_p = 0)', { symbol: 'f_c', primary: true, note: '(Z_S ‖ Z_L/n²)/(2π L_p)' }),
    item('bandLo', `Lowest frequency, RL ≥ ${s.rl} dB`, band && !band.openLo ? band.lo : null, 'Hz', band ? (band.openLo ? 'no low limit' : si(band.lo, 'Hz', 4)) : 'not met', { symbol: 'f_L', primary: true }),
    item('rRef', 'Load seen at the primary', rRef, 'Ω', si(rRef, 'Ω', 4), { group: 'Windings', note: `with ${s.np}:${ns} turns` }),
    item('xp', 'Primary reactance at f₀', 2 * Math.PI * s.f0 * s.lp, 'Ω', si(2 * Math.PI * s.f0 * s.lp, 'Ω', 4), { group: 'Windings', note: 'should be several times Z_S' }),
  ];
  const notes = ['Ideal coupling with the magnetising inductance across the primary: the low-frequency roll-off is exact for that circuit. Leakage inductance, winding capacitance and core loss set the high-frequency limit and are not modelled.'];
  const fs = logspace(s.f0 / 1000, s.f0 * 30, 300);
  return report(results, [rlGraph(s.f0, fs, gam, s.rl, true)], warnings, notes, `Wound transformer ${s.np}:${ns} · ${si(s.zs, 'Ω', 4)} → ${si(s.zl, 'Ω', 4)}`, { n, ns, nAct, fc, band });
}

export const def: CalcDef<BalunState> = {
  id: ID,
  version: '0.1.0',
  method: 'Pozar, Microwave Engineering 4e §5.5–5.7 (quarter-wave, binomial and Chebyshev transformers); Guanella (1944) and Ruthroff (1959) transmission-line transformers solved exactly from the line equations with ideal chokes and the winding inductance; λ/2 coax and λ/4 sleeve baluns (Stutzman & Thiele; Balanis §9.7) as exact ideal-line circuits; wound transformer n = √(Z_L/Z_S) with its magnetising-inductance roll-off.',
  fields,
  defaults,
  compute,
  examples: [
    { id: 'default', label: 'Ruthroff 1:4, 50 → 200 Ω, 0.5 m of 100 Ω line (HF)', state: defaults() },
    { id: 'guanella-coax', label: 'Guanella 1:4 balun wound with 50 Ω coax (not the optimum 100 Ω)', state: { ...defaults(), type: 'g14', zs: 50, zl: 200, zc: 50, len: 1, vf: 0.66, lw: 20e-6 } },
    { id: 'pozar-binomial', label: 'Pozar ex. 5.6: 3-section binomial, 50 → 100 Ω, Γm 0.05', state: { ...defaults(), type: 'qw', zs: 50, zl: 100, f0: 1e9, f0Unit: 'GHz', rl: -20 * Math.log10(0.05), nSec: 3, profile: 'binomial', vf: 1 } },
    { id: 'pozar-cheb', label: 'Pozar ex. 5.7: 3-section Chebyshev, 50 → 100 Ω, Γm 0.05', state: { ...defaults(), type: 'qw', zs: 50, zl: 100, f0: 1e9, f0Unit: 'GHz', rl: -20 * Math.log10(0.05), nSec: 3, profile: 'cheb', vf: 1 } },
    { id: 'coax-uhf', label: 'λ/2 coax balun: 75 Ω → 300 Ω folded dipole, 435 MHz', state: { ...defaults(), type: 'coax41', zs: 75, zl: 300, f0: 435e6, f0Unit: 'MHz', vf: 0.66, zc: 0 } },
    { id: 'sleeve-2m', label: 'Sleeve balun on RG-213 for 145 MHz (air)', state: { ...defaults(), type: 'sleeve', zs: 50, zl: 50, f0: 145e6, f0Unit: 'MHz', dOut: 25e-3, dIn: 10.3e-3, erSl: 1, zcmMin: 1000 } },
  ],
};
