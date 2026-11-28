/**
 * Rectangular enclosure (cavity) resonances, slot resonance and ground-stitch spacing — equations (pure, SI in / SI out).
 *
 * Cavity modes of a closed perfectly conducting box a × b × d (x, y, z), filled with a lossless dielectric εr
 * (D. M. Pozar, Microwave Engineering, 4th ed., Wiley, 2012, §6.3; R. F. Harrington, Time-Harmonic
 * Electromagnetic Fields, 1961, §4.3):
 *     f_mnp = c / (2√εr) · √((m/a)² + (n/b)² + (p/d)²)
 * Modes are labelled relative to the z (height, d) axis:
 *     TE_mnp: m, n ≥ 0 not both 0, p ≥ 1;     TM_mnp: m, n ≥ 1, p ≥ 0.
 * So any index triple with at most one zero is a mode; a triple with no zero is a degenerate TE + TM pair; a
 * triple with two or three zeros has no field. The lowest mode uses the two largest dimensions A ≥ B:
 * f₁ = c/(2√εr) · √(1/A² + 1/B²).
 *
 * Mode count. Exact count by enumeration (TE and TM counted separately); for electrically large boxes the
 * asymptotic (Weyl) count N(f) ≈ (8π/3) V f³/v³ − (a + b + d) f/v + 1/2, v = c/√εr (D. A. Hill,
 * Electromagnetic Fields in Cavities, Wiley-IEEE, 2009, §8.2; B. H. Liu, D. C. Chang, M. T. Ma, NBS Tech.
 * Note 1066, 1983).
 *
 * Slot / seam: a slot of length L in a thin wall resonates (and stops shielding) at L = λ/2, f = c/(2L)
 * (H. W. Ott, Electromagnetic Compatibility Engineering, 2009, ch. 6; slot antenna, Babinet).
 * Ground stitching: PCB ground to chassis (and via fences) spaced at most λ/20 of the highest frequency of concern
 * (M. I. Montrose, Printed Circuit Board Design Techniques for EMC Compliance, 2nd ed., IEEE Press, 2000).
 */

import { C_LIGHT } from '@/physics/constants';

export interface Mode {
  m: number;
  n: number;
  p: number;
  f: number;
  te: boolean;
  tm: boolean;
}

export const modeFreq = (m: number, n: number, p: number, a: number, b: number, d: number, er: number) => (C_LIGHT / (2 * Math.sqrt(er))) * Math.sqrt((m / a) ** 2 + (n / b) ** 2 + (p / d) ** 2);

/** Mode existence relative to the z axis (TE: p ≥ 1, m n not both 0; TM: m, n ≥ 1). */
export const modeTypes = (m: number, n: number, p: number) => ({ te: p >= 1 && (m > 0 || n > 0), tm: m >= 1 && n >= 1 });

/** Lowest resonance: the two largest dimensions with index 1, the smallest with index 0. */
export function firstMode(a: number, b: number, d: number, er: number): Mode {
  const dims = [a, b, d];
  const iMin = dims.indexOf(Math.min(a, b, d));
  const idx = [1, 1, 1];
  idx[iMin] = 0;
  const [m, n, p] = idx;
  return { m, n, p, f: modeFreq(m, n, p, a, b, d, er), ...modeTypes(m, n, p) };
}

/** The `count` lowest index triples (each may hold a TE and a TM mode), sorted by frequency. */
export function lowestModes(a: number, b: number, d: number, er: number, count: number): Mode[] {
  // Every triple among the `count` lowest has all indices ≤ count: (m, n, p) with m > count has `count` valid
  // triples (1…count, n, p) below it.
  const out: Mode[] = [];
  for (let m = 0; m <= count; m++)
    for (let n = 0; n <= count; n++)
      for (let p = 0; p <= count; p++) {
        const t = modeTypes(m, n, p);
        if (t.te || t.tm) out.push({ m, n, p, f: modeFreq(m, n, p, a, b, d, er), ...t });
      }
  out.sort((x, y) => x.f - y.f || x.m - y.m || x.n - y.n || x.p - y.p);
  return out.slice(0, count);
}

/** Exact number of modes (TE and TM counted separately) with f_mnp ≤ fMax, or null when the box is too large to enumerate. */
export function countModes(a: number, b: number, d: number, er: number, fMax: number, budget = 1e6): number | null {
  const k = (2 * fMax * Math.sqrt(er)) / C_LIGHT; // (m/a)² + (n/b)² + (p/d)² ≤ k²
  const mMax = Math.floor(k * a * (1 + 1e-12));
  const nMax = Math.floor(k * b * (1 + 1e-12));
  if ((mMax + 1) * (nMax + 1) > budget) return null;
  let total = 0;
  const k2 = k * k * (1 + 1e-12);
  for (let m = 0; m <= mMax; m++) {
    const rm = k2 - (m / a) ** 2;
    if (rm < 0) break;
    for (let n = 0; n <= nMax; n++) {
      const rn = rm - (n / b) ** 2;
      if (rn < 0) break;
      const pMax = Math.floor(Math.sqrt(rn) * d); // p = 0 … pMax
      // TE: p ≥ 1 and (m, n) ≠ (0, 0); TM: m, n ≥ 1 and p ≥ 0
      if (m > 0 || n > 0) total += pMax;
      if (m > 0 && n > 0) total += pMax + 1;
    }
  }
  return total;
}

/** Weyl's asymptotic mode count with the edge correction (Liu, Chang & Ma; Hill §8.2). */
export function weylCount(a: number, b: number, d: number, er: number, f: number): number {
  const v = C_LIGHT / Math.sqrt(er);
  return Math.max(0, ((8 * Math.PI) / 3) * a * b * d * (f / v) ** 3 - (a + b + d) * (f / v) + 0.5);
}

/** Half-wave resonance of a slot of length L (free space): f = c / 2L. */
export const slotResonance = (len: number) => C_LIGHT / (2 * len);

/** λ/20 spacing at f (free space). */
export const stitchSpacing = (f: number) => C_LIGHT / (20 * f);

export const modeName = (md: Mode) => `${md.te && md.tm ? 'TE/TM' : md.te ? 'TE' : 'TM'}${md.m}${md.n}${md.p}`;
