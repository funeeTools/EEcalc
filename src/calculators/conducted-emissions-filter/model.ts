/**
 * Conducted emissions of a switching converter through a two-stage CM/DM filter into a LISN — equations
 * (pure, SI, complex arithmetic on [re, im] pairs).
 *
 * Noise sources (C. R. Paul, Introduction to EMC 2e, 2006, ch. 6 and §3.2; H. W. Ott, EMC Engineering,
 * 2009, §14.4–14.6 on switching power supplies):
 *  - Differential mode: the converter draws a pulsed (buck, flyback, forward) or triangular-ripple (boost,
 *    PFC) current from its input capacitor C_in. Its harmonics are a current source in parallel with C_in
 *    (ESR, ESL); the part not shunted flows round the two LISNs in series, and each LISN measures half the
 *    line-to-line voltage at its terminals.
 *  - Common mode: the switch node swings V_sw with rise time t_r; its harmonics drive current through the
 *    parasitic capacitance C_p (switch tab to earthed heatsink or chassis) back through the earth and the
 *    two LISNs in parallel. Each LISN measures the common-mode voltage of the lines.
 * Harmonics: trapezoid c_n = 2 X D |sinc(nπD)| |sinc(nπ t_r f_sw)| and its envelope (Paul §3.2);
 * triangle of peak-to-peak ΔI rising for D·T: c_n = ΔI |sin(nπD)| / (π² n² D (1−D)).
 * The receiver reads rms: c_n / √2.
 *
 * LISN: 50 Ω receiver in parallel with the network inductance: 50 µH + 5 Ω (CISPR 16-1-2 V-network, used
 * by CISPR 11/32 and FCC 15.107) or 5 µH (CISPR 25 artificial network). The coupling capacitor to the
 * receiver is left out: its voltage division is calibrated out (VDF) and it changes |Z| by < 0.1 dB above
 * 150 kHz for 0.25 µF.
 *
 * Filter, from the LISN: X-capacitor C_X across the lines, DM inductor L_DM in each line, CM choke L_CM
 * (winding capacitance C_w, core-loss resistance R_p), Y-capacitors C_Y from each line to earth, then the
 * converter's C_in. X and Y capacitors have series ESL. DM sees 2·L_DM (usually the CM choke's leakage)
 * and C_Y/2 line-to-line; CM sees L_CM in series and 2·C_Y to earth. Separate DM inductors would add
 * L_DM/2 to the CM path; that small extra inductance is left out (conservative), because without their own
 * winding capacitance and loss it would make a spurious series resonance with the choke's C_w.
 */

export type Cx = [number, number];
const add = (a: Cx, b: Cx): Cx => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Cx, b: Cx): Cx => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const inv = (a: Cx): Cx => {
  const d = a[0] * a[0] + a[1] * a[1];
  return [a[0] / d, -a[1] / d];
};
const abs = (a: Cx) => Math.sqrt(a[0] * a[0] + a[1] * a[1]);

export type Spectrum = 'envelope' | 'exact';
export type Wave = 'pulse' | 'triangle';

const sinc = (x: number) => (Math.abs(x) < 1e-12 ? 1 : Math.sin(x) / x);

/** One-sided peak amplitude of harmonic n of a unit trapezoid (duty D, rise = fall t_r). */
export function trapezoid(n: number, D: number, tr: number, f0: number, kind: Spectrum): number {
  if (kind === 'exact') return 2 * D * Math.abs(sinc(n * Math.PI * D)) * Math.abs(sinc(n * Math.PI * tr * f0));
  const de = Math.min(D, 1 - D);
  return 2 * de * Math.min(1, 1 / (n * Math.PI * de)) * Math.min(1, 1 / (n * Math.PI * tr * f0));
}

/** One-sided peak amplitude of harmonic n of a unit (peak-to-peak) triangle rising for D·T. */
export function triangle(n: number, D: number, kind: Spectrum): number {
  const s = kind === 'exact' ? Math.abs(Math.sin(n * Math.PI * D)) : Math.min(1, n * Math.PI * Math.min(D, 1 - D));
  return s / (Math.PI * Math.PI * n * n * D * (1 - D));
}

export interface Net {
  /** LISN inductance (50 µH or 5 µH) and its series resistance (5 Ω or 0) */
  lisnL: number;
  lisnR: number;
  cin: number;
  esr: number;
  esl: number;
  cp: number;
  lCm: number;
  cw: number;
  rp: number;
  cY: number;
  lDm: number;
  cX: number;
  capEsl: number;
}

/** One LISN: 50 Ω receiver ∥ (R_s + jωL); R_s = 5 Ω for the CISPR 16 50 µH network, 0 for the 5 µH AN */
export function zLisn(w: number, L: number, rs = 0): Cx {
  return inv(add([1 / 50, 0], inv([rs, w * L])));
}

/** Capacitor with series ESL; null when not fitted (C = 0). */
function zCap(w: number, c: number, esl: number): Cx | null {
  return c > 0 ? [0, w * esl - 1 / (w * c)] : null;
}

/** CM choke: L ∥ C_w ∥ R_p; 0 when not fitted. */
export function zChoke(w: number, L: number, cw: number, rp: number): Cx {
  if (!(L > 0)) return [0, 0];
  return inv([rp > 0 ? 1 / rp : 0, w * cw - 1 / (w * L)]);
}

/**
 * Two-node ladder: admittance Ya at the source node, series impedance Zs, admittance Yb at the load node,
 * unit current injected at the source node. Returns the load-node voltage.
 */
function ladder(Ya: Cx, Zs: Cx, Yb: Cx): Cx {
  if (abs(Zs) < 1e-300) return inv(add(Ya, Yb));
  // V_b = I · (1/Zs) / ((Ya + Ys)(Yb + Ys) − Ys²) = I / (Zs·Ya·Yb + Ya + Yb)
  return inv(add(add(mul(Zs, mul(Ya, Yb)), Ya), Yb));
}

/** |V_LISN| per ampere of DM noise current (Ω), at ω. */
export function dmTransfer(w: number, n: Net): number {
  const zl = zLisn(w, n.lisnL, n.lisnR);
  let Ya = inv([n.esr, w * n.esl - 1 / (w * n.cin)]);
  const zy = zCap(w, n.cY, n.capEsl);
  if (zy) Ya = add(Ya, inv([2 * zy[0], 2 * zy[1]])); // the two Y capacitors in series across the lines
  const Zs: Cx = [0, 2 * w * n.lDm];
  let Yb = inv([2 * zl[0], 2 * zl[1]]); // the two LISNs in series round the loop
  const zx = zCap(w, n.cX, n.capEsl);
  if (zx) Yb = add(Yb, inv(zx));
  return abs(ladder(Ya, Zs, Yb)) / 2; // each LISN measures half the line-to-line voltage
}

/** |V_LISN| per volt of switch-node (CM) voltage, at ω. */
export function cmTransfer(w: number, n: Net): number {
  const zl = zLisn(w, n.lisnL, n.lisnR);
  const zp: Cx = [0, -1 / (w * n.cp)];
  let Ya = inv(zp);
  const zy = zCap(w, n.cY, n.capEsl);
  if (zy) Ya = add(Ya, inv([zy[0] / 2, zy[1] / 2])); // the two Y capacitors in parallel to earth
  const Zs = zChoke(w, n.lCm, n.cw, n.rp);
  const Yb = inv([zl[0] / 2, zl[1] / 2]); // the two LISNs in parallel
  // a voltage source behind Z_p is a current V/Z_p into the source node
  return abs(mul(ladder(Ya, Zs, Yb), inv(zp)));
}

/** Insertion loss (dB) of the filter for DM or CM at ω: unfiltered / filtered LISN voltage. */
export function insertionLoss(w: number, n: Net, mode: 'dm' | 'cm'): number {
  const bare: Net = { ...n, lCm: 0, cY: 0, lDm: 0, cX: 0 };
  const t = mode === 'dm' ? dmTransfer : cmTransfer;
  return 20 * Math.log10(t(w, bare) / t(w, n));
}

/**
 * Corner-frequency rule for a two-element LC filter rolling off at 40 dB/decade (TI AN-2162, eq. 5):
 * attenuation A (dB) at frequency f needs a corner at or below f·10^(−A/40); then L·C = 1/(2π f_c)².
 */
export const cornerFreq = (att: number, f: number) => f * 10 ** (-att / 40);
export const lcProduct = (fc: number) => 1 / (2 * Math.PI * fc) ** 2;

/** dBµV of a harmonic of one-sided peak amplitude v (the receiver reads rms). */
export const dBuVpk = (v: number) => 20 * Math.log10(v / Math.SQRT2 / 1e-6);

/** Y-capacitor leakage (touch) current, both Y capacitors from line to earth (open-neutral worst case). */
export const leakage = (vac: number, fLine: number, cY: number) => 2 * Math.PI * fLine * vac * 2 * cY;

export type Part = 'lCm' | 'cY' | 'lDm' | 'cX';

/**
 * Fast evaluator for the part solves: everything in the network except part `key` is precomputed per
 * harmonic, and the returned function gives max_n weight_n·|V_LISN,n| for a value x of that part (same
 * equations as dmTransfer / cmTransfer, rearranged so only the part's own term is recomputed).
 * amps: source amplitude per harmonic (DM current or switch-node voltage); weights: 1 / (limit as a voltage).
 */
export function partSweep(n: Net, key: Part, fs: number[], weights: number[]): (x: number) => number {
  const dm = key === 'lDm' || key === 'cX';
  const K = fs.length;
  const w = fs.map((f) => 2 * Math.PI * f);
  const Ya: Cx[] = new Array(K);
  const Yb: Cx[] = new Array(K);
  const Zs: Cx[] = new Array(K);
  const src: number[] = new Array(K);
  for (let i = 0; i < K; i++) {
    const wi = w[i];
    const zl = zLisn(wi, n.lisnL, n.lisnR);
    if (dm) {
      let ya = inv([n.esr, wi * n.esl - 1 / (wi * n.cin)]);
      const zy = zCap(wi, n.cY, n.capEsl);
      if (zy) ya = add(ya, inv([2 * zy[0], 2 * zy[1]]));
      let yb = inv([2 * zl[0], 2 * zl[1]]);
      const zx = key === 'cX' ? null : zCap(wi, n.cX, n.capEsl);
      if (zx) yb = add(yb, inv(zx));
      Ya[i] = ya;
      Yb[i] = yb;
      Zs[i] = key === 'lDm' ? [0, 0] : [0, 2 * wi * n.lDm];
      src[i] = weights[i] / 2;
    } else {
      const zp: Cx = [0, -1 / (wi * n.cp)];
      let ya = inv(zp);
      const zy = key === 'cY' ? null : zCap(wi, n.cY, n.capEsl);
      if (zy) ya = add(ya, inv([zy[0] / 2, zy[1] / 2]));
      Ya[i] = ya;
      Yb[i] = inv([zl[0] / 2, zl[1] / 2]);
      Zs[i] = key === 'lCm' ? [0, 0] : zChoke(wi, n.lCm, n.cw, n.rp);
      src[i] = weights[i] * (wi * n.cp); // |1/Z_p|
    }
  }
  // hot loop in plain scalars (no allocation): V = 1 / (Zs·Ya·Yb + Ya + Yb)
  const yar = Ya.map((c) => c[0]);
  const yai = Ya.map((c) => c[1]);
  const ybr = Yb.map((c) => c[0]);
  const ybi = Yb.map((c) => c[1]);
  const zsr = Zs.map((c) => c[0]);
  const zsi = Zs.map((c) => c[1]);
  const gw = rpG(n.rp);
  const cw = n.cw;
  const esl = n.capEsl;
  const mode = key === 'lDm' ? 0 : key === 'lCm' ? 1 : key === 'cX' ? 2 : 3;
  return (x: number) => {
    let worst2 = 0;
    for (let i = 0; i < K; i++) {
      const wi = w[i];
      const ar = yar[i];
      let ai = yai[i];
      const br = ybr[i];
      let bi = ybi[i];
      let zr = zsr[i];
      let zi = zsi[i];
      if (mode === 0) {
        zi = 2 * wi * x;
      } else if (mode === 1) {
        if (x > 0) {
          // 1 / (G + j(ωC_w − 1/(ωL)))
          const yi = wi * cw - 1 / (wi * x);
          const d = gw * gw + yi * yi;
          zr = gw / d;
          zi = -yi / d;
        }
      } else if (mode === 2) {
        if (x > 0) bi -= 1 / (wi * esl - 1 / (wi * x));
      } else if (x > 0) ai -= 2 / (wi * esl - 1 / (wi * x));
      // P = Ya·Yb ; T = Zs·P + Ya + Yb ; |V| = src / |T|
      const pr = ar * br - ai * bi;
      const pi = ar * bi + ai * br;
      const tr = zr * pr - zi * pi + ar + br;
      const ti = zr * pi + zi * pr + ai + bi;
      const v2 = (src[i] * src[i]) / (tr * tr + ti * ti);
      if (v2 > worst2) worst2 = v2;
    }
    return Math.sqrt(worst2);
  };
}

const rpG = (rp: number) => (rp > 0 ? 1 / rp : 0);
