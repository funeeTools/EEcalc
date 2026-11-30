/**
 * Capacitor marking codes — pure model (no DOM). Values in picofarads inside this file.
 *
 * Numeric code (KEMET ordering information, e.g. C1062_C0G_FT-CAP_SMD 4/30/2014 and the leaded C320 catalogue,
 * which follow EIA-198 / IEC 60062):
 *   "Capacitance code (pF): 2 significant digits + number of zeros. Use 9 for 1.0 – 9.9 pF, use 8 for 0.5 – 0.99 pF;
 *    e.g. 2.2 pF = 229, 0.5 pF = 508."  So the third digit d means ×10^d for d = 0…7, ×0.01 for 8, ×0.1 for 9.
 *   4-digit form (3 significant digits + the same multiplier digit), as the IEC 60062 4-character code for resistors.
 *   1–2 digits alone: the value in pF ("47" = 47 pF).
 * Letter code (IEC 60062, “RKM” code): a letter in place of the decimal point gives the unit:
 *   p (or R, as EIA marks small ceramics) = pF, n = nF, µ/u = µF:  4p7 = 4R7 = 4.7 pF, 4n7 = 4.7 nF, 2µ2 = 2.2 µF.
 * Tolerance letters (KEMET ordering information, as above, and the KEMET C320 catalogue):
 *   B ±0.10 pF · C ±0.25 pF · D ±0.5 pF · F ±1 % · G ±2 % · J ±5 % · K ±10 % · M ±20 % · Z +80/−20 %.
 * EIA temperature characteristic codes (KEMET “Application notes for multilayer ceramic capacitors”, Tables 1 and 2):
 *   Class I   letter = significant figure of the TC (C 0.0, B 0.3, A 0.9, M 1.0, P 1.5, R 2.2, S 3.3, T 4.7, U 7.5 ppm/°C),
 *             digit = multiplier (0 −1, 1 −10, 2 −100, 3 −1000, 4 −10000, 5 +1, 6 +10, 7 +100, 8 +1000, 9 +10000),
 *             letter = TC tolerance (G ±30, H ±60, J ±120, K ±250, L ±500, M ±1000, N ±2500 ppm/°C).
 *   Class II/III  low temperature (Z +10, Y −30, X −55 °C), high temperature (2 +45, 4 +65, 5 +85, 6 +105, 7 +125,
 *             8 +150, 9 +200 °C), maximum capacitance change (A ±1.0, B ±1.5, C ±2.2, D ±3.3, E ±4.7, F ±7.5, P ±10,
 *             R ±15, S ±22 %, T +22/−33, U +22/−56, V +22/−82 %).
 */

import { InputError } from '@/core/calc/types';

// ── tolerance letters
export interface Tol {
  letter: string;
  /** absolute tolerance in pF (B, C, D) or null */
  pF: number | null;
  /** + and − percentages (F … Z) */
  plus: number;
  minus: number;
  text: string;
}
export const TOLS: Tol[] = [
  { letter: 'B', pF: 0.1, plus: 0, minus: 0, text: '±0.10 pF' },
  { letter: 'C', pF: 0.25, plus: 0, minus: 0, text: '±0.25 pF' },
  { letter: 'D', pF: 0.5, plus: 0, minus: 0, text: '±0.5 pF' },
  { letter: 'F', pF: null, plus: 1, minus: 1, text: '±1 %' },
  { letter: 'G', pF: null, plus: 2, minus: 2, text: '±2 %' },
  { letter: 'J', pF: null, plus: 5, minus: 5, text: '±5 %' },
  { letter: 'K', pF: null, plus: 10, minus: 10, text: '±10 %' },
  { letter: 'M', pF: null, plus: 20, minus: 20, text: '±20 %' },
  { letter: 'Z', pF: null, plus: 80, minus: 20, text: '+80 / −20 %' },
];
export const tolOf = (letter: string): Tol | undefined => TOLS.find((t) => t.letter === letter);

/** Lowest and highest capacitance (pF) allowed by a tolerance. */
export function tolRange(pF: number, t: Tol): [number, number] {
  if (t.pF != null) return [Math.max(0, pF - t.pF), pF + t.pF];
  return [pF * (1 - t.minus / 100), pF * (1 + t.plus / 100)];
}

// ── numeric and letter codes
export type CodeKind = 'digits' | '3-digit' | '4-digit' | 'letter';
export interface Decoded {
  kind: CodeKind;
  /** capacitance in pF */
  pF: number;
  tol: Tol | null;
  /** how it was read, e.g. "10 × 10⁴ pF" */
  reading: string;
  /** the body of the code without the tolerance letter, as typed */
  body: string;
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const sup = (n: number) => String(n).split('').map((c) => SUP[c] ?? c).join('');
/** Exponent of the multiplier digit: 0–7 → that many zeros, 8 → ×0.01, 9 → ×0.1. */
export const multExp = (d: number): number => (d === 8 ? -2 : d === 9 ? -1 : d);
/** Decimal-safe m × 10^e (avoids 0.30000000000000004). */
const scale = (m: number, e: number) => Number((m * 10 ** e).toPrecision(12));

const LETTER_UNIT: Record<string, { mult: number; name: string }> = {
  R: { mult: 1, name: 'pF' },
  P: { mult: 1, name: 'pF' },
  N: { mult: 1e3, name: 'nF' },
  U: { mult: 1e6, name: 'µF' },
  'µ': { mult: 1e6, name: 'µF' },
};

const FORMATS = [
  'Three digits: two significant digits and a multiplier digit, in picofarads. 104 = 10 × 10⁴ pF = 100 nF; the digit 9 means ×0.1 and 8 means ×0.01 (229 = 2.2 pF).',
  'Four digits: three significant digits and the multiplier (4702 = 470 × 10² pF = 47 nF). One or two digits alone are picofarads (47 = 47 pF).',
  'A letter in place of the decimal point: R or p for pF, n for nF, u or µ for µF (4R7 = 4.7 pF, 4n7 = 4.7 nF, 2u2 = 2.2 µF).',
  'An optional tolerance letter may follow: B, C, D (±0.1, ±0.25, ±0.5 pF), F, G, J, K, M (±1, 2, 5, 10, 20 %) or Z (+80/−20 %).',
];

/** Read a printed capacitance code such as "104K", "229", "4R7", "4n7J", "2u2". Throws InputError. */
export function decodeCode(raw: string): Decoded {
  const s0 = String(raw ?? '').replace(/\s+/g, '').replace(/μ/g, 'µ');
  if (!s0) throw new InputError('Enter the code printed on the capacitor.', FORMATS);
  let body = s0;
  let tol: Tol | null = null;
  const last = s0.slice(-1).toUpperCase();
  // the tolerance letter follows a digit (104K, 4n7J) or a unit letter (100nJ, 47pK, 1µJ, p5J)
  if (s0.length >= 2 && /[\dRrPpNnUuµ]/.test(s0.slice(-2, -1)) && tolOf(last)) {
    tol = tolOf(last)!;
    body = s0.slice(0, -1);
  }
  let pF: number;
  let reading: string;
  let kind: CodeKind;
  let m: RegExpMatchArray | null;
  if ((m = body.match(/^\d{1,2}$/))) {
    kind = 'digits';
    pF = Number(body);
    reading = `${pF} pF (digits only)`;
  } else if ((m = body.match(/^(\d{2,3})(\d)$/))) {
    kind = m[1].length === 2 ? '3-digit' : '4-digit';
    const sig = Number(m[1]);
    const e = multExp(Number(m[2]));
    pF = scale(sig, e);
    reading = `${sig} × 10${sup(e)} pF`;
  } else if ((m = body.match(/^(\d*)([RrPpNnUuµ])(\d*)$/)) && (m[1] + m[3]).length > 0) {
    kind = 'letter';
    const u = LETTER_UNIT[m[2].toUpperCase()] ?? LETTER_UNIT['µ'];
    const num = Number(`${m[1] || '0'}.${m[3] || '0'}`);
    pF = scale(num, Math.round(Math.log10(u.mult)));
    reading = `${num} ${u.name} (letter ${m[2]} as the decimal point)`;
  } else {
    throw new InputError(`The code (${s0}) is not a capacitance marking this page can read.`, [
      ...FORMATS.slice(0, 3),
      'Voltage, dielectric and date codes are printed separately; type only the capacitance part (and its tolerance letter) here, and the dielectric code in its own row.',
    ]);
  }
  if (!(pF > 0))
    throw new InputError(`The code (${s0}) gives zero capacitance.`, [
      'Every digit pair or number before the multiplier sets the size of the capacitance, so a code of all zeros names no capacitor.',
      'Check the marking again: a 0 is easily misread for an 8 or a 9 on a small part.',
    ]);
  return { kind, pF, tol, reading, body };
}

/** Round to n significant digits as an integer mantissa and exponent: pF = m × 10^e, 10^(n−1) ≤ m < 10^n. */
function sigRound(pF: number, n: number): { m: number; e: number } {
  let e = Math.floor(Math.log10(pF)) - (n - 1);
  let m = Math.round(Number((pF / 10 ** e).toPrecision(12)));
  if (m >= 10 ** n) {
    m = Math.round(m / 10);
    e += 1;
  }
  return { m, e };
}

/** Exponent → multiplier digit, or null when the code cannot express it. */
const multDigit = (e: number): number | null => (e >= 0 && e <= 7 ? e : e === -1 ? 9 : e === -2 ? 8 : null);

export interface Encoded {
  code: string;
  /** the value the code stands for (pF) */
  pF: number;
}
/** n = 2: the 3-digit code; n = 3: the 4-digit code. Null when no code with that many digits exists. */
export function encodeDigits(pF: number, n: 2 | 3): Encoded | null {
  if (!(pF > 0) || !Number.isFinite(pF)) return null;
  const { m, e } = sigRound(pF, n);
  const d = multDigit(e);
  if (d == null) return null;
  return { code: `${m}${d}`, pF: scale(m, e) };
}

/** IEC 60062 letter code with up to 3 significant digits: 4p7, 47p, 470p, 4n7, 100n, 2µ2, 4700µ (unit picked so the number is 1…999, µ above). */
export function encodeLetter(pF: number, useR = false, practical = true): Encoded | null {
  if (!(pF > 0) || !Number.isFinite(pF)) return null;
  // below 0.1 pF (p001) or from 0.1 F up (100000µ) a letter code is impractical: none, unless a fallback is needed
  if (practical && (pF < 0.1 * 0.99995 || pF >= 1e11 * 0.99995)) return null;
  // p, n and µ only: an m (mF) would clash with the tolerance letter M, so 1 mF and up stay in µ (4700µ)
  const units: [string, number][] = [['p', 1], ['n', 1e3], ['µ', 1e6]];
  let [letter, mult] = units[0];
  for (const u of units) if (pF >= u[1] * 0.9995) [letter, mult] = u;
  if (useR && letter === 'p') letter = 'R';
  const { m, e } = sigRound(pF / mult, 3);
  const v = scale(m, e);
  const [ip, fp = ''] = String(v).split('.');
  const intPart = ip === '0' ? '' : ip;
  return { code: `${intPart}${letter}${fp}`, pF: scale(v, Math.round(Math.log10(mult))) };
}

// ── dielectric (temperature characteristic) codes
export interface Dielectric {
  code: string;
  cls: 'I' | 'II';
  /** Class I: temperature coefficient and its tolerance (ppm/°C) */
  tc?: number;
  tcTol?: number;
  /** Class II/III: temperature range (°C) and capacitance change limits (%) */
  tLow?: number;
  tHigh?: number;
  dPlus?: number;
  dMinus?: number;
}
const C1_SIG: Record<string, number> = { C: 0, B: 0.3, A: 0.9, M: 1.0, P: 1.5, R: 2.2, S: 3.3, T: 4.7, U: 7.5 };
const C1_MULT: Record<string, number> = { 0: -1, 1: -10, 2: -100, 3: -1000, 4: -10000, 5: 1, 6: 10, 7: 100, 8: 1000, 9: 10000 };
const C1_TOL: Record<string, number> = { G: 30, H: 60, J: 120, K: 250, L: 500, M: 1000, N: 2500 };
const C2_LOW: Record<string, number> = { Z: 10, Y: -30, X: -55 };
const C2_HIGH: Record<string, number> = { 2: 45, 4: 65, 5: 85, 6: 105, 7: 125, 8: 150, 9: 200 };
const C2_D: Record<string, [number, number]> = {
  A: [1, 1], B: [1.5, 1.5], C: [2.2, 2.2], D: [3.3, 3.3], E: [4.7, 4.7], F: [7.5, 7.5], P: [10, 10], R: [15, 15], S: [22, 22], T: [22, 33], U: [22, 56], V: [22, 82],
};

/** Decode an EIA temperature characteristic code ("X7R", "C0G", "NP0", "U2J"). Null when not recognised. */
export function decodeDielectric(raw: string): Dielectric | null {
  let s = String(raw ?? '').trim().toUpperCase();
  if (s === 'NP0' || s === 'NPO' || s === 'COG') s = 'C0G';
  if (s.length !== 3) return null;
  const [a, b, c] = s.split('');
  if (C2_LOW[a] != null && C2_HIGH[b] != null && C2_D[c]) {
    return { code: s, cls: 'II', tLow: C2_LOW[a], tHigh: C2_HIGH[b], dPlus: C2_D[c][0], dMinus: C2_D[c][1] };
  }
  if (C1_SIG[a] != null && C1_MULT[b] != null && C1_TOL[c] != null) {
    const tc = Number((C1_SIG[a] * C1_MULT[b]).toPrecision(6)) || 0;
    return { code: s, cls: 'I', tc, tcTol: C1_TOL[c] };
  }
  return null;
}
