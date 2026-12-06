/**
 * Differential pair impedance — quasi-static even/odd-mode models for five PCB topologies. Pure, SI in/out.
 *
 * Edge-coupled microstrip, bare or buried under a cover (one model; a cover of zero depth and εr 1 is the bare pair):
 *   - zero thickness: Kirschning & Jansen, IEEE MTT-32(1) 1984, static even/odd εeff and impedances on the
 *     Hammerstad–Jensen single line (Hammerstad & Jensen, MTT-S Digest 1980), stated 0.6 % for
 *     0.1 ≤ W/H, S/H ≤ 10 and 1 ≤ εr ≤ 18;
 *   - copper thickness applied to the mode capacitances, not as extra strip width: each mode gains the share
 *     j = 1 − ½·exp(−0.69·ΔWr/Δt) (Jansen, IEEE MTT-26(2) 1978; Δt = 2T·H/(S·εr), the side wall as a width) of
 *     the single line’s Hammerstad–Jensen thickness increment in C and in C_air; the odd mode adds the
 *     parallel-plate capacitance of the facing side walls, 2εT/S (Cohn, IRE MTT-3(5) 1955), with ε of whatever
 *     fills the gap (air for a bare pair, the cover for a buried one);
 *   - cover (burial): the part of each mode’s field that a bare pair has in the air is filled by the cover in
 *     the proportion 1 − exp(−2·H_c/H), H_c over the copper top (counting T as well double-counts the gap, which the
 *     side-wall term already fills: FD rms 3.3 % vs 3.0 % on 47 cases) (embedded-microstrip form attributed to Wadell, Transmission Line Design
 *     Handbook §3.5.4, not checked against the book), written with filling factors so the cover has its own εr.
 * Stripline (homogeneous: εeff = εr, both modes travel at the same speed):
 *   - edge-coupled, centred: Cohn, IRE MTT-3(5) 1955, exact zero-thickness result (K by the AGM, Rogers design
 *     note 3.2.1); copper thickness by Cohn’s eqs. for S ≥ 5T and S < 5T with Cohn’s 1954 fringing capacitance and
 *     Wheeler’s thick strip (IEEE MTT-26(11) 1978). The two odd-mode forms do not join: Zdiff steps at S = 5T;
 *   - broadside-coupled: Cohn, IRE MTT-8(6) 1960 (as printed in Rogers design note 3.2.1, with η₀ exact), the
 *     shape parameter found by Brent’s method on the inverse-hyperbolic form; for narrow strips, where Cohn’s odd
 *     mode reads low, the exact thin-wire limit (two line charges between grounded planes, equivalent radius W/4)
 *     is used when it is the larger (both read low, each is exact in its own limit); copper thickness as the change of a centred thick stripline on each face that sees a
 *     wall (Wheeler), with the zero-thickness strips on their centre planes;
 *   - edge-coupled, off-centre: no closed form is published. The single offset trace (the odd mode of a broadside
 *     pair against its electric mid-plane) gives an equivalent centred plane spacing b_eq with the same single-trace
 *     impedance; the coupled pair is then Cohn 1955 at b_eq. Exact for a centred pair and for S → ∞.
 */

import { brent } from '@/core/calc/solve';

export const C0 = 299792458;
export const ETA0 = 376.730313668;
export const EPS0 = 1 / (ETA0 * C0);

export type Topology = 'ms' | 'ems' | 'ss' | 'oss' | 'bc';

// ───────────────────────────── shared maths ─────────────────────────────

function agm(a: number, b: number): number {
  for (let i = 0; i < 60; i++) {
    const an = (a + b) / 2;
    b = Math.sqrt(a * b);
    a = an;
    if (Math.abs(a - b) <= 1e-16 * a) break;
  }
  return a;
}

/** K(k)/K(k′) from k and k′ given separately (so k′ keeps its precision when k is close to 1). */
export function kRatio(k: number, kp: number): number {
  return agm(1, k) / agm(1, kp);
}

/** ln sinh x (x > 0) without overflow */
const lnSinh = (x: number) => (x > 20 ? x + Math.log1p(-Math.exp(-2 * x)) - Math.LN2 : Math.log(Math.sinh(x)));

/** ln cosh x without overflow */
const lnCosh = (x: number) => {
  const a = Math.abs(x);
  return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2;
};

// ─────────────────────────── microstrip family ───────────────────────────

/** Hammerstad–Jensen: impedance of a zero-thickness strip in air (u = W/H). */
export function hjZair(u: number): number {
  const f = 6 + (2 * Math.PI - 6) * Math.exp(-((30.666 / u) ** 0.7528));
  return (ETA0 / (2 * Math.PI)) * Math.log(f / u + Math.sqrt(1 + 4 / (u * u)));
}

/** Hammerstad–Jensen static εeff of a zero-thickness strip. */
export function hjEeff(u: number, er: number): number {
  const a = 1 + Math.log((u ** 4 + (u / 52) ** 2) / (u ** 4 + 0.432)) / 49 + Math.log(1 + (u / 18.1) ** 3) / 18.7;
  const b = 0.564 * ((er - 0.9) / (er + 3)) ** 0.053;
  return (er + 1) / 2 + ((er - 1) / 2) * (1 + 10 / u) ** (-a * b);
}

/** Hammerstad–Jensen thickness widening (normalised to H): air ΔW₁ and dielectric ΔWr. */
export function hjWiden(u: number, tn: number, er: number): [number, number] {
  if (!(tn > 0)) return [0, 0];
  const coth = 1 / Math.tanh(Math.sqrt(6.517 * u));
  const du1 = (tn / Math.PI) * Math.log(1 + (4 * Math.E) / (tn * coth * coth));
  const dur = 0.5 * (1 + 1 / Math.cosh(Math.sqrt(Math.max(er - 1, 0)))) * du1;
  return [du1, dur];
}

export interface Modes {
  ze: number;
  zo: number;
  eeE: number;
  eeO: number;
}

/** Kirschning & Jansen 1984 static coupled microstrip, zero thickness (u = W/H, g = S/H). */
export function kirschningJansen(u: number, g: number, er: number): Modes {
  const ee0 = hjEeff(u, er);
  const z0 = hjZair(u) / Math.sqrt(ee0);
  const v = (u * (20 + g * g)) / (10 + g * g) + g * Math.exp(-g);
  const ae = 1 + Math.log((v ** 4 + (v / 52) ** 2) / (v ** 4 + 0.432)) / 49 + Math.log(1 + (v / 18.1) ** 3) / 18.7;
  const be = 0.564 * ((er - 0.9) / (er + 3)) ** 0.053;
  const eeE = (er + 1) / 2 + ((er - 1) / 2) * (1 + 10 / v) ** (-ae * be);
  const ao = 0.7287 * (ee0 - (er + 1) / 2) * (1 - Math.exp(-0.179 * u));
  const bo = (0.747 * er) / (0.15 + er);
  const co = bo - (bo - 0.207) * Math.exp(-0.414 * u);
  const dO = 0.593 + 0.694 * Math.exp(-0.562 * u);
  const eeO = ((er + 1) / 2 + ao - ee0) * Math.exp(-co * g ** dO) + ee0;
  const q1 = 0.8695 * u ** 0.194;
  const q2 = 1 + 0.7519 * g + 0.189 * g ** 2.31;
  const q3 = 0.1975 + (16.6 + (8.4 / g) ** 6) ** -0.387 + Math.log(g ** 10 / (1 + (g / 3.4) ** 10)) / 241;
  const q4 = (2 * q1) / q2 / (Math.exp(-g) * u ** q3 + (2 - Math.exp(-g)) * u ** -q3);
  const q5 = 1.794 + 1.14 * Math.log(1 + 0.638 / (g + 0.517 * g ** 2.43));
  const q6 = 0.2305 + Math.log(g ** 10 / (1 + (g / 5.8) ** 10)) / 281.3 + Math.log(1 + 0.598 * g ** 1.154) / 5.1;
  const q7 = (10 + 190 * g * g) / (1 + 82.3 * g ** 3);
  const q8 = Math.exp(-6.5 - 0.95 * Math.log(g) - (g / 0.15) ** 5);
  const q9 = Math.log(q7) * (q8 + 1 / 16.5);
  const q10 = q4 - (q5 / q2) * Math.exp(q6 * Math.log(u) * u ** -q9);
  const ze = (z0 * Math.sqrt(ee0 / eeE)) / (1 - (z0 / ETA0) * Math.sqrt(ee0) * q4);
  const zo = (z0 * Math.sqrt(ee0 / eeO)) / (1 - (z0 / ETA0) * Math.sqrt(ee0) * q10);
  return { ze, zo, eeE, eeO };
}

/** Per-unit-length capacitances [with dielectric, in air] from an impedance and εeff. */
const capsOf = (z: number, ee: number): [number, number] => [Math.sqrt(ee) / (C0 * z), 1 / (C0 * z * Math.sqrt(ee))];
const fromCaps = (cd: number, ca: number) => ({ z: 1 / (C0 * Math.sqrt(cd * ca)), ee: cd / ca });

export interface MicrostripIn {
  w: number;
  s: number;
  h: number;
  t: number;
  er: number;
  /** cover depth above the copper top (0: cover only between the traces, up to the copper top) */
  hc: number;
  /** cover permittivity (1: bare pair) */
  erc: number;
}

export interface MicrostripOut extends Modes {
  /** the same pair with no cover (air above and between the traces) */
  bare: Modes;
  /** cover filling share 1 − exp(−2H_c/H) */
  fill: number;
}


/** Hammerstad–Jensen single line with thickness: per-unit-length [C with dielectric, C in air]. */
function hjCaps(u: number, tn: number, er: number): [number, number] {
  const [du1, dur] = hjWiden(u, tn, er);
  const zr = hjZair(u + dur);
  const z1 = hjZair(u + du1);
  const eRe = hjEeff(u + dur, er);
  // Z = Z₀₁(u_r)/√εre(u_r), εeff = εre(u_r)·[Z₀₁(u₁)/Z₀₁(u_r)]²  →  C_air = 1/(c·Z₀₁(u₁)), C = εeff·C_air
  const ca = 1 / (C0 * z1);
  return [eRe * (z1 / zr) ** 2 * ca, ca];
}

/** Bare pair without the odd-mode side wall: [C, C_air] of mode m (zero-thickness K–J plus Jansen's share of the single-line increment). */
function bareModeCaps(m: 'e' | 'o', u: number, g: number, tn: number, er: number, inc?: { j: number; dca: number }): [number, number] {
  const kj = kirschningJansen(u, g, er);
  const [cd, ca] = capsOf(m === 'e' ? kj.ze : kj.zo, m === 'e' ? kj.eeE : kj.eeO);
  if (!(tn > 0)) return [cd, ca];
  const [cdT, caT] = hjCaps(u, tn, er);
  const [cd0, ca0] = hjCaps(u, 0, er);
  // Jansen 1978: the partner keeps a share j of a single strip's thickness increment; Δt is the side wall as a width
  const dur = hjWiden(u, tn, er)[1];
  const dt = (2 * tn) / (g * er);
  const j = 1 - 0.5 * Math.exp((-0.69 * dur) / dt);
  if (inc) {
    inc.j = j;
    inc.dca = caT - ca0;
  }
  return [cd + j * (cdT - cd0), ca + j * (caT - ca0)];
}

function msModes(p: MicrostripIn, withCover: boolean): Modes {
  const { w, s, h, t, er } = p;
  const u = w / h;
  const g = s / h;
  const tn = t / h;
  const erc = withCover ? p.erc : 1;
  // cover depth over the copper top; the cover in the gap between the traces is the side-wall term below
  const fill = withCover ? 1 - Math.exp((-2 * p.hc) / h) : 0;
  const out: Partial<Modes> = {};
  for (const m of ['e', 'o'] as const) {
    const inc = { j: 0, dca: 0 };
    const [cdB, caB] = bareModeCaps(m, u, g, tn, er, inc);
    // substrate filling factor of the bare mode (for εr → 1 taken just above 1, where it is defined)
    let q: number;
    if (er - 1 > 1e-6) q = (cdB / caB - 1) / (er - 1);
    else {
      const [c1, a1] = bareModeCaps(m, u, g, tn, 1 + 1e-6);
      q = (c1 / a1 - 1) / 1e-6;
    }
    let cd = (1 + q * (er - 1) + (1 - q) * fill * (erc - 1)) * caB;
    let ca = caB;
    if (m === 'o' && t > 0) {
      // Cohn's side wall across the gap, filled by air or by the cover
      ca += (2 * EPS0 * t) / s;
      cd += (2 * EPS0 * erc * t) / s;
    }
    const r = fromCaps(cd, ca);
    if (m === 'e') {
      out.ze = r.z;
      out.eeE = r.ee;
    } else {
      out.zo = r.z;
      out.eeO = r.ee;
    }
  }
  return out as Modes;
}

/** Edge-coupled microstrip, bare (hc = 0, erc = 1) or buried under a cover. */
export function microstripPair(p: MicrostripIn): MicrostripOut {
  const m = msModes(p, true);
  const bare = p.hc > 0 || p.erc !== 1 ? msModes(p, false) : m;
  return { ...m, bare, fill: 1 - Math.exp((-2 * p.hc) / p.h) };
}

/** One trace of the pair alone: Hammerstad–Jensen with thickness, and the same cover treatment. */
export function microstripSingle(p: Omit<MicrostripIn, 's'>): { z: number; ee: number } {
  const u = p.w / p.h;
  const tn = p.t / p.h;
  const [cdB, ca] = hjCaps(u, tn, p.er);
  const q = p.er - 1 > 1e-6 ? (cdB / ca - 1) / (p.er - 1) : (() => { const [c1, a1] = hjCaps(u, tn, 1 + 1e-6); return (c1 / a1 - 1) / 1e-6; })();
  const fill = 1 - Math.exp((-2 * p.hc) / p.h);
  const ee = 1 + q * (p.er - 1) + (1 - q) * fill * (p.erc - 1);
  return fromCaps(ee * ca, ca);
}

// ───────────────────────────── stripline family ─────────────────────────────

/** Wheeler 1978: centred thick stripline, strip W × T in plane spacing b. */
export function wheelerZ(w: number, t: number, b: number, er: number): number {
  const x = t / b;
  let dw = 0;
  if (x > 0) {
    const m = 2 / (1 + ((2 / 3) * x) / (1 - x));
    dw = (x / (Math.PI * (1 - x))) * (1 - 0.5 * Math.log((x / (2 - x)) ** 2 + ((0.0796 * x) / (w / b + 1.1 * x)) ** m));
  }
  const wp = w / (b - t) + dw;
  const a = 8 / Math.PI / wp;
  return (ETA0 / (4 * Math.PI * Math.sqrt(er))) * Math.log(1 + (4 / Math.PI / wp) * (a + Math.sqrt(a * a + 6.27)));
}

/** Cohn 1954: fringing capacitance of one corner of a thick strip, divided by ε (x = t/b). */
export function cohnFringe(x: number): number {
  if (!(x > 0)) return (2 * Math.LN2) / Math.PI;
  const y = 1 / (1 - x);
  return (2 * y * Math.log(y + 1) - (y - 1) * Math.log(y * y - 1)) / Math.PI;
}

/** Exact zero-thickness single centred stripline (Cohn 1954 / Oberhettinger–Magnus). */
export function striplineT0(w: number, b: number, er: number): number {
  const a = (Math.PI * w) / (2 * b);
  // k = sech a, k′ = tanh a
  const k = Math.exp(-lnCosh(a));
  return (ETA0 / (4 * Math.sqrt(er))) * kRatio(k, Math.tanh(a));
}

/** Cohn 1955 zero-thickness coupled stripline. */
export function cohn55T0(w: number, s: number, b: number, er: number): { ze: number; zo: number } {
  const a = (Math.PI * w) / (2 * b);
  const c = (Math.PI * (w + s)) / (2 * b);
  const ta = Math.tanh(a);
  const ke = ta * Math.tanh(c);
  const ko = ta / Math.tanh(c);
  // 1 − k from closed forms, so k′ keeps its digits for wide strips
  const omKe = Math.exp(lnCosh(a - c) - lnCosh(a) - lnCosh(c));
  const omKo = Math.exp(lnSinh(c - a) - lnCosh(a) - lnSinh(c));
  const kpE = Math.sqrt(omKe * (1 + ke));
  const kpO = Math.sqrt(omKo * (1 + ko));
  const eta = ETA0 / Math.sqrt(er);
  return { ze: (eta / 4) * kRatio(kpE, ke), zo: (eta / 4) * kRatio(kpO, ko) };
}

/** Single trace alone in the centred stripline: the S → ∞ limit of the coupled model below. */
export function striplineSingle(w: number, t: number, b: number, er: number): number {
  const z0 = striplineT0(w, b, er);
  if (!(t > 0)) return z0;
  const r = cohnFringe(t / b) / cohnFringe(0);
  return 1 / (1 / wheelerZ(w, t, b, er) - r * (1 / wheelerZ(w, 0, b, er) - 1 / z0));
}

/** Cohn 1955 coupled stripline with copper thickness. `inStep`: S < 5T (the other odd-mode form). */
export function cohn55(w: number, s: number, b: number, t: number, er: number): { ze: number; zo: number; inStep: boolean } {
  const z = cohn55T0(w, s, b, er);
  if (!(t > 0)) return { ...z, inStep: false };
  const eta = ETA0 / Math.sqrt(er);
  const zt = wheelerZ(w, t, b, er);
  const z0 = wheelerZ(w, 0, b, er);
  const r = cohnFringe(t / b) / cohnFringe(0);
  const ze = 1 / (1 / zt - r * (1 / z0 - 1 / z.ze));
  if (s >= 5 * t) return { ze, zo: 1 / (1 / zt + r * (1 / z.zo - 1 / z0)), inStep: false };
  const yo = 1 / z.zo + (1 / zt - 1 / z0) - (2 / eta) * (cohnFringe(t / b) - cohnFringe(0)) + (2 * t) / (eta * s);
  return { ze, zo: 1 / yo, inStep: true };
}

/** Cohn 1960 broadside pair, zero thickness: strips W, gap S between them, plane spacing b. */
export function cohn60T0(w: number, s: number, b: number, er: number): { ze: number; zo: number } {
  const sn = s / b;
  const wn = w / b;
  // w(θ) with k = tanh θ, in logarithms so wide strips (k → 1) keep precision
  const wOf = (th: number) => {
    const k = Math.tanh(th);
    const l1k2 = -2 * lnCosh(th); // ln(1 − k²)
    const omsk = 1 - sn * k;
    const R = Math.sqrt((k * (k - sn)) / omsk);
    const Rk = Math.sqrt((k - sn) / (k * omsk));
    const atR = Math.log1p(R) - 0.5 * (l1k2 - Math.log(omsk));
    const atRk = Math.log1p(Rk) - 0.5 * (Math.log(sn) + l1k2 - Math.log(k) - Math.log(omsk));
    return (2 / Math.PI) * (atR - sn * atRk);
  };
  const lo = Math.atanh(sn);
  let hi = lo + 1;
  while (wOf(hi) < wn && hi < 1e9) hi = lo + 2 * (hi - lo);
  // w(θ) rises from 0 at θ = atanh(s) to ∞
  const th = brent((x) => (x <= lo ? -wn : wOf(x) - wn), lo, hi, 1e-14 * hi);
  const eta = ETA0 / Math.sqrt(er);
  return { ze: (eta / 2) * kRatio(Math.exp(-lnCosh(th)), Math.tanh(th)), zo: ((eta * Math.PI) / 4) * (sn / th) };
}

/**
 * Thin-wire limit of the broadside pair (exact as W → 0): two line charges between grounded planes, equivalent
 * radius W/4 (potential of a line charge between grounded parallel planes, by images).
 * y1, y2: heights of the strips above the lower plane; b plane spacing.
 */
export function wirePair(w: number, y1: number, y2: number, b: number, er: number): { ze: number; zo: number } {
  const eta = ETA0 / Math.sqrt(er);
  const self = Math.log(((8 * b) / (Math.PI * w)) * Math.sin((Math.PI * y1) / b));
  const mut = Math.log(Math.abs(Math.sin((Math.PI * (y1 + y2)) / (2 * b)) / Math.sin((Math.PI * (y2 - y1)) / (2 * b))));
  return { ze: (eta / (2 * Math.PI)) * (self + mut), zo: (eta / (2 * Math.PI)) * (self - mut) };
}

/** Broadside pair at zero thickness: Cohn 1960, or the thin-wire limit where that is larger (narrow strips). */
export function broadsideT0(w: number, s: number, b: number, er: number): { ze: number; zo: number; narrow: boolean } {
  const c = cohn60T0(w, s, b, er);
  const y1 = (b - s) / 2;
  const wo = wirePair(w, y1, y1 + s, b, er).zo;
  // Both odd-mode forms read low (each is exact only in its own limit), so the larger is the better one. The even
  // mode keeps Cohn's form: the thin-wire even mode reads high once W is comparable with S.
  return { ze: c.ze, zo: Math.max(c.zo, wo), narrow: wo > c.zo };
}

/** Capacitance change of one face of a thick strip seen by a wall at distance d (half a centred stripline, Wheeler). */
export function faceIncrement(w: number, t: number, d: number, er: number): number {
  if (!(t > 0)) return 0;
  const bb = 2 * d + t;
  const c = (z: number) => Math.sqrt(er) / (C0 * z);
  return 0.5 * (c(wheelerZ(w, t, bb, er)) - c(wheelerZ(w, 0, bb, er)));
}

/**
 * Single trace between two walls (planes, or the electric mid-plane of a broadside pair): h1, h2 from the copper
 * faces to the walls. Zero-thickness strip on the copper’s centre plane, plus the thickness increment of each face.
 */
export function offsetSingle(w: number, t: number, h1: number, h2: number, er: number): number {
  const dn = Math.min(h1, h2) + t / 2;
  const df = Math.max(h1, h2) + t / 2;
  // the odd mode of a broadside pair with the near wall as its mid-plane: gap 2·dn, planes 2·(dn + df)
  const z0 = broadsideT0(w, 2 * dn, 2 * (dn + df), er).zo;
  const c = Math.sqrt(er) / (C0 * z0) + faceIncrement(w, t, h1, er) + faceIncrement(w, t, h2, er);
  return Math.sqrt(er) / (C0 * c);
}

export interface BroadsideOut {
  ze: number;
  zo: number;
  /** the odd mode uses the thin-wire limit */
  narrow: boolean;
}

/** Broadside pair: strips W × T, gap S between the facing copper, H from each outer face to its plane. */
export function broadsidePair(w: number, s: number, h: number, t: number, er: number): BroadsideOut {
  const b = 2 * h + 2 * t + s;
  const z = broadsideT0(w, s + t, b, er);
  const c = (zz: number) => Math.sqrt(er) / (C0 * zz);
  const plane = faceIncrement(w, t, h, er);
  const ce = c(z.ze) + plane;
  // odd mode: each strip is an offset trace between its plane and the electric mid-plane; offsetSingle puts the
  // nearer of the two in Cohn's mirror position, which keeps Cohn's form accurate when the planes are much nearer
  // than the partner (H ≪ S: −2.9 % → 0.0 % against a field solver)
  const zo = offsetSingle(w, t, s / 2, h, er);
  return { ze: Math.sqrt(er) / (C0 * ce), zo, narrow: z.narrow };
}

/** Equivalent centred plane spacing of an off-centre trace: same single-trace impedance. */
export function equivalentSpacing(w: number, t: number, h1: number, h2: number, er: number): number {
  if (Math.abs(h1 - h2) <= 1e-12 * (h1 + h2)) return h1 + h2 + t;
  const target = offsetSingle(w, t, h1, h2, er);
  const lo = Math.min(h1, h2);
  const hi = Math.max(h1, h2);
  // Z(h_eq) rises with h_eq, and the offset trace lies between the centred traces at its near and far distance
  const f = (h: number) => offsetSingle(w, t, h, h, er) - target;
  const fl = f(lo);
  const fh = f(hi);
  if (fl >= 0) return 2 * lo + t;
  if (fh <= 0) return 2 * hi + t;
  return 2 * brent(f, lo, hi, 1e-11 * hi) + t;
}

/** Edge-coupled off-centre stripline pair: Cohn 1955 at the equivalent centred spacing. */
export function offsetPair(w: number, s: number, t: number, h1: number, h2: number, er: number): { ze: number; zo: number; inStep: boolean; beq: number } {
  const beq = equivalentSpacing(w, t, h1, h2, er);
  return { ...cohn55(w, s, beq, t, er), beq };
}
