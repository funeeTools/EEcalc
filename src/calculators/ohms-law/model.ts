/**
 * Ohm's law and Joule heating for a linear resistor (pure functions, SI in/out).
 *
 *   V = I·R,   P = V·I = I²R = V²/R
 *
 * Any two of V, I, R, P fix the other two. V and I may be negative (passive sign convention: they carry
 * the same sign, so P ≥ 0); R > 0. When only R and P are known the sign of V is free; the caller passes
 * a sign hint (the previous V) so a page that switches the known pair keeps the polarity.
 *
 * Sources: G. S. Ohm, Die galvanische Kette, 1827; P. Horowitz, W. Hill, The Art of Electronics, 3rd
 * ed., 2015, §1.2.1–1.2.2 (Ohm's law, power in resistors); IEC 60115-1:2020 §2.2 (rated dissipation at
 * 70 °C, rated voltage U_r = √(P_r·R) capped by the limiting element voltage); Vishay CRCW e3 datasheet
 * (doc. 20035) for chip-size ratings (table imported from the voltage-divider model).
 */

import { CHIP_SIZES } from '@/calculators/voltage-divider/model';
import { InputError, type ErrorDetailItem } from '@/core/calc/types';
import { POWER_RATINGS } from '@/core/eseries';
import { si } from '@/core/units';

export type Q = 'v' | 'i' | 'r' | 'p';
export type Pair = 'vi' | 'vr' | 'vp' | 'ir' | 'ip' | 'rp';
export const PAIRS: Pair[] = ['vi', 'vr', 'vp', 'ir', 'ip', 'rp'];
export const QS: Q[] = ['v', 'i', 'r', 'p'];

export interface VIRP {
  v: number;
  i: number;
  r: number;
  p: number;
}

/** Thrown when the two known values do not describe a resistor (open, short, negative R…): short message + Notes explanation (§5b). */
export class NoSolution extends InputError {
  constructor(message: string, detail: ErrorDetailItem[]) {
    super(message, detail, 'NO SOLUTION');
  }
}

const OHM = { eq: 'R = V / I' };
const NONE = (a: string, b: string, other: string): ErrorDetailItem[] => [
  `With 0 for both the ${a} and the ${b}, every resistor fits: nothing flows and nothing heats, whatever the resistance.`,
  `To fix it, enter a non-zero ${a} or ${b}, or choose another pair of known values (the ${other}, say).`,
];
const OPEN = (what: string, val: string): ErrorDetailItem[] => [
  `A voltage across a part with no current through it means the part is an open circuit: its resistance is infinite.`,
  OHM,
  `To fix it, enter the ${what} that actually flows with ${val} across the resistor.`,
];
const SHORT = (what: string, val: string): ErrorDetailItem[] => [
  `Current through a part with no voltage across it means the part is a short circuit: its resistance is 0 Ω, below anything this page accepts.`,
  OHM,
  `To fix it, enter the ${what} across the resistor while ${val} flows.`,
];

/** The pair containing a and b, in canonical order. */
export function pairOf(a: Q, b: Q): Pair {
  return (QS.indexOf(a) < QS.indexOf(b) ? a + b : b + a) as Pair;
}

/** Solve V, I, R, P from the two known values in `pair`. `signHint` gives the sign of V (and I) for the R–P pair. */
export function solve(pair: Pair, x: Partial<VIRP>, signHint = 1): VIRP {
  const { v = NaN, i = NaN, r = NaN, p = NaN } = x;
  const sgn = signHint < 0 ? -1 : 1;
  switch (pair) {
    case 'vi':
      if (i === 0) {
        if (v === 0) throw new NoSolution('Voltage and current cannot both be zero: they say nothing about the resistance.', NONE('voltage', 'current', 'voltage and resistance'));
        throw new NoSolution(`Current cannot be zero with a voltage across the resistor (${si(v, 'V', 4)}).`, OPEN('current', si(v, 'V', 4)));
      }
      if (v === 0) throw new NoSolution(`Voltage cannot be zero with current flowing (${si(i, 'A', 4)}).`, SHORT('voltage', si(i, 'A', 4)));
      if (v * i < 0)
        throw new NoSolution(`Voltage (${si(v, 'V', 4)}) and current (${si(i, 'A', 4)}) must have the same sign.`, [
          'A resistor always takes power: current flows into its positive end, so the voltage and the current have the same sign and P = V × I is positive.',
          'Opposite signs describe a part that delivers power, a source such as a battery, with a negative resistance.',
          'To fix it, give the voltage and the current the same sign (both negative is fine: it is the same resistor turned round).',
        ]);
      return { v, i, r: v / i, p: v * i };
    case 'vr':
      return { v, i: v / r, r, p: (v * v) / r };
    case 'ir':
      return { v: i * r, i, r, p: i * i * r };
    case 'vp':
      if (v === 0) {
        if (p === 0) throw new NoSolution('Voltage and power cannot both be zero: they say nothing about the resistance.', NONE('voltage', 'power', 'voltage and resistance'));
        throw new NoSolution(`A resistor with no voltage across it cannot dissipate power (${si(p, 'W', 4)}).`, ['The power in a resistor comes from the voltage across it:', { eq: 'P = V² / R' }, 'With 0 V the power is 0 W for every resistance. To fix it, enter the voltage across the resistor.']);
      }
      if (p === 0) throw new NoSolution(`Power cannot be zero with a voltage across the resistor (${si(v, 'V', 4)}).`, ['A voltage across a resistor always drives some current, and so heats it:', { eq: 'P = V² / R' }, 'Only an infinite resistance, an open circuit, gives 0 W. To fix it, enter the power, or choose another pair of known values.']);
      return { v, i: p / v, r: (v * v) / p, p };
    case 'ip':
      if (i === 0) {
        if (p === 0) throw new NoSolution('Current and power cannot both be zero: they say nothing about the resistance.', NONE('current', 'power', 'current and resistance'));
        throw new NoSolution(`A resistor with no current through it cannot dissipate power (${si(p, 'W', 4)}).`, ['The power in a resistor comes from the current through it:', { eq: 'P = I² × R' }, 'With 0 A the power is 0 W for every resistance. To fix it, enter the current through the resistor.']);
      }
      if (p === 0) throw new NoSolution(`Power cannot be zero with current flowing (${si(i, 'A', 4)}).`, ['A current through a resistor always heats it:', { eq: 'P = I² × R' }, 'Only a 0 Ω resistor, a short circuit, gives 0 W. To fix it, enter the power, or choose another pair of known values.']);
      return { v: p / i, i, r: p / (i * i), p };
    case 'rp':
      return { v: sgn * Math.sqrt(p * r), i: sgn * Math.sqrt(p / r), r, p };
    default:
      throw new InputError(`Unknown pair of known values "${String(pair)}".`, ['Choose which two of voltage, current, resistance and power you know under “Known values”.']);
  }
}

/** A part whose rating the dissipation is checked against. */
export interface PartRating {
  id: string;
  label: string;
  /** Rated dissipation at 70 °C ambient, W */
  p: number;
  /** Limiting element voltage, V (null: not given for this class of part — check the datasheet) */
  vMax: number | null;
}

const fracW = (p: number) => ({ 0.0625: '1/16 W', 0.1: '1/10 W', 0.125: '1/8 W', 0.25: '1/4 W', 0.5: '1/2 W' })[p] ?? `${p} W`;

export const PARTS: PartRating[] = [
  ...CHIP_SIZES.map((c) => ({ id: c.size, label: `${c.size} chip · ${fracW(c.p)} · ${c.v} V`, p: c.p, vMax: c.v })),
  ...POWER_RATINGS.filter((p) => p >= 0.125).map((p) => ({ id: `w${p}`, label: `Leaded / power · ${fracW(p)}`, p, vMax: null })),
];

/** Derating used for the automatic pick and the yellow band: dissipate at most half the rating. */
export const DERATE = 0.5;

/** Smallest part (chips first, then leaded ratings) that runs at ≤ DERATE of its rating and within its voltage limit. */
export function autoPart(p: number, v: number): PartRating | null {
  return PARTS.find((x) => p <= DERATE * x.p && (x.vMax == null || Math.abs(v) <= x.vMax)) ?? null;
}

/** IEC 60115-1 rated (continuous) voltage of a resistor: √(P_r·R), capped by the limiting element voltage. */
export function ratedVoltage(part: PartRating, r: number): number {
  const u = Math.sqrt(part.p * r);
  return part.vMax != null ? Math.min(u, part.vMax) : u;
}

/** Critical resistance: above it the voltage limit, not the power rating, sets the maximum voltage. */
export function criticalResistance(part: PartRating): number | null {
  return part.vMax != null ? (part.vMax * part.vMax) / part.p : null;
}
