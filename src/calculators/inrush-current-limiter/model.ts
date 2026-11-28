/**
 * Inrush current limiter (NTC thermistor or fixed resistor) for a capacitive-input supply — pure model, SI, no DOM.
 *
 * Switch-on (worst case: a DC step, or AC switched at the crest of the highest line voltage) into a discharged
 * capacitor through the limiter R and the source resistance R_s (wiring, bridge, ESR). The NTC barely heats in the
 * first milliseconds, so the peak is set by its cold resistance at the hottest ambient and its low tolerance:
 *   V_pk = V·(1 + tol_line)·(√2 for AC),  R_cold = R25·(1 − tol_R)·exp(B·(1/T_A − 1/298.15 K)),  I_pk = V_pk / (R_cold + R_s)
 * (β model of the NTC: TDK/EPCOS "NTC thermistors, general technical information"; worked example: M. Cuhadar,
 * Ametherm, "How do you choose the right type of NTC thermistor to limit inrush current for capacitive
 * applications?", Electronic Design, 2013 — 110 V + 10 %, 5000 µF, 30 A → R_min 5.70 Ω, 73.2 J, 7.94 Ω at 35 °C).
 * Energy: charging C to V through any resistance dissipates ½CV² in the resistance (Horowitz & Hill §1.4); the
 * limiter takes the share R/(R + R_s) of it, which grows with R: the page takes the cold R at the top of its tolerance
 * at the hottest ambient (heating only lowers R; a colder start raises the share, at most to all of ½CV²).
 * Energy rating: as joules (Ametherm/Eaton style), or as the IEC 60539-1 test capacitance C_test that TDK lists for
 * 230 V AC, at V_NTC = 375 V at the start of the discharge (S237 datasheet §1.6). Equal energy gives
 * E_rated = ½·C_test·(375 V)² and C_max(V) = C_test·(375 V / V)² (the datasheet's 110 V column is 4 × the 230 V one).
 * Conservative: the test circuit has R_S = 1 Ω in series, so the capacitor starts at 375·(R + 1)/R V and the NTC takes
 * about (R + 1)/R × this energy (cold estimate; 2 × for the 1 Ω part, 1.1 × at 10 Ω).
 * Steady state, self-heating balance (dissipation factor δ_th from the datasheet):
 *   I²·R(T) = δ_th·(T − T_A),  R(T) = R25·exp(B·(1/T − 1/T₂₅))  — one root T > T_A (left side falls, right rises).
 * Power-law alternative R = k·Iⁿ (n < 0), as fitted to a datasheet R–I curve.
 * The tangent of the self-heating curve on a log–log plot gives the local power law: n = −2a/(1 + a), a = B·P/(δ_th·T²).
 */

import { brent } from '@/core/calc/solve';

export const T25 = 298.15;
export const K0 = 273.15;
/** TDK S237 C_test is specified at 375 V across the NTC at the start of the test discharge (230 V AC + ΔV, × √2) */
export const V_CTEST = 375;

export const vPeak = (v: number, tolLine: number, ac: boolean) => v * (1 + tolLine) * (ac ? Math.SQRT2 : 1);
/** β-model NTC resistance at T (K) */
export const rAt = (r25: number, beta: number, tK: number) => r25 * Math.exp(beta * (1 / tK - 1 / T25));

/** Steady-state self-heating: body temperature (K), resistance and power at current i (A) in ambient tA (K). */
export function selfHeat(r25: number, beta: number, delta: number, i: number, tA: number): { tK: number; r: number; p: number; n: number } {
  if (!(i > 0)) return { tK: tA, r: rAt(r25, beta, tA), p: 0, n: 0 };
  const g = (t: number) => i * i * rAt(r25, beta, t) - delta * (t - tA);
  let hi = tA + 50;
  for (let k = 0; k < 200 && g(hi) > 0; k++) hi = tA + (hi - tA) * 2; // the δ·ΔT term always wins in the end
  const tK = brent(g, tA, hi, 1e-10);
  const r = rAt(r25, beta, tK);
  const p = i * i * r;
  const a = (beta * p) / (delta * tK * tK);
  return { tK, r, p, n: (-2 * a) / (1 + a) };
}

/**
 * β fitted to one datasheet point (R_min at I_max, 25 °C ambient) with the datasheet δ_th: the body temperature is
 * T = T25 + R_min·I²/δ_th, and B = ln(R_min/R25) / (1/T − 1/T25). Used for the presets (see NOTES.md).
 */
export function fitBeta(r25: number, iMax: number, rMin: number, delta: number): number {
  const t = T25 + (rMin * iMax * iMax) / delta;
  return Math.log(rMin / r25) / (1 / t - 1 / T25);
}

/** Switch-on waveform of the ideal RC charge (DC step): current and capacitor voltage at t. */
export const rcCharge = (vpk: number, rTot: number, c: number, t: number) => ({ i: (vpk / rTot) * Math.exp(-t / (rTot * c)), v: vpk * (1 - Math.exp(-t / (rTot * c))) });
