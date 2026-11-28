/**
 * ESD clamp selection — equations (pure, SI in / SI out).
 *
 * The ESD current (IEC 61000-4-2, from the esd-tvs-diode model) comes from a 330 Ω generator, far above any
 * clamp's impedance, so it is treated as a current source I into the line node. Two paths share it
 * (the "system-efficient ESD design" split, e.g. TI SLVA680 / Sofics; H. W. Ott, EMC Engineering, 2009, ESD
 * chapter):
 *
 *   external clamp:  I₁ = (V − V₀)/R₁ for V > V₀   (TVS: V₀ = V_BR; steering array: V₀ = V_DD + rail-clamp
 *                    offset; polymer / varistor: its clamp voltage, R₁ = 0 when the datasheet gives one point)
 *   IC branch:       I₂ = (V − V_int)/(R_s + R_int) for V > V_int  (series resistor + the IC's own pin clamp)
 *
 *   I = I₁ + I₂, solved piecewise in closed form.
 *
 * The IC's robustness is taken from its HBM rating: the JEDEC JS-001 / ANSI-ESDA HBM network is 100 pF and
 * 1500 Ω, so a V_HBM rating means the pin survived a peak current of about V_HBM / 1500 Ω.
 *
 * Capacitance budget for a shunt clamp in the middle of a matched line of impedance Z₀ (it sees Z₀/2):
 *   from insertion loss at the Nyquist frequency f_N = bit rate / 2:  C_max = 2√(10^(IL/10) − 1)/(2πf_N·Z₀)
 *   from rise-time degradation (sum of squares):  t_add = t_r√((1 + p)² − 1),  C_max = t_add/(2.2·Z₀/2)
 *   (H. Johnson, M. Graham, High-Speed Digital Design, 1993, §4.6.)
 */

export interface Clamp {
  /** onset voltage of the external clamp (V) */
  v0: number;
  /** its dynamic resistance (Ω, 0 = constant clamp voltage) */
  r1: number;
}

export interface Split {
  /** line-node voltage (at the external clamp) */
  v: number;
  /** current in the external clamp */
  i1: number;
  /** current into the IC branch */
  i2: number;
  /** voltage at the IC pin (behind R_s) */
  vPin: number;
}

/** Share a current I between the external clamp and the IC branch (R_s + IC pin clamp V_int, R_int). */
export function split(i: number, c: Clamp, rs: number, vInt: number, rInt: number): Split {
  const rb = rs + rInt;
  const out = (v: number, i1: number, i2: number): Split => ({ v, i1, i2, vPin: i2 > 0 ? vInt + rInt * i2 : v });
  if (!(i > 0)) return out(0, 0, 0);
  // the IC branch alone, while the node stays below V₀
  if (vInt + rb * i <= c.v0) return out(vInt + rb * i, 0, i);
  // the external clamp alone, while the node stays below V_int
  if (c.v0 + c.r1 * i <= vInt) return out(c.v0 + c.r1 * i, i, 0);
  // both conduct
  if (c.r1 === 0) return out(c.v0, i - (c.v0 - vInt) / rb, (c.v0 - vInt) / rb); // here rb > 0 and V₀ > V_int
  if (rb === 0) return out(vInt, (vInt - c.v0) / c.r1, i - (vInt - c.v0) / c.r1); // an ideal IC clamp holds the node at V_int
  const v = (i + c.v0 / c.r1 + vInt / rb) / (1 / c.r1 + 1 / rb);
  return out(v, (v - c.v0) / c.r1, (v - vInt) / rb);
}

/** JEDEC JS-001 HBM network resistance. */
export const R_HBM = 1500;

/** Largest shunt capacitance for an insertion loss il (dB) at the Nyquist frequency of the bit rate. */
export function cMaxFromLoss(il: number, rate: number, z0: number): number {
  const fN = rate / 2;
  return (2 * Math.sqrt(10 ** (il / 10) - 1)) / (2 * Math.PI * fN * z0);
}

/** Largest shunt capacitance for a fractional rise-time increase p of a signal with 10–90 % rise tr. */
export function cMaxFromRise(tr: number, p: number, z0: number): number {
  return (tr * Math.sqrt((1 + p) ** 2 - 1)) / (1.1 * z0);
}

/** Insertion loss (dB) of a shunt C on a matched line at f. */
export function shuntLoss(c: number, z0: number, f: number): number {
  const x = Math.PI * f * c * z0;
  return 10 * Math.log10(1 + x * x);
}
