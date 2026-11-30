/**
 * Prime-focus parabolic reflector — pure model (no DOM), SI in/out, angles in radians.
 *
 * Geometry (paraboloid ρ² = 4F z): f/D = F/D, depth c = D²/(16F), half-angle subtended at the focus
 * θ₀ = 2 atan(D/(4F)); a ray leaving the focus at θ′ meets the dish at r′ = 2F/(1 + cos θ′), radius
 * ρ = 2F tan(θ′/2).
 * Feed: the cosⁿ model G_f(θ′) = 2(n + 1) cosⁿθ′ for θ′ ≤ 90°, 0 behind (Balanis, Antenna Theory §15.4.1;
 * Stutzman & Thiele ch. on reflectors). Its taper at the rim is 10 n log10(cos θ₀) dB; the rim is further from
 * the focus than the vertex, which adds the space attenuation 20 log10((1 + cos θ₀)/2) to the edge illumination.
 *   spillover efficiency     ε_s  = 1 − cos^(n+1) θ₀ (fraction of feed power that hits the dish),
 *   aperture efficiency      ε_ap = cot²(θ₀/2) |∫₀^θ₀ √G_f(θ′) tan(θ′/2) dθ′|²  (illumination × spillover),
 *   illumination (taper)     ε_t  = ε_ap / ε_s.
 * Pattern: aperture field E(ρ) ∝ √G_f(θ′)/r′, radiated by the circular aperture
 * F(u) = ∫₀¹ E(t) J₀(u t) t dt with u = (πD/λ) sin θ (scalar aperture theory, Silver 1949 ch. 6), from which
 * the half-power beamwidth and first sidelobe follow. Uniform illumination gives u₃dB = 1.6163 (58.9° λ/D).
 * Surface error: Ruze, Proc. IEEE 54, 633 (1966): ε_r = exp(−(4π ε/λ)²) for a random rms error ε (normal
 * to the surface, small correlation length).
 * Gain G = ε_ap ε_r ε_other (πD/λ)². Far-field (Fraunhofer) distance 2D²/λ.
 */

export const C0 = 299_792_458;

export const theta0 = (fd: number) => 2 * Math.atan(1 / (4 * fd));
export const depth = (D: number, F: number) => (D * D) / (16 * F);

/**
 * J₀(x) by the trapezoid rule on Bessel's integral (1/π)∫₀^π cos(x sin τ) dτ. For this periodic integrand the
 * error is of the order of J_2N(x), so N = 10 + 0.6|x| points give better than 1e-8 for |x| ≤ 40.
 */
export function besselJ0(x: number): number {
  const N = 10 + Math.ceil(0.6 * Math.abs(x));
  let s = 0.5 * (1 + Math.cos(x * Math.sin(Math.PI))); // τ = 0 and τ = π
  for (let i = 1; i < N; i++) s += Math.cos(x * Math.sin((Math.PI * i) / N));
  return s / N;
}

/** Simpson's rule on [a, b] with an even number of panels. */
function simpson(f: (x: number) => number, a: number, b: number, n = 400): number {
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
  return (s * h) / 3;
}

export interface FeedEff {
  /** half-angle to the rim, rad */
  th0: number;
  spill: number;
  taper: number;
  ap: number;
  /** feed pattern level at the rim, dB (−∞ when the rim is at or behind 90°) */
  feedTaperDb: number;
  /** space attenuation at the rim, dB (≤ 0) */
  spaceDb: number;
  /** edge illumination relative to the centre, dB */
  edgeDb: number;
}

/** Efficiencies of a cosⁿ feed at the focus of a dish with this f/D. */
export function feedEfficiency(n: number, fd: number): FeedEff {
  const th0 = theta0(fd);
  const top = Math.min(th0, Math.PI / 2);
  const I = simpson((t) => Math.cos(t) ** (n / 2) * Math.tan(t / 2), 0, top);
  const cot = 1 / Math.tan(th0 / 2);
  const ap = 2 * (n + 1) * cot * cot * I * I;
  const spill = 1 - Math.cos(top) ** (n + 1);
  const c0 = Math.cos(th0);
  const feedTaperDb = c0 > 0 ? 10 * n * Math.log10(c0) : -Infinity;
  const spaceDb = 20 * Math.log10((1 + c0) / 2);
  return { th0, spill, ap, taper: ap / spill, feedTaperDb, spaceDb, edgeDb: feedTaperDb + spaceDb };
}

/** cosⁿ exponent that puts the feed pattern at `taperDb` (< 0) on the rim; null when the rim is at or past 90°. */
export function exponentForTaper(taperDb: number, fd: number): number | null {
  const c0 = Math.cos(theta0(fd));
  if (!(c0 > 1e-9) || !(taperDb < 0)) return null;
  return taperDb / (10 * Math.log10(c0));
}

/** Normalised aperture field at t = ρ/a (1 at the centre). */
export function apertureField(n: number, fd: number, t: number): number {
  const th = 2 * Math.atan(t * Math.tan(theta0(fd) / 2));
  if (th >= Math.PI / 2) return 0;
  return Math.cos(th) ** (n / 2) * ((1 + Math.cos(th)) / 2);
}

const NT = 100;
/** Far-field amplitude F(u)/F(0) of the aperture distribution. */
export function patternFactory(n: number, fd: number): (u: number) => number {
  const ts = Array.from({ length: NT + 1 }, (_, i) => i / NT);
  const w = ts.map((t, i) => apertureField(n, fd, t) * t * (i === 0 || i === NT ? 1 : i % 2 ? 4 : 2));
  const F = (u: number) => {
    let s = 0;
    for (let i = 0; i <= NT; i++) if (w[i] !== 0) s += w[i] * besselJ0(u * ts[i]);
    return s;
  };
  const F0 = F(0);
  return (u: number) => F(u) / F0;
}

/** u = (πD/λ) sin θ at the half-power point, and the first sidelobe level (dB) and its u. */
export function beamParams(n: number, fd: number): { u3: number; slDb: number | null; uSl: number | null; uNull: number | null } {
  const P = patternFactory(n, fd);
  // −3 dB point: P² falls monotonically from 1 on the main lobe
  let lo = 0;
  let hi = 1;
  while (P(hi) ** 2 > 0.5 && hi < 20) hi += 0.5;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (P(m) ** 2 > 0.5) lo = m;
    else hi = m;
  }
  const u3 = (lo + hi) / 2;
  // first minimum of |P| (a true null, or a shallow shoulder for heavy tapers), refined by golden-section search;
  // the first sidelobe is the next maximum of |P|
  let uNull: number | null = null;
  let slDb: number | null = null;
  let uSl: number | null = null;
  const h = 0.1;
  const A = (x: number) => Math.abs(P(x));
  let b0 = A(u3);
  let b1 = A(u3 + h);
  for (let x = u3 + 2 * h; x <= 30; x += h) {
    const b2 = A(x);
    if (b1 < b0 && b1 <= b2) {
      let lo2 = x - 2 * h;
      let hi2 = x;
      const g = (Math.sqrt(5) - 1) / 2;
      for (let i = 0; i < 40; i++) {
        const m1 = hi2 - g * (hi2 - lo2);
        const m2 = lo2 + g * (hi2 - lo2);
        if (A(m1) < A(m2)) hi2 = m2;
        else lo2 = m1;
      }
      uNull = (lo2 + hi2) / 2;
      break;
    }
    b0 = b1;
    b1 = b2;
  }
  if (uNull != null) {
    let a0 = Math.abs(P(uNull));
    let a1 = Math.abs(P(uNull + h));
    for (let x = uNull + 2 * h; x <= 32; x += h) {
      const a2 = Math.abs(P(x));
      if (a1 >= a0 && a1 > a2) {
        // parabolic refinement of the peak through the three samples
        const den = a0 - 2 * a1 + a2;
        const dx = den !== 0 ? (0.5 * (a0 - a2)) / den : 0;
        uSl = x - h + dx * h;
        slDb = 20 * Math.log10(a1 - 0.25 * (a0 - a2) * dx);
        break;
      }
      a0 = a1;
      a1 = a2;
    }
  }
  return { u3, slDb, uSl, uNull };
}

/** Uniform-aperture half-power u (2 J₁(u)/u = 1/√2). */
export const U3_UNIFORM = 1.6163;

/** Ruze surface-error efficiency. */
export const ruze = (eps: number, lam: number) => Math.exp(-(((4 * Math.PI * eps) / lam) ** 2));

/** Full beamwidth (rad) from the half-power u; null when the aperture is too small for it (u λ/(πD) ≥ 1). */
export function beamwidthFromU(u3: number, D: number, lam: number): number | null {
  const x = (u3 * lam) / (Math.PI * D);
  return x < 1 ? 2 * Math.asin(x) : null;
}
