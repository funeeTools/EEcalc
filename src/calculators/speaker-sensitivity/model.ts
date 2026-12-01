/**
 * Loudspeaker sensitivity, SPL at a distance and power for a target level — equations only (pure, SI in/out).
 *
 * Sensitivity is the on-axis SPL at 1 m (far-field value referred back to 1 m) for a reference drive:
 *   S_W   dB SPL for 1 W into the nominal impedance Z,
 *   S_2.83 dB SPL for 2.83 V rms (≈ √8 V, i.e. 1 W into 8 Ω).
 * Pressure is proportional to the drive voltage, so with P = V²/Z
 *   S_2.83 = S_W + 10·log₁₀(2.83² / Z)          (2.83 V into 8 Ω is 1.0011 W, +0.005 dB)
 *
 * Level at distance d for an electrical power P per speaker (point source, far field, free field):
 *   L = S_W + 10·log₁₀(P / 1 W) − 20·log₁₀(d / 1 m) + G_N + G_b
 * Inverse-square law: JBL Professional, Sound System Design Reference Manual (1999), ch. 2 “Inverse square
 * relationships” (−6 dB per doubling of distance; worked examples 113 dB → 83.5 dB at 30 m, 118 dB + 20 dB − 42 dB
 * = 96 dB at 120 m); L. L. Beranek, T. J. Mellow, Acoustics: Sound Fields and Transducers (2012), ch. 4.
 *
 * N identical speakers each fed P at about the same distance (G_N):
 *   uncorrelated / random phase (power sum):   +10·log₁₀ N
 *   in phase, path differences ≪ λ (pressure sum): +20·log₁₀ N
 * JBL SSDRM ch. 2 “Adding power levels in dB” (power sum); the pressure sum follows from adding equal in-phase
 * pressures (Beranek & Mellow ch. 4).
 *
 * G_b is a user placement correction (boundary loading, room gain), 0 dB when the speaker is used as measured.
 *
 * Programme headroom: a signal of average power P and crest factor CF (peak/rms) peaks at CF·√(P·Z); the sine that
 * reaches the same peak has power P·CF²/2, which is the amplifier sine rating needed per speaker.
 */

/** Reference voltage of the “2.83 V” sensitivity, V rms. */
export const V_REF = 2.83;

/** dB per 2.83 V minus dB per 1 W for a nominal impedance z (Ω). */
export const wToVOffset = (z: number) => 10 * Math.log10((V_REF * V_REF) / z);
export const sensVFromW = (sW: number, z: number) => sW + wToVOffset(z);
export const sensWFromV = (sV: number, z: number) => sV - wToVOffset(z);

export type SumMode = 'power' | 'coherent';

/** Level gain of N equal speakers: power (incoherent) or pressure (coherent) summation. */
export const sumGain = (n: number, mode: SumMode) => (mode === 'coherent' ? 20 : 10) * Math.log10(n);

/** Everything except the power and distance terms: S_W + G_N + G_b. */
export const base = (sW: number, n: number, mode: SumMode, gb: number) => sW + sumGain(n, mode) + gb;

export const splAt = (sW: number, p: number, d: number, n: number, mode: SumMode, gb: number) => base(sW, n, mode, gb) + 10 * Math.log10(p) - 20 * Math.log10(d);
export const powerFor = (L: number, sW: number, d: number, n: number, mode: SumMode, gb: number) => 10 ** ((L - base(sW, n, mode, gb) + 20 * Math.log10(d)) / 10);
export const distanceFor = (L: number, sW: number, p: number, n: number, mode: SumMode, gb: number) => 10 ** ((base(sW, n, mode, gb) + 10 * Math.log10(p) - L) / 20);

/** Sine power whose peak equals that of a programme of average power p and crest factor cfDb (dB). */
export const sineRatingFor = (p: number, cfDb: number) => (p * 10 ** (cfDb / 10)) / 2;
