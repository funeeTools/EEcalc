/**
 * Shared error text for the PCB transmission-line pages (style guide §5b): input checks that throw an
 * `InputError` with a short message and a Notes explanation, and the "no value reaches the target" and
 * "impedance outside the field" reports. DOM-free.
 */

import { type ErrorDetailItem, InputError } from '@/core/calc/types';
import { si } from '@/core/units';

export type Detail = ErrorDetailItem[];

export const fZ = (z: number) => si(z, 'Ω', 4);

export const WHY_PERMITTIVITY = 'Relative permittivity compares the insulation with vacuum, which is exactly 1, so every real material is higher: about 4.2 for FR-4, 3–3.7 for low-loss laminates and 2.1 for PTFE. Take it from the laminate datasheet or your fabricator’s stack-up.';
export const WHY_COPPER = 'Copper thickness is the height of the etched trace: about 17.5 µm for ½ oz and 35 µm for 1 oz copper. Use 0 to ignore it.';
export const WHY_FREQUENCY = 'The frequency sets the wavelength results and the checks for unwanted modes. Enter the highest frequency that matters, above 0 Hz; for a digital edge use about 0.35 divided by the rise time.';
export const whyTarget = (what: string) => `The ${what} is the target the page solves for. Every real line has a positive impedance: PCB targets are typically 50 Ω for a single trace and 85–100 Ω for a differential pair.`;
export const whyWidth = (name = 'trace') => `The ${name} width is the width of the copper. A trace with no width carries no current, so there is no line to calculate. Enter the drawn width from your layout.`;
export const whyHeight = (name: string) => `The ${name} is the thickness of insulation between the copper layers. With none, the copper would touch the plane and short the signal to it. Enter the thickness from your stack-up.`;

/** A number from the state, or an InputError naming the field. */
export function num(label: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${label} is not a number.`, [`${label} needs a finite number, such as 0.2 or 35 (in the box’s unit).`]);
  return v;
}

const arr = (why: string | Detail): Detail => (typeof why === 'string' ? [why] : why);

/** Value > 0, or "<label> must be more than 0." */
export function positive(label: string, v: unknown, why: string | Detail): number {
  const x = num(label, v);
  if (!(x > 0)) throw new InputError(`${label} must be more than 0.`, arr(why));
  return x;
}

/** Value ≥ 0, or "<label> cannot be negative." */
export function nonNegative(label: string, v: unknown, why: string | Detail): number {
  const x = num(label, v);
  if (!(x >= 0)) throw new InputError(`${label} cannot be negative.`, arr(why));
  return x;
}

/** Relative permittivity ≥ 1, or "<label> must be at least 1." */
export function permittivity(label: string, v: unknown, why: string | Detail = WHY_PERMITTIVITY): number {
  const x = num(label, v);
  if (!(x >= 1)) throw new InputError(`${label} (${+x.toPrecision(4)}) must be at least 1.`, arr(why));
  return x;
}

const an = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

export interface Unreachable {
  /** the unknown, lower case ("trace width") */
  name: string;
  /** the target, lower case ("impedance", "differential impedance") */
  what?: string;
  target: number;
  /** the unknown's search range, formatted */
  lo: string;
  hi: string;
  /** the target quantity at the two ends of the range (NaN when not computable) */
  zA: number;
  zB: number;
  /** how the target depends on the unknown (plain English, maybe an equation) */
  how: Detail;
  /** what raises / lowers the target when no value of the unknown reaches it (a clause: "use thicker dielectrics …") */
  up: string;
  down: string;
  /** replaces the generic fix when the target lies between the end values (a limit other than the field range) */
  between?: string;
}

/** No value of the unknown reaches the target: short message and explanation. */
export function unreachable(o: Unreachable): { msg: string; detail: Detail } {
  const what = o.what ?? 'impedance';
  const t = fZ(o.target);
  const ends = Number.isFinite(o.zA) && Number.isFinite(o.zB);
  const zMin = Math.min(o.zA, o.zB);
  const zMax = Math.max(o.zA, o.zB);
  const high = ends && o.target > zMax;
  const low = ends && o.target < zMin;
  const msg = high
    ? `No ${o.name} gives the target ${what} (${t}): the most any ${o.name} gives here is ${fZ(zMax)}.`
    : low
      ? `No ${o.name} gives the target ${what} (${t}): the least any ${o.name} gives here is ${fZ(zMin)}.`
      : `No ${o.name} gives the target ${what} (${t}) with the other inputs.`;
  const detail: Detail = [...o.how];
  if (ends) detail.push(`Across the range this page accepts for the ${o.name} (${o.lo} to ${o.hi}) the ${what} runs from ${fZ(zMin)} to ${fZ(zMax)}, so ${t} is out of reach.`);
  detail.push(high ? `To fix it, ${o.up}` : low ? `To fix it, ${o.down}` : (o.between ?? `To fix it, change another input or the target ${what}.`));
  return { msg, detail };
}

/** The analysed impedance lies outside its field's range (or is not a number). */
export function outOfField(z: number, lo: number, hi: number, what = 'impedance'): { msg: string; detail: Detail } {
  if (!Number.isFinite(z) || z <= 0)
    return {
      msg: `These dimensions are outside what the ${what} model can calculate.`,
      detail: ['The closed-form model has no real answer for this shape: one dimension is probably far too large or small next to the others.', 'Check the widths and heights and their units (mm, mil, µm).'],
    };
  const big = z > hi;
  return {
    msg: `These dimensions give ${an(what)} ${what} of ${fZ(z)}, ${big ? 'more' : 'less'} than this page accepts (${fZ(big ? hi : lo)}).`,
    detail: [
      `Printed-circuit lines are usually 25–150 Ω. ${big ? 'A very high impedance means very little capacitance: the copper is narrow and far from its return plane.' : 'A very low impedance means a lot of capacitance: the copper is wide and very close to its return plane.'}`,
      'An answer this far out usually means a dimension typed in the wrong unit (mm instead of µm, say). Check the widths and heights.',
    ],
  };
}

/** Inside a field's range, with the core's 1e-9 slack so a solved target at a limit round-trips. */
export const inField = (z: number, lo: number, hi: number) => z >= lo * (1 - 1e-9) && z <= hi * (1 + 1e-9);
