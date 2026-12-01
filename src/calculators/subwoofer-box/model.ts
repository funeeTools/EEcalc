/**
 * Subwoofer box (sealed / vented) from Thiele–Small parameters — equations only (pure, SI in/out).
 *
 * Sealed (closed) box, R. H. Small, “Closed-box loudspeaker systems, Part I: Analysis”, J. Audio Eng. Soc.
 * 20(10), 798–808 (1972): α = Vas/Vb, Qtc = Qts √(1 + α), fc = fs √(1 + α); second-order high-pass
 * G(s) = s²Tc² / (s²Tc² + sTc/Qtc + 1), f3/fc = √[(1/Qtc² − 2 + √((1/Qtc² − 2)² + 4)) / 2].
 *
 * Vented box with leakage losses QL, R. H. Small, “Vented-box loudspeaker systems, Part I: Small-signal
 * analysis”, J. Audio Eng. Soc. 21(5), 363–372 (1973): h = fb/fs, T0 = 1/(2π√(fs fb)),
 *   G(s) = s⁴T0⁴ / (s⁴T0⁴ + a1 s³T0³ + a2 s²T0² + a3 sT0 + 1),
 *   a1 = (QL + hQt)/(√h QL Qt), a2 = (h + (α + 1 + h²) QL Qt)/(h QL Qt), a3 = (hQL + Qt)/(√h QL Qt).
 * |G|² = u⁸ / (u⁸ + A1 u⁶ + A2 u⁴ + A3 u² + 1) with A1 = a1² − 2a2, A2 = a2² + 2 − 2a1a3, A3 = a3² − 2a2.
 * Alignments (A. N. Thiele, “Loudspeakers in vented boxes”, JAES 19(5), 382–392 and 19(6), 471–483, 1971):
 *   QB3 (quasi-Butterworth 3rd order, low Qt): A1 = A2 = 0, A3 ≥ 0 — reproduces Scan-Speak Technical Note 07
 *     (2020) to its printed digits; B4: A1 = A2 = A3 = 0; C4 (Chebyshev, higher Qt): equal-ripple 4th-order
 *     high-pass mapped onto a1…a3.
 * Port (Helmholtz resonator): fb = (c/2π) √(Ap / (Vb L_eff)), L_eff = Lv + k r (per port, Ap = total area);
 *   end corrections: flanged end 8/(3π) r ≈ 0.849 r (Rayleigh), free end 0.6133 r (Levine & Schwinger 1948);
 *   L. L. Beranek & T. J. Mellow, Acoustics: Sound Fields and Transducers (2012), ch. 4.
 * Port velocity and displacement-limited output from the same circuit: U_port = U_out / (s²Tb²) and
 *   cone volume displacement Sd·x = U_out (s²Tb² + sTb/QL + 1) / (s³Tb²), U_out = K G(s)/s (K: passband
 *   volume acceleration). Half-space SPL at 1 m: p = ρ K |G| / 2π. Peak port air velocity guideline: about 5 % of c
 *   (Small, “Vented-box loudspeaker systems Part II: Large-signal analysis”, JAES 21(6), 1973).
 */

export { soundSpeed } from '@/calculators/rt60/model';

/** Density of dry air at 101.325 kPa, kg/m³ (ideal gas, R = 287.05 J/(kg·K)). */
export const airDensity = (tempC: number) => 101325 / (287.05 * (tempC + 273.15));

// ── sealed ─────────────────────────────────────────────────────────────────────

export const sealedQtc = (qts: number, vas: number, vb: number) => qts * Math.sqrt(1 + vas / vb);
export const sealedFc = (fs: number, vas: number, vb: number) => fs * Math.sqrt(1 + vas / vb);
/** Box volume giving a target Qtc (needs Qtc > Qts). */
export const sealedVb = (qts: number, vas: number, qtc: number) => vas / ((qtc / qts) ** 2 - 1);
/** −3 dB frequency of the 2nd-order high-pass, as a multiple of fc. */
export function sealedF3Ratio(qtc: number): number {
  const a = 1 / (qtc * qtc) - 2;
  return Math.sqrt((a + Math.sqrt(a * a + 4)) / 2);
}

// ── complex helpers (no allocation-heavy library) ─────────────────────────────

type C = [number, number];
const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a: C, b: C): C => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
const cabs = (a: C) => Math.hypot(a[0], a[1]);

// ── vented ─────────────────────────────────────────────────────────────────────

export function ventCoeffs(h: number, alpha: number, qt: number, ql: number): [number, number, number] {
  const sq = Math.sqrt(h);
  return [(ql + h * qt) / (sq * ql * qt), (h + (alpha + 1 + h * h) * ql * qt) / (h * ql * qt), (h * ql + qt) / (sq * ql * qt)];
}

export function ventA(h: number, alpha: number, qt: number, ql: number): [number, number, number] {
  const [a1, a2, a3] = ventCoeffs(h, alpha, qt, ql);
  return [a1 * a1 - 2 * a2, a2 * a2 + 2 - 2 * a1 * a3, a3 * a3 - 2 * a2];
}

export interface Box {
  kind: 'sealed' | 'vented';
  fs: number;
  qts: number;
  vas: number;
  vb: number;
  /** vented only */
  fb?: number;
  ql?: number;
}

/** Complex response G(jω) (high-frequency asymptote 1). */
export function response(b: Box, f: number): C {
  if (b.kind === 'sealed') {
    const fc = sealedFc(b.fs, b.vas, b.vb);
    const q = sealedQtc(b.qts, b.vas, b.vb);
    const u = f / fc;
    // s = ju: s² / (s² + s/Q + 1)
    return cdiv([-u * u, 0], [1 - u * u, u / q]);
  }
  const fb = b.fb!;
  const [a1, a2, a3] = ventCoeffs(fb / b.fs, b.vas / b.vb, b.qts, b.ql!);
  const u = f / Math.sqrt(b.fs * fb);
  const u2 = u * u;
  // s = ju: s⁴ = u⁴, s³ = −j u³, s² = −u², s = j u
  return cdiv([u2 * u2, 0], [u2 * u2 - a2 * u2 + 1, -a1 * u2 * u + a3 * u]);
}

export const responseDb = (b: Box, f: number) => 20 * Math.log10(cabs(response(b, f)));

/** −3 dB frequency (first crossing below the passband), Hz. */
export function f3(b: Box): number {
  const g2 = (f: number) => cabs(response(b, f)) ** 2 - 0.5;
  let f = b.fs * 40;
  while (g2(f) >= 0 && f > b.fs * 1e-3) f /= 1.02;
  let lo = f;
  let hi = f * 1.02;
  for (let i = 0; i < 100; i++) {
    const m = Math.sqrt(lo * hi);
    if (g2(m) < 0) lo = m;
    else hi = m;
  }
  return Math.sqrt(lo * hi);
}

/** Largest deviation of the response above 0 dB (a peak or ripple), dB. */
export function peakDb(b: Box): number {
  let pk = 0;
  for (let i = 0; i <= 400; i++) pk = Math.max(pk, responseDb(b, b.fs * 0.1 * 1000 ** (i / 400)));
  return pk;
}

// ── alignments ────────────────────────────────────────────────────────────────

const bisect = (g: (x: number) => number, a: number, b: number, n = 200) => {
  let ga = g(a);
  for (let i = 0; i < n; i++) {
    const m = (a + b) / 2;
    const gm = g(m);
    if (gm > 0 === ga > 0) {
      a = m;
      ga = gm;
    } else b = m;
  }
  return (a + b) / 2;
};

/** QB3: A1 = A2 = 0 for a given Qt and QL. Returns h, α (or null when no root). */
export function qb3(qt: number, ql: number): { h: number; alpha: number } | null {
  const alphaOf = (h: number) => {
    const a1 = ventCoeffs(h, 1, qt, ql)[0];
    const a2 = (a1 * a1) / 2; // A1 = 0
    return ((a2 * h * ql * qt - h) / (ql * qt)) - 1 - h * h;
  };
  const g = (h: number) => ventA(h, alphaOf(h), qt, ql)[1];
  let x = 0.3;
  let gx = g(x);
  for (let i = 0; i < 500; i++) {
    const y = x * 1.01;
    const gy = g(y);
    if (gx * gy <= 0) {
      const h = bisect(g, x, y);
      return { h, alpha: alphaOf(h) };
    }
    x = y;
    gx = gy;
  }
  return null;
}

/** Monic 4th-order Chebyshev high-pass with ripple ε, frequency-normalised so the constant term is 1: [b1, b2, b3]. */
export function chebHp(eps: number): [number, number, number] {
  const v = Math.asinh(1 / eps) / 4;
  let p: C[] = [[1, 0]];
  for (let k = 1; k <= 4; k++) {
    const th = ((2 * k - 1) * Math.PI) / 8;
    const pole: C = [-Math.sinh(v) * Math.sin(th), Math.cosh(v) * Math.cos(th)];
    const r = cdiv([1, 0], pole); // high-pass root 1/p
    // p · (s − r), coefficients highest power first
    const q: C[] = [...p.map((z): C => [z[0], z[1]]), [0, 0]];
    for (let i = 1; i < q.length; i++) {
      const t = cmul(p[i - 1], r);
      q[i] = [q[i][0] - t[0], q[i][1] - t[1]];
    }
    p = q;
  }
  // p: [s⁴, s³, s², s, 1] coefficients
  const c = p.map((z) => z[0]);
  const lam = c[4] ** 0.25;
  return [c[1] / lam, c[2] / lam ** 2, c[3] / lam ** 3];
}

/** Map a monic normalised polynomial (b1, b2, b3) onto (h, α, Qt) for a given QL. */
export function mapPoly(b: [number, number, number], ql: number): { h: number; alpha: number; qt: number } | null {
  const [b1, b2, b3] = b;
  const x0 = Math.sqrt(b3 / b1);
  const F = (x: number) => x * x * (b1 - x / ql) + 1 / (x * ql) - b3;
  let x: number | null = null;
  if (!Number.isFinite(ql)) x = x0;
  else {
    // the physical root is the one nearest x0 (the lossless answer)
    for (let k = 0; k < 600 && x == null; k++) {
      for (const sgn of [1, -1]) {
        const a = x0 * 1.002 ** (sgn * k);
        const c = x0 * 1.002 ** (sgn * (k + 1));
        if (F(a) * F(c) <= 0) {
          x = bisect(F, a, c);
          break;
        }
      }
    }
  }
  if (x == null || !(x > 0)) return null;
  const q = x * (b1 - (Number.isFinite(ql) ? x / ql : 0));
  if (!(q > 0)) return null;
  const h = x * x;
  const alpha = (b2 - (Number.isFinite(ql) ? q / ql : 0)) * h - 1 - h * h;
  return { h, alpha, qt: 1 / q };
}

export const C4_EPS_MAX = 1; // 3.01 dB ripple
export const rippleDb = (eps: number) => 10 * Math.log10(1 + eps * eps);

/**
 * Largest ripple ε ≤ C4_EPS_MAX for which the Chebyshev polynomial maps onto a real vented box at this QL
 * (with heavy losses, QL ≈ 3, the mapping stops working below ε = 1). Bisection on log ε between a working
 * and a failing value.
 */
export function c4EpsMax(ql: number): number {
  const ok = (e: number) => {
    const r = mapPoly(chebHp(e), ql);
    return !!r && r.alpha > 0 && r.h > 0 && r.qt > 0;
  };
  if (ok(C4_EPS_MAX)) return C4_EPS_MAX;
  let lo = Math.log(1e-12);
  let hi = Math.log(C4_EPS_MAX);
  if (!ok(Math.exp(lo))) return 0;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (ok(Math.exp(m))) lo = m;
    else hi = m;
  }
  return Math.exp(lo);
}

/** Qt at the B4 point (where QB3 and C4 meet) for a given QL. */
export const qtB4 = (ql: number) => mapPoly(chebHp(1e-12), ql)?.qt ?? 0.3827;

export interface Alignment {
  name: 'QB3' | 'B4' | 'C4';
  h: number;
  alpha: number;
  /** C4 ripple ε (0 for QB3/B4) */
  eps: number;
  /** QB3 “B” = A3 */
  b: number;
}

/** Thiele alignment for a driver Qt and box QL: QB3 below the B4 point, C4 above; null when Qt is too high. */
export function align(qt: number, ql: number): Alignment | null {
  const qb4 = qtB4(ql);
  if (qt <= qb4) {
    const r = qb3(qt, ql);
    if (!r || !(r.alpha > 0)) return null;
    const b = ventA(r.h, r.alpha, qt, ql)[2];
    return { name: b < 1e-3 ? 'B4' : 'QB3', h: r.h, alpha: r.alpha, eps: 0, b };
  }
  const qtOf = (e: number) => mapPoly(chebHp(e), ql)?.qt ?? NaN;
  const eMax = c4EpsMax(ql);
  if (!(eMax > 0) || !(qtOf(eMax) >= qt)) return null;
  // Qt grows with ε: solve on log ε
  let lo = Math.log(1e-12);
  let hi = Math.log(eMax);
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if (qtOf(Math.exp(m)) < qt) lo = m;
    else hi = m;
  }
  const eps = Math.exp((lo + hi) / 2);
  const r = mapPoly(chebHp(eps), ql);
  if (!r || !(r.alpha > 0)) return null;
  return { name: 'C4', h: r.h, alpha: r.alpha, eps, b: 0 };
}

/** Largest Qt a C4 alignment within the ripple limit can take. */
export const qtMaxC4 = (ql: number) => {
  const e = c4EpsMax(ql);
  return e > 0 ? mapPoly(chebHp(e), ql)?.qt ?? 0 : 0;
};

// ── port ────────────────────────────────────────────────────────────────────

export const END_CORR = { flangedFree: 0.8488 + 0.6133, bothFlanged: 2 * 0.8488, bothFree: 2 * 0.6133 } as const;
export type EndKind = keyof typeof END_CORR;

/** Effective acoustic length for a tuning: L_eff = c² Ap / (4π² fb² Vb). */
export const portLeff = (c: number, ap: number, fb: number, vb: number) => (c * c * ap) / (4 * Math.PI ** 2 * fb * fb * vb);

/** Tuning frequency of a box with ports of physical length lv. */
export const tuning = (c: number, ap: number, vb: number, leff: number) => (c / (2 * Math.PI)) * Math.sqrt(ap / (vb * leff));

// ── large signal: Xmax-limited drive ─────────────────────────────────────────

export interface LargeSignal {
  /** passband volume acceleration at the Xmax limit, m³/s² */
  k: number;
  /** frequency of the excursion peak that sets the limit */
  fx: number;
  /** half-space SPL at 1 m in the passband at that drive, dB */
  spl: number;
  /** peak port velocity, m/s, and where */
  vPort: number;
  fv: number;
}

/** Peak cone excursion per unit K (m per m³/s²) at f. */
export function excursionPerK(b: Box, sd: number, f: number): number {
  const w = 2 * Math.PI * f;
  const g = response(b, f);
  if (b.kind === 'sealed') return cabs(g) / (w * w * sd);
  const tb = 1 / (2 * Math.PI * b.fb!);
  const num: C = [1 - w * w * tb * tb, (w * tb) / b.ql!];
  // (s²Tb² + sTb/QL + 1) / (s⁴ Tb²) with s⁴ = ω⁴
  return cabs(cmul(g, num)) / (w ** 4 * tb * tb * sd);
}

/** Peak port volume velocity per unit K at f (m³/s per m³/s²). */
export function portFlowPerK(b: Box, f: number): number {
  const w = 2 * Math.PI * f;
  const tb = 1 / (2 * Math.PI * b.fb!);
  return cabs(response(b, f)) / (w ** 3 * tb * tb);
}

/**
 * Drive at which the cone just reaches Xmax: the excursion maximum is taken over f ≥ fb for a vented box
 * (a subsonic high-pass at fb assumed) and over f ≥ fc/10 for a sealed box: below fc the excursion levels off
 * to a plateau, and at fc/10 it is within about 1 % of its DC value for Qtc ≥ 0.5.
 */
export function largeSignal(b: Box, sd: number, xmax: number, ap: number, rho: number): LargeSignal {
  const fLo = b.kind === 'vented' ? b.fb! : sealedFc(b.fs, b.vas, b.vb) / 10;
  let xPk = 0;
  let fx = fLo;
  for (let i = 0; i <= 600; i++) {
    const f = fLo * 100 ** (i / 600);
    const x = excursionPerK(b, sd, f);
    if (x > xPk) {
      xPk = x;
      fx = f;
    }
  }
  const k = xmax / xPk;
  const spl = 20 * Math.log10((rho * k) / (2 * Math.PI) / Math.SQRT2 / 20e-6);
  let vPort = 0;
  let fv = 0;
  if (b.kind === 'vented' && ap > 0)
    for (let i = 0; i <= 600; i++) {
      const f = b.fb! * 0.25 * 40 ** (i / 600);
      const v = (k * portFlowPerK(b, f)) / ap;
      if (v > vPort) {
        vPort = v;
        fv = f;
      }
    }
  return { k, fx, spl, vPort, fv };
}
