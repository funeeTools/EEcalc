/**
 * Power-supply ripple filter (post-regulator RC, LC or ferrite bead + C) — pure model (no DOM, SI in/out).
 *
 * Circuit: switcher output = ideal ripple source v_s(t) with output resistance R_src → series element Z_s →
 * node → shunt capacitor Z_c = ESR + jω·ESL + 1/(jωC) ∥ optional damping leg R_d + 1/(jωC_d) ∥ load. Per harmonic:
 *   H(f) = Z_sh / (R_src + Z_s + Z_sh),   Z_sh = Z_c ∥ Z_d ∥ R_load (open for a constant-current load)
 * Damping leg optimum R_d from Erickson & Maksimović 2e §10.4.1 (shared with the EMI filter LC page).
 *
 * Series element:
 *   RC    Z_s = R
 *   LC    Z_s = R_dc + jωL
 *   bead  Z_s = R_DC + ( jωL_b ∥ R_ac ∥ 1/(jωC_par) )
 *         — the equivalent circuit ferrite-bead makers fit to their |Z|(f) curves (Murata, TDK, Würth bead SPICE
 *         models; ADI AN-1368 “Ferrite Bead Demystified”).
 *
 * Input ripple shapes (Fourier series of a waveform with peak-to-peak V_pp, odd harmonics):
 *   sine       a₁ = V_pp/2
 *   parabolic  a_n = 16V_pp/(π³n³)·(−1)^((n−1)/2)  (cosine terms) — capacitive ripple: the integral of a
 *              triangular capacitor current, i.e. a buck with ceramic output capacitors (p-p = ΔI_L/(8·f·C));
 *              for |x| ≤ π/2 the sum is (V_pp/2)(1 − 4x²/π²)
 *   triangle   a_n = 4V_pp/(π²n²)·(−1)^((n−1)/2)   (sine terms) — ESR-dominated ripple ΔI_L·ESR
 *   square     a_n = 2V_pp/(πn)                    (sine terms) — ESL steps or a boost's pulsed current through ESR
 * (any Fourier-series table, e.g. Kreyszig, Advanced Engineering Mathematics, ch. 11).
 * The output waveform is the sum of the filtered harmonics on 256 samples; its extremes are then refined on the
 * continuous sum (golden-section search round the best grid extremes), so the peak-to-peak value is exact for the series.
 */

import { type Cx, abs, add, arg, cx, div, inv } from '@/core/math/complex';

export type Topo = 'rc' | 'lc' | 'bead';
export type Shape = 'sine' | 'parabolic' | 'triangle' | 'square';

export interface RippleParts {
  topo: Topo;
  r: number;
  l: number;
  rdc: number;
  bead: { rdc: number; l: number; rac: number; cpar: number };
  c: number;
  esr: number;
  esl: number;
  rsrc: number;
  /** load resistance; null = constant-current load (no damping) */
  rload: number | null;
  /** damping leg across C; null = none */
  damp: { rd: number; cd: number } | null;
}

const W = (f: number) => 2 * Math.PI * f;

export function zBead(b: RippleParts['bead'], f: number): Cx {
  let y = cx(0, -1 / (W(f) * b.l));
  if (b.rac > 0 && Number.isFinite(b.rac)) y = add(y, cx(1 / b.rac, 0));
  if (b.cpar > 0) y = add(y, cx(0, W(f) * b.cpar));
  return add(cx(b.rdc, 0), inv(y));
}

export function zSeries(p: RippleParts, f: number): Cx {
  if (p.topo === 'rc') return cx(p.r, 0);
  if (p.topo === 'lc') return cx(p.rdc, W(f) * p.l);
  return zBead(p.bead, f);
}

export function zShunt(p: RippleParts, f: number): Cx {
  let y = inv(cx(p.esr, W(f) * p.esl - 1 / (W(f) * p.c)));
  if (p.damp) y = add(y, inv(cx(p.damp.rd, -1 / (W(f) * p.damp.cd))));
  if (p.rload != null) y = add(y, cx(1 / p.rload, 0));
  return inv(y);
}

export function transfer(p: RippleParts, f: number): Cx {
  const zsh = zShunt(p, f);
  return div(zsh, add(add(cx(p.rsrc), zSeries(p, f)), zsh));
}

/** DC gain (resistive divider), 1 for a constant-current load. */
export function dcGain(p: RippleParts): number {
  if (p.rload == null) return 1;
  const rs = p.topo === 'rc' ? p.r : p.topo === 'lc' ? p.rdc : p.bead.rdc;
  return p.rload / (p.rload + rs + p.rsrc);
}

/** Series DC resistance of the filter element. */
export const rSeriesDc = (p: RippleParts) => (p.topo === 'rc' ? p.r : p.topo === 'lc' ? p.rdc : p.bead.rdc);

/** Odd-harmonic amplitudes (signed) of the input ripple, harmonics 1..nMax: a·sin(n·x + ph0). */
export function rippleHarmonics(shape: Shape, vpp: number, nMax: number): { n: number; a: number; ph0: number }[] {
  if (shape === 'sine') return [{ n: 1, a: vpp / 2, ph0: 0 }];
  const out: { n: number; a: number; ph0: number }[] = [];
  for (let n = 1; n <= nMax; n += 2) {
    const sgn = ((n - 1) / 2) % 2 === 0 ? 1 : -1;
    if (shape === 'square') out.push({ n, a: (2 * vpp) / (Math.PI * n), ph0: 0 });
    else if (shape === 'triangle') out.push({ n, a: ((4 * vpp) / (Math.PI ** 2 * n * n)) * sgn, ph0: 0 });
    else out.push({ n, a: ((16 * vpp) / (Math.PI ** 3 * n ** 3)) * sgn, ph0: Math.PI / 2 });
  }
  return out;
}

export const N_HARM = 63;
export const N_SAMPLES = 256;

/** Output waveform over one period (samples) and its peak-to-peak value. */
export function outputWave(p: RippleParts, shape: Shape, vpp: number, fsw: number, samples = N_SAMPLES): { t: number[]; v: number[]; pp: number } {
  const hs = rippleHarmonics(shape, vpp, N_HARM).map((h) => {
    const H = transfer(p, h.n * fsw);
    return { n: h.n, a: h.a * abs(H), ph: arg(H) + h.ph0 };
  });
  const t: number[] = [];
  const v = new Array<number>(samples).fill(0);
  // each harmonic as a phasor rotated by n·2π/samples per sample (no trig in the inner loop)
  for (const h of hs) {
    const step = (2 * Math.PI * h.n) / samples;
    const cs = Math.cos(step);
    const sn = Math.sin(step);
    let re = Math.cos(h.ph);
    let im = Math.sin(h.ph);
    for (let i = 0; i < samples; i++) {
      v[i] += h.a * im;
      const r2 = re * cs - im * sn;
      im = re * sn + im * cs;
      re = r2;
    }
  }
  for (let i = 0; i < samples; i++) t.push(i / samples / fsw);
  // exact extremes: golden-section search on the continuous sum around the best few local extremes of the grid
  // (the grid alone misses narrow peaks of a weakly filtered square wave by a few per cent)
  const at = (x: number) => {
    let sum = 0;
    for (const h of hs) sum += h.a * Math.sin(h.n * x + h.ph);
    return sum;
  };
  const dx = (2 * Math.PI) / samples;
  const extreme = (sign: 1 | -1) => {
    const cand: number[] = [];
    for (let i = 0; i < samples; i++) {
      const a = sign * v[(i - 1 + samples) % samples];
      const b = sign * v[i];
      const c = sign * v[(i + 1) % samples];
      if (b >= a && b >= c) cand.push(i);
    }
    cand.sort((i, j) => sign * (v[j] - v[i]));
    const top = sign * v[cand[0]];
    const span = Math.max(...v) - Math.min(...v);
    let best = -Infinity;
    // only grid extremes within 5 % of the span of the best one can hide the true extreme
    for (const i of cand.slice(0, 3).filter((i) => sign * v[i] >= top - 0.05 * span)) {
      let lo = (i - 1) * dx;
      let hi = (i + 1) * dx;
      const g = (Math.sqrt(5) - 1) / 2;
      for (let k = 0; k < 26; k++) {
        const x1 = hi - g * (hi - lo);
        const x2 = lo + g * (hi - lo);
        if (sign * at(x1) > sign * at(x2)) hi = x2;
        else lo = x1;
      }
      best = Math.max(best, sign * at((lo + hi) / 2), sign * v[i]);
    }
    return sign * best;
  };
  const hi = extreme(1);
  const lo = extreme(-1);
  return { t, v, pp: hi - lo };
}

/** Input waveform (exact shape) at the same sample times. */
export function inputWave(shape: Shape, vpp: number, samples = N_SAMPLES): number[] {
  return Array.from({ length: samples }, (_, i) => {
    const ph = i / samples; // fraction of a period, sine-phase convention
    if (shape === 'sine') return (vpp / 2) * Math.sin(2 * Math.PI * ph);
    if (shape === 'square') return ph < 0.5 ? vpp / 2 : -vpp / 2;
    if (shape === 'parabolic') {
      // peaks at ph = 0 (cosine phase): (V/2)(1 − 4x²/π²) for |x| ≤ π/2, mirrored round x = π
      const x = 2 * Math.PI * (((ph + 0.25) % 1) - 0.25);
      return x <= Math.PI / 2 ? (vpp / 2) * (1 - (4 * x * x) / Math.PI ** 2) : -(vpp / 2) * (1 - (4 * (x - Math.PI) ** 2) / Math.PI ** 2);
    }
    // triangle: 0 at ph = 0 rising to +V/2 at 0.25, −V/2 at 0.75
    const q = (ph + 0.25) % 1;
    return q < 0.5 ? -vpp / 2 + 2 * vpp * q : vpp / 2 - 2 * vpp * (q - 0.5);
  });
}
