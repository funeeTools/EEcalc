/**
 * Headphone drive level, power and amplifier limits — equations only (pure, SI in/out).
 *
 * Sensitivity. A headphone is specified by the sound pressure level a 1 kHz sine produces at a reference drive:
 * dB SPL per 1 mW (S_mW) or per 1 V rms (S_V). Pressure is proportional to voltage, so
 *   L = S_V + 20·log₁₀(V / 1 V) = S_mW + 10·log₁₀(P / 1 mW),   P = V² / Z
 * which links the two forms through the impedance: S_V = S_mW + 10·log₁₀(1 mW⁻¹ · 1 V² / Z) = S_mW + 10·log₁₀(1000 Ω / Z).
 * TI OPA1622 datasheet (SBOS727B, 2016), §9.2 “Headphone amplifier” eq. 6 and 7.
 *
 * Programme peaks. A signal of rms level V and crest factor CF (peak/rms) peaks at V·CF; the amplifier must swing
 * that peak without clipping. The sine that just reaches the same peak has rms V·CF/√2, the amplifier’s sine rating.
 *
 * Output impedance. The amplifier is an ideal source V_s behind R_out: V_hp = V_s · Z / (Z + R_out). Where the
 * headphone’s impedance varies with frequency (a bass resonance peak Z_pk), the divider varies with it, and the
 * response changes by 20·log₁₀[(Z_pk/(Z_pk + R_out)) / (Z/(Z + R_out))]. Damping factor DF = Z / R_out.
 *
 * Amplifier limits. Peak swing from the rails (dropout V_od, single-ended or bridged, split or single supply) reuses
 * the power-amplifier page’s rail model; a current limit I_lim caps the headphone voltage at I_lim·Z (the same
 * current flows through R_out and Z).
 *
 * Exposure. NIOSH Criteria for a Recommended Standard: Occupational Noise Exposure, Revised Criteria 1998
 * (DHHS (NIOSH) Publication No. 98-126): 85 dB(A) for 8 h, 3 dB exchange rate → T = 8 h / 2^((L − 85)/3).
 */

import { type Supply, type Topology, maxCleanPower, rails } from '@/calculators/audio-amp-gain/model';

export type { Supply, Topology };

/** dB/V minus dB/mW for an impedance z (Ω): 10·log₁₀(1000/z). */
export const mwToVOffset = (z: number) => 10 * Math.log10(1000 / z);
export const sensVFromMw = (sMw: number, z: number) => sMw + mwToVOffset(z);
export const sensMwFromV = (sV: number, z: number) => sV - mwToVOffset(z);

/** SPL (dB) for an rms voltage v at the headphone, sensitivity sV in dB SPL/V. */
export const splAt = (v: number, sV: number) => sV + 20 * Math.log10(v);
/** rms voltage at the headphone for an SPL l (dB), sensitivity sV in dB SPL/V. */
export const vFor = (l: number, sV: number) => 10 ** ((l - sV) / 20);

/** Fraction of the source voltage that reaches the headphone. */
export const divider = (z: number, rout: number) => z / (z + rout);

/** Response change (dB) at an impedance peak zpk relative to the nominal z, through rout. */
export const deviationDb = (z: number, zpk: number, rout: number) => 20 * Math.log10(divider(zpk, rout) / divider(z, rout));

/** NIOSH REL (98-126): permitted daily duration in hours at level l dB(A); 85 dB(A) → 8 h, halving per 3 dB. */
export const nioshHours = (l: number) => 8 / 2 ** ((l - 85) / 3);

export interface AmpLimit {
  /** Peak source voltage the rails allow (before R_out); ≤ 0 when the dropout eats the rail */
  vsrcPk: number;
  /** Peak headphone voltage set by the swing */
  vSwing: number;
  /** Peak headphone voltage set by the current limit (Infinity without one) */
  vCurrent: number;
  /** The smaller of the two (≥ 0) */
  vPk: number;
  limitedBy: 'swing' | 'current';
}

/** Largest clean peak voltage at the headphone for a rail, dropout, current limit (null = none) and R_out. */
export function ampLimit(rail: number, vdrop: number, z: number, rout: number, ilim: number | null, topo: Topology, sup: Supply): AmpLimit {
  const vsrcPk = maxCleanPower(rail, vdrop, z + rout, topo, sup).vpk;
  const vSwing = Math.max(vsrcPk, 0) * divider(z, rout);
  const vCurrent = ilim != null ? ilim * z : Infinity;
  return { vsrcPk, vSwing, vCurrent, vPk: Math.min(vSwing, vCurrent), limitedBy: vCurrent < vSwing ? 'current' : 'swing' };
}

/** Loaded rail (±V for split supplies, Vcc for single) whose clean swing is exactly a source peak vsrcPk. */
export const railFor = (vsrcPk: number, vdrop: number, topo: Topology, sup: Supply) => rails(vsrcPk, vdrop, topo, sup).rail;
