/**
 * RS-485 termination, fail-safe biasing and bus loading. Pure functions, SI in and out.
 *
 * Sources (checked against the documents):
 *  - TI SLLA272D, "The RS-485 Design Guide" (2021): 1.5 V into 54 Ω and the ±200 mV receiver threshold (§4), RT = Z₀ at
 *    both cable ends (§6), stub length L ≤ t_r·v·c/10 (eq. 1), fail-safe bias RB = V_bus/(V_AB·(1/375 + 4/Z₀)) (eq. 2,
 *    worked example 4.75 V, 0.25 V, 120 Ω → 528 Ω), the unit load ≈ 12 kΩ and N = (32 − 20)/UL with fail-safe bias
 *    (eq. 3), length × rate < 10⁷ m·bit/s and the ≈ 1200 m DC limit (§9), minimum node spacing d > C_L/(5.25·C′) (eq. 4).
 *  - TI SNLA034B (AN-903), "A Comparison of Differential Termination Techniques": AC termination, C_T ≤ round-trip
 *    delay / Z₀ and R_T·C_T ≤ 10 % of the unit interval (worked example 100 ft, 1.7 ns/ft, 100 Ω → 3400 pF, ≈ 300 kHz).
 *  - TI SLLA070D: the unit-load current limits (1 mA at +12 V, −0.8 mA at −7 V) behind the 12 kΩ figure.
 *
 * The idle-bus divider is solved exactly here: V_AB = V_bus·R_eq/(2·R_B + R_eq), with R_eq the DC load between A and B
 * (both terminations in parallel and the receivers' unit loads, 24 kΩ/UL differential). SLLA272 eq. 2 drops R_eq from
 * the denominator and assumes 32 UL; it is reported beside the exact value.
 */

export const C0 = 299_792_458;
/** One unit load: ≈ 12 kΩ from each bus line (SLLA272 §8); between A and B two of them in series. */
export const R_UL = 12e3;
/** Receiver input threshold (TIA/EIA-485-A, SLLA272 §4). */
export const V_TH = 0.2;
/** Driver test load (two 120 Ω terminations and 32 UL): the standard guarantees |V_OD| ≥ 1.5 V into it. */
export const R_LOAD_STD = 54;
/** Unit loads a standard driver must drive, and the share SLLA272 eq. 3 books for the fail-safe network. */
export const UL_STD = 32;
export const UL_FAILSAFE = 20;
/** Rule of thumb from SLLA272 §9 (length in m × rate in bit/s) and the DC-loss limit for 22–24 AWG. */
export const LEN_RATE = 1e7;
export const LEN_DC = 1200;

export type Termination = 'parallel' | 'ac';

/** One-way cable delay. */
export const delay = (len: number, vf: number) => len / (vf * C0);

/** DC resistance between A and B from the terminations (both cable ends); AC termination blocks DC. */
export const rTermDc = (term: Termination, rt: number) => (term === 'parallel' ? rt / 2 : Infinity);

/** Differential DC load of the idle bus: terminations ∥ unit loads (24 kΩ per UL between A and B). */
export function rEq(term: Termination, rt: number, ulTotal: number): number {
  const g = 1 / rTermDc(term, rt) + ulTotal / (2 * R_UL);
  return 1 / g;
}

/** Idle differential voltage from the bias divider V_bus — R_B — R_eq — R_B — 0 V. */
export const vabOf = (vbus: number, rb: number, req: number) => (vbus * req) / (2 * rb + req);

/** Bias resistor for a target idle voltage (exact inverse of vabOf). */
export const rbFor = (vbus: number, vab: number, req: number) => (req * (vbus / vab - 1)) / 2;

/** SLLA272 eq. 2: R_B = V_bus / (V_AB·(1/375 + 4/Z₀)), 32 UL and matched terminations assumed. */
export const rbTi = (vbus: number, vab: number, z0: number) => vbus / (vab * (1 / 375 + 4 / z0));

/** Differential load the active driver sees: terminations ∥ unit loads ∥ the bias pair (2·R_B through the supply). */
export function rDriver(term: Termination, rt: number, ulTotal: number, rb: number): number {
  return 1 / (1 / rTermDc(term, rt) + ulTotal / (2 * R_UL) + 1 / (2 * rb));
}

/**
 * Load during an edge: an AC termination's capacitor is a short while the edge passes, so the driver sees R_T at both
 * ends just as with parallel termination (TI AN-903 §5). Equal to rDriver for parallel termination.
 */
export function rDriverEdge(rt: number, ulTotal: number, rb: number): number {
  return 1 / (2 / rt + ulTotal / (2 * R_UL) + 1 / (2 * rb));
}

/** SLLA272 eq. 3: maximum number of transceivers of `ul` unit loads each with fail-safe biasing fitted. */
export const maxNodes = (ul: number) => Math.floor((UL_STD - UL_FAILSAFE) / ul + 1e-9);

/** SLLA272 eq. 1: longest stub for a driver rise time (stub delay below a tenth of t_r). */
export const stubMax = (tr: number, vf: number) => (tr * vf * C0) / 10;

/** SLLA272 eq. 4: minimum spacing between nodes so the loaded bus impedance stays above 0.4·Z₀. */
export const nodeSpacing = (cl: number, cpm: number) => cl / (5.25 * cpm);

/** SLLA272 §9: recommended maximum length at a data rate (rule of thumb, capped at the DC-loss limit). */
export const lenForRate = (rate: number) => Math.min(LEN_DC, LEN_RATE / rate);

/** AN-903: AC-termination capacitor (round-trip delay / Z₀) and the highest rate with R_T·C_T ≤ 10 % of a bit. */
export const ctAc = (td: number, z0: number) => (2 * td) / z0;
export const rateMaxAc = (rt: number, ct: number) => 0.1 / (rt * ct);

/** Average power in one AC termination: each transition dissipates ½·C·(2·V_OD)² in R_T; worst case one per bit. */
export const pAc = (ct: number, vod: number, rate: number) => 2 * ct * vod * vod * rate;
