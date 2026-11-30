/**
 * Antenna beamwidth ↔ directivity, aperture size for a beamwidth, beam footprint and uniform linear arrays.
 * Pure functions, angles in degrees unless a name ends in `Rad`, lengths in metres.
 *
 * Sources
 * - Kraus & Marhefka, *Antennas* (3rd ed.), §2-… / Balanis, *Antenna Theory* (4th ed.) §2.7: D ≈ 4π/(Θ₁Θ₂) = 41 253/(Θ₁°Θ₂°).
 * - Tai & Pereira, “An approximate formula for calculating the directivity of an antenna”, IEEE Trans. AP-24 (1976)
 *   p. 235 (Balanis §2.7): D ≈ 32 ln2/(Θ₁² + Θ₂²) = 72 815/(Θ₁°² + Θ₂°²) (the 72 815 is 32 ln2·(180/π)², computed here).
 * - ITU-R F.1336-5 (01/2019) Annex 1 eq. (5a): omnidirectional D = 191.0√(0.818 + 1/θ₃) − 172.4 (Pozar’s fit for a cosᵐ
 *   elevation pattern); Annex 2 eqs. (21)–(23a): sector with a Gaussian elevation beam and a flat azimuth sector,
 *   D = 38 750/(φ_s θ₃)·exp(θ₃²/36 400) — re-derived below (`sectorD`) and checked by quadrature.
 * - McDonald’s omnidirectional form D ≈ 101/(θ° − 0.0027θ°²), quoted in Balanis §2.7 (taken from a secondary copy; see NOTES).
 * - Line-source and circular-aperture patterns (Balanis ch. 12 tables; Skolnik *Radar Handbook* ch. 6): uniform sinc,
 *   cosine cos(πu)/(1 − 4u²), cosine² sinc(u)/(1 − u²), circular (1 − r²)ⁿ → 2ⁿ⁺¹(n+1)! J_{n+1}(x)/x^{n+1}; Taylor n̄ line
 *   source (Taylor 1955; Balanis §7.6) from its product pattern. Half-power points are solved, not tabulated.
 * - Uniform linear array (Balanis ch. 6): AF = sin(Nψ/2)/(N sin(ψ/2)), ψ = kd cos θ + β; exact directivity of isotropic
 *   elements D = N²/(N + 2Σ(N−m) sinc(mkd) cos(mβ)); approximations 2Nd/λ (broadside), 4Nd/λ (endfire).
 */

export const C0 = 299_792_458;
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const LN2 = Math.LN2;

// ───────────────────────── beamwidth ↔ directivity

export type FormulaId = 'kraus' | 'tai' | 'sector' | 'pozar' | 'mcdonald' | 'omniGauss';
export const DIRECTIONAL: FormulaId[] = ['kraus', 'tai', 'sector'];
export const OMNI: FormulaId[] = ['pozar', 'mcdonald', 'omniGauss'];
export const FORMULA_LABEL: Record<FormulaId, string> = {
  kraus: 'Kraus 41 253/(θ_E θ_H)',
  tai: 'Tai & Pereira 72 815/(θ_E² + θ_H²)',
  sector: 'Sector, Gaussian elevation (ITU-R F.1336)',
  pozar: 'Pozar / ITU-R F.1336 eq. 5a',
  mcdonald: 'McDonald 101/(θ − 0.0027θ²)',
  omniGauss: 'Gaussian elevation (F.1336 eq. 23a)',
};

export const FORMULA_SHORT: Record<FormulaId, string> = { kraus: 'Kraus', tai: 'Tai & Pereira', sector: 'Sector (F.1336)', pozar: 'Pozar', mcdonald: 'McDonald', omniGauss: 'Gaussian (F.1336)' };

/** 41 253 = 4π (180/π)² */
export const KRAUS_K = 4 * Math.PI * R2D * R2D;
/** 72 815 = 32 ln2 (180/π)² */
export const TAI_K = 32 * LN2 * R2D * R2D;

/**
 * Sector with a Gaussian elevation beam U = exp(−4 ln2 (e/θ₃)²) and a flat azimuth sector of width φ_s (F.1336 Annex 2):
 * the average intensity is φ_s/(4π)·√(π/a)·exp(−1/(4a)) with a = 4 ln2/θ₃² (radians), so D = 4π/(φ_s θ₃ √(π/(4 ln2)))·exp(θ₃²/(16 ln2)).
 */
export function sectorD(phiDeg: number, th3Deg: number): number {
  const p = phiDeg * D2R;
  const t = th3Deg * D2R;
  return ((4 * Math.PI) / (p * t * Math.sqrt(Math.PI / (4 * LN2)))) * Math.exp((t * t) / (16 * LN2));
}

/** Directivity (linear) from the −3 dB beamwidths in degrees. Omnidirectional forms use only θ_E (the elevation beamwidth). */
export function directivity(f: FormulaId, thE: number, thH: number): number {
  switch (f) {
    case 'kraus':
      return KRAUS_K / (thE * thH);
    case 'tai':
      return TAI_K / (thE * thE + thH * thH);
    case 'sector':
      return sectorD(thH, thE);
    case 'pozar':
      return 191.0 * Math.sqrt(0.818 + 1 / thE) - 172.4;
    case 'mcdonald':
      return 101 / (thE - 0.0027 * thE * thE);
    case 'omniGauss':
      return sectorD(360, thE);
  }
}

/** Exponent n of a cosⁿ pattern with full −3 dB width θ (degrees, < 180). */
export const cosExp = (thDeg: number) => Math.log(0.5) / Math.log(Math.cos((thDeg * D2R) / 2));
/** Exact directivity of the rotationally symmetric beam U = cosⁿθ (upper hemisphere): 2(n + 1). */
export const cosNDirectional = (thDeg: number) => 2 * (cosExp(thDeg) + 1);

/** ln Γ(x), Lanczos (g = 7, n = 9), |error| < 1e-14 for x > 0. */
export function lgamma(x: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Exact directivity of an omnidirectional cosᵐ(elevation) pattern: D = 2/∫cos^{m+1}e de = 2Γ((m+3)/2)/(√π Γ((m+2)/2)). */
export function cosNOmni(thDeg: number): number {
  const m = cosExp(thDeg);
  return (2 * Math.exp(lgamma((m + 3) / 2) - lgamma((m + 2) / 2))) / Math.sqrt(Math.PI);
}

// ───────────────────────── aperture taper → beamwidth

export type TaperId = 'uniform' | 'cosine' | 'cos2' | 'taylor' | 'circ0' | 'circ1' | 'circ2';
export const CIRCULAR: TaperId[] = ['circ0', 'circ1', 'circ2'];

function besselJ(n: number, x: number): number {
  // power series; fine for |x| ≤ 12 (all half-power points here have x < 3)
  let sum = 0;
  let term = (x / 2) ** n / Math.exp(lgamma(n + 1));
  for (let k = 0; k < 60; k++) {
    sum += term;
    term *= -((x * x) / 4) / ((k + 1) * (k + 1 + n));
    if (Math.abs(term) < 1e-18 * Math.abs(sum)) break;
  }
  return sum;
}
const sinc = (u: number) => (Math.abs(u) < 1e-9 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u));

/** Taylor n̄ line source: zeros u_n = σ√(A² + (n − ½)²) for n < n̄, A = acosh(R)/π, σ = n̄/√(A² + (n̄ − ½)²) (R = voltage SLR). */
export function taylorParams(sllDb: number, nbar: number) {
  const R = 10 ** (sllDb / 20);
  const A = Math.acosh(R) / Math.PI;
  const sigma = nbar / Math.sqrt(A * A + (nbar - 0.5) ** 2);
  const zeros = Array.from({ length: nbar - 1 }, (_, i) => sigma * Math.sqrt(A * A + (i + 0.5) ** 2));
  return { A, sigma, zeros };
}
/** Normalised Taylor pattern sinc(u)·Π(1 − u²/u_n²)/Π(1 − u²/n²). */
export function taylorAF(u: number, sllDb: number, nbar: number): number {
  const { zeros } = taylorParams(sllDb, nbar);
  let v = sinc(u);
  for (let n = 1; n < nbar; n++) {
    const den = 1 - (u * u) / (n * n);
    v *= (1 - (u * u) / (zeros[n - 1] * zeros[n - 1])) / (Math.abs(den) < 1e-12 ? 1e-12 : den);
  }
  return v;
}
/** Taylor taper efficiency 1/(1 + 2ΣF(m)²): F(m) are the Fourier coefficients of the distribution (pattern samples at u = m). */
export function taylorEfficiency(sllDb: number, nbar: number): number {
  const { zeros } = taylorParams(sllDb, nbar);
  let s = 0;
  for (let m = 1; m < nbar; m++) {
    let num = 1;
    for (const z of zeros) num *= 1 - (m * m) / (z * z);
    let den = 1;
    for (let n = 1; n < nbar; n++) if (n !== m) den *= 1 - (m * m) / (n * n);
    const F = ((m % 2 === 1 ? 1 : -1) * num) / (2 * den);
    s += F * F;
  }
  return 1 / (1 + 2 * s);
}

/** Normalised field pattern of a taper vs u = (L/λ) sin θ (line sources) or x = π(D/λ) sin θ (circular). */
export function taperAF(t: TaperId, u: number, sll = 30, nbar = 5): number {
  switch (t) {
    case 'uniform':
      return sinc(u);
    case 'cosine':
      return Math.abs(Math.abs(u) - 0.5) < 1e-9 ? Math.PI / 4 : Math.cos(Math.PI * u) / (1 - 4 * u * u);
    case 'cos2':
      return Math.abs(Math.abs(u) - 1) < 1e-9 ? 0.5 : sinc(u) / (1 - u * u);
    case 'taylor':
      return taylorAF(u, sll, nbar);
    case 'circ0':
      return u < 1e-9 ? 1 : (2 * besselJ(1, u)) / u;
    case 'circ1':
      return u < 1e-9 ? 1 : (8 * besselJ(2, u)) / (u * u);
    case 'circ2':
      return u < 1e-9 ? 1 : (48 * besselJ(3, u)) / u ** 3;
  }
}

/** Half-power point of a taper in its own variable (u for lines, x for circles), by bisection on the main lobe. */
const halfCache = new Map<string, number>();
export function halfPowerU(t: TaperId, sll = 30, nbar = 5): number {
  const key = `${t}|${sll}|${nbar}`;
  const hit = halfCache.get(key);
  if (hit != null) return hit;
  const target = Math.SQRT1_2;
  let lo = 0;
  let hi = CIRCULAR.includes(t) ? 4 : 1.5;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2;
    if (taperAF(t, m, sll, nbar) > target) lo = m;
    else hi = m;
  }
  const v = (lo + hi) / 2;
  if (halfCache.size > 200) halfCache.clear();
  halfCache.set(key, v);
  return v;
}
/** Beam factor k so that sin(θ/2) = k λ / L: lines k = u_h, circles k = x_h/π. */
export function beamFactor(t: TaperId, sll = 30, nbar = 5): number {
  const u = halfPowerU(t, sll, nbar);
  return CIRCULAR.includes(t) ? u / Math.PI : u;
}
/** Aperture-taper efficiency (directivity relative to uniform), per plane for lines, whole aperture for circles. */
export function taperEfficiency(t: TaperId, sll = 30, nbar = 5): number {
  switch (t) {
    case 'uniform':
    case 'circ0':
      return 1;
    case 'cosine':
      return 8 / (Math.PI * Math.PI);
    case 'cos2':
      return 2 / 3;
    case 'taylor':
      return taylorEfficiency(sll, nbar);
    case 'circ1':
      return 3 / 4;
    case 'circ2':
      return 5 / 9;
  }
}
/** Aperture extent (m) for a full −3 dB width θ (deg): L = k λ / sin(θ/2) (scalar pattern, no obliquity factor). */
export const apertureFor = (k: number, lambda: number, thDeg: number) => (k * lambda) / Math.sin((thDeg * D2R) / 2);

// ───────────────────────── footprint

/** −3 dB footprint on a plane square to the axis at slant range R: full widths 2R tan(θ/2). */
export const perpWidth = (R: number, thDeg: number) => 2 * R * Math.tan((thDeg * D2R) / 2);

/**
 * Footprint on flat ground for a beam whose axis meets the ground at grazing angle ε, slant range R along the axis
 * (antenna height h = R sin ε). The near and far −3 dB edges are the rays at ε ± θ/2 below the horizontal;
 * `far` is null when ε − θ/2 ≤ 0 (the upper edge never reaches the ground).
 */
export function groundFootprint(R: number, epsDeg: number, thV: number, thX: number) {
  const e = epsDeg * D2R;
  const h = R * Math.sin(e);
  const x0 = R * Math.cos(e);
  const hi = e + (thV * D2R) / 2;
  const lo = e - (thV * D2R) / 2;
  const near = hi >= Math.PI / 2 ? -h / Math.tan(Math.PI - hi) : h / Math.tan(hi);
  const far = lo > 1e-12 ? h / Math.tan(lo) : null;
  return { h, x0, near, far, length: far == null ? null : far - near, width: perpWidth(R, thX) };
}

// ───────────────────────── uniform linear array

export type ArrayMode = 'broadside' | 'endfire' | 'scan';

/** Progressive phase β (rad) for a beam at θ₀ from the array axis: β = −kd cos θ₀. */
export const arrayBeta = (dLam: number, theta0Deg: number) => -2 * Math.PI * dLam * Math.cos(theta0Deg * D2R);

/** |AF| normalised to 1 at the main beam. */
export function arrayAF(N: number, dLam: number, beta: number, thetaRad: number): number {
  const psi = 2 * Math.PI * dLam * Math.cos(thetaRad) + beta;
  const s = Math.sin(psi / 2);
  if (Math.abs(s) < 1e-12) return 1;
  return Math.abs(Math.sin((N * psi) / 2) / (N * s));
}

/** Exact directivity of N isotropic elements, spacing d/λ, phase β: N²/(N + 2Σ(N − m) sinc(mkd) cos mβ). */
export function arrayDirectivity(N: number, dLam: number, beta: number): number {
  const kd = 2 * Math.PI * dLam;
  let s = N;
  for (let m = 1; m < N; m++) s += 2 * (N - m) * (Math.sin(m * kd) / (m * kd)) * Math.cos(m * beta);
  return (N * N) / s;
}

/** Full −3 dB width (deg) of the main lobe at θ₀ (from the array axis). A lobe that reaches the axis is a cone: twice its half-width. */
export function arrayHPBW(N: number, dLam: number, theta0Deg: number): { hpbw: number; lo: number; hi: number } | null {
  const beta = arrayBeta(dLam, theta0Deg);
  const t0 = theta0Deg * D2R;
  const f = (t: number) => arrayAF(N, dLam, beta, t) - Math.SQRT1_2;
  const edge = (dir: 1 | -1): number | null => {
    // step out from θ₀ until the level falls below −3 dB, then bisect
    const step = Math.min(0.5 * D2R, Math.PI / (40 * N * Math.max(dLam, 0.05)));
    let a = t0;
    for (let t = t0 + dir * step; dir > 0 ? t <= Math.PI + 1e-12 : t >= -1e-12; t += dir * step) {
      const tc = Math.min(Math.max(t, 0), Math.PI);
      if (f(tc) < 0) {
        let lo = a;
        let hi = tc;
        for (let i = 0; i < 80; i++) {
          const m = (lo + hi) / 2;
          if (f(m) > 0) lo = m;
          else hi = m;
        }
        return (lo + hi) / 2;
      }
      a = tc;
    }
    return null;
  };
  const lo = edge(-1);
  const hi = edge(1);
  if (lo == null && hi == null) return null;
  if (lo == null) return { hpbw: 2 * hi! * R2D, lo: 0, hi: hi! * R2D }; // cone around θ = 0
  if (hi == null) return { hpbw: 2 * (Math.PI - lo) * R2D, lo: lo * R2D, hi: 180 };
  return { hpbw: (hi - lo) * R2D, lo: lo * R2D, hi: hi * R2D };
}

/** Grating-lobe directions (deg from the axis): ψ = 2πm, m ≠ 0, inside visible space. */
export function gratingLobes(dLam: number, theta0Deg: number): number[] {
  const out: number[] = [];
  const c0 = Math.cos(theta0Deg * D2R);
  for (let m = -Math.ceil(2 * dLam + 2); m <= Math.ceil(2 * dLam + 2); m++) {
    if (m === 0) continue;
    const c = c0 + m / dLam;
    if (c >= -1 - 1e-12 && c <= 1 + 1e-12) out.push(Math.acos(Math.max(-1, Math.min(1, c))) * R2D);
  }
  return out.sort((a, b) => a - b);
}
/** Largest spacing (λ) with no grating lobe in visible space: 1/(1 + |cos θ₀|). */
export const maxSpacing = (theta0Deg: number) => 1 / (1 + Math.abs(Math.cos(theta0Deg * D2R)));

/** Balanis’ approximate HPBW (deg): broadside 2[π/2 − acos(1.391λ/(πNd))], ordinary endfire 2 acos(1 − 1.391λ/(πNd)). */
export function balanisHPBW(N: number, dLam: number, mode: 'broadside' | 'endfire'): number | null {
  const x = 1.391 / (Math.PI * N * dLam);
  if (mode === 'broadside') return x <= 1 ? 2 * (Math.PI / 2 - Math.acos(x)) * R2D : null;
  return x <= 2 ? 2 * Math.acos(1 - x) * R2D : null;
}
