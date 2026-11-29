/**
 * VSWR / return loss — equations only.
 *
 * Reflection at a load on a line of real characteristic impedance Z₀ (Pozar, Microwave Engineering 4th ed., §2.3):
 *   Γ = (Z_L − Z₀)/(Z_L + Z₀),  VSWR = (1 + |Γ|)/(1 − |Γ|),  RL = −20·log10|Γ| dB,
 *   reflected power fraction |Γ|², transmitted (delivered) 1 − |Γ|², mismatch loss ML = −10·log10(1 − |Γ|²) dB.
 * A real load R gives the same |Γ| as Z₀·VSWR (above Z₀) and Z₀/VSWR (below Z₀).
 *
 * Source–load mismatch (Pozar §2.6, generator and load mismatches; Agilent AN 1449-3, "Fundamentals of RF and
 * Microwave Power Measurements, Part 3", mismatch uncertainty): with unknown phases of Γ_s and Γ_L,
 *   P_L / P_Z0 = (1 − |Γ_L|²)/|1 − Γ_s Γ_L|²,
 * so relative to the no-interaction value the power varies by the factor (1 ∓ |Γ_s||Γ_L|)⁻²: from −20·log10(1 + ρsρL)
 * to −20·log10(1 − ρsρL) dB (the textbook "20·log10(1 ± ρsρL)", with the sign that matches the power). Relative to the source's available power the mismatch loss is
 *   −10·log10[(1 − |Γ_s|²)(1 − |Γ_L|²)/|1 − Γ_s Γ_L|²], between its values at |1 − Γ_sΓ_L| = 1 ∓ |Γ_s||Γ_L|.
 */

export type Form = 'vswr' | 'gMag' | 'rl' | 'ml' | 'pRefl' | 'pTrans' | 'rLoad';
export const FORMS: Form[] = ['vswr', 'gMag', 'rl', 'ml', 'pRefl', 'pTrans', 'rLoad'];

/**
 * Largest finite VSWR. Closer to |Γ| = 1 a double no longer resolves 1 − |Γ| well (a typed VSWR of 5·10¹² came back
 * as ∞), so |Γ| above RHO_ONE (VSWR 1.0001·10¹¹, the margin absorbs rounding) counts as total reflection; a
 * computed VSWR between 10¹¹ and that is shown as 10¹¹ (sync). Below RHO_MIN it is a perfect match.
 */
export const VSWR_MAX = 1e11;
export const RHO_ONE = (VSWR_MAX * (1 + 1e-4) - 1) / (VSWR_MAX * (1 + 1e-4) + 1);
export const RHO_MIN = 1e-15;

/** |Γ| from any one form (z0 only for rLoad). Returns NaN for impossible values (caller checks ranges). */
export function rhoOf(form: Form, x: number, z0: number): number {
  switch (form) {
    case 'vswr': return (x - 1) / (x + 1);
    case 'gMag': return x;
    case 'rl': return 10 ** (-x / 20);
    // 1 − |Γ|² = 10^(−ML/10): use expm1 so tiny mismatch losses keep their digits
    case 'ml': return Math.sqrt(-Math.expm1((-x * Math.LN10) / 10));
    case 'pRefl': return Math.sqrt(x / 100);
    case 'pTrans': return Math.sqrt(1 - x / 100);
    case 'rLoad': return Math.abs(x - z0) / (x + z0);
  }
}

export function snapRho(r: number): number {
  return r > RHO_ONE ? 1 : r < RHO_MIN ? 0 : r;
}

export interface Match {
  rho: number;
  vswr: number;
  rl: number;
  ml: number;
  pRefl: number;
  pTrans: number;
  rHigh: number;
  rLow: number;
}

export function matchOf(rho: number, z0: number): Match {
  const oneMinus = 1 - rho;
  const t = oneMinus * (1 + rho); // 1 − ρ², accurate near ρ = 1
  const vswr = rho >= 1 ? Infinity : (1 + rho) / oneMinus;
  return {
    rho,
    vswr,
    rl: rho <= 0 ? Infinity : -20 * Math.log10(rho) + 0,
    // log1p keeps the digits of a tiny mismatch loss (1 − ρ² rounds to 1 below ρ ≈ 1e-8)
    ml: t <= 0 ? Infinity : rho < 0.5 ? (-10 * Math.log1p(-rho * rho)) / Math.LN10 + 0 : -10 * Math.log10(t),
    pRefl: 100 * rho * rho,
    pTrans: 100 * t,
    rHigh: z0 * vswr,
    rLow: rho >= 1 ? 0 : z0 / vswr,
  };
}

export interface Uncertainty {
  /** −20·log10(1 − ρsρL): most power relative to the no-interaction value (dB, ≥ 0; +∞ when both reflect totally) */
  up: number;
  /** −20·log10(1 + ρsρL): least (dB, ≤ 0) */
  down: number;
  /** mismatch loss vs available power, best and worst case (dB) */
  mlMin: number;
  mlMax: number;
}

export function uncertainty(rhoS: number, rhoL: number): Uncertainty {
  const p = rhoS * rhoL;
  const num = (1 - rhoS * rhoS) * (1 - rhoL * rhoL);
  return {
    up: p >= 1 ? Infinity : -20 * Math.log10(1 - p),
    down: -20 * Math.log10(1 + p),
    mlMin: num <= 0 ? Infinity : -10 * Math.log10(num / (1 - p) ** 2),
    mlMax: num <= 0 ? Infinity : -10 * Math.log10(num / (1 + p) ** 2),
  };
}
