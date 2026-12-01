/**
 * Rectangular room modes — equations only (pure, SI in/out).
 *
 * Normal modes of a rigid-walled rectangular room L × W × H (Rayleigh; Kuttruff, Room Acoustics, 6th ed.
 * 2016, ch. 3; Everest & Pohlmann, Master Handbook of Acoustics, room-modes chapter):
 *   f(nx, ny, nz) = (c/2) √((nx/L)² + (ny/W)² + (nz/H)²),  n = 0, 1, 2 …
 * One non-zero index: axial; two: tangential; three: oblique. Relative energy axial : tangential : oblique
 * = 1 : ½ : ¼ (0, −3, −6 dB; Morse & Bolt 1944, quoted by Everest).
 * Mode count up to f (Kuttruff eq. 3.x, Morse–Bolt):  N(f) = (4π/3)V(f/c)³ + (π/4)S(f/c)² + (L_e/8)(f/c),
 *   L_e = 4(L + W + H).
 * Half-power mode bandwidth from the reverberation time: B = δ/π, δ = 3 ln10 / T → B ≈ 2.2/T (Kuttruff ch. 3).
 * Schroeder frequency f_S = 2000 √(T/V) (Schroeder & Kuttruff 1962): imported from the RT60 page.
 * Speed of sound c = 343.2 √(T/293.15 K) (ISO 9613-1 basis): imported from the RT60 page.
 *
 * Bonello criterion (O. J. Bonello, “A new criterion for the distribution of normal room modes”,
 * J. Audio Eng. Soc. 29(9), 597–606, 1981): over the one-third-octave bands holding the first 48 modes, the
 * number of modes per band must not decrease from one band to the next, and a band may contain coincident
 * modes only if it holds at least 5 modes.
 * Proportions: ITU-R BS.1116-3 (2015) §8.2.2.3: 1.1 w/h ≤ l/h ≤ 4.5 w/h − 4, l/h < 3, w/h < 3;
 * §8.2.2.1 floor area 20–60 m² (two-channel), §8.2.3.1 Tm = 0.25 (V/100 m³)^(1/3) s.
 */

export { schroederFreq, soundSpeed } from '@/calculators/rt60/model';

export type ModeType = 'axial' | 'tangential' | 'oblique';

export interface Mode {
  nx: number;
  ny: number;
  nz: number;
  f: number;
  type: ModeType;
}

export const modeFreq = (c: number, L: number, W: number, H: number, nx: number, ny: number, nz: number) =>
  (c / 2) * Math.sqrt((nx / L) ** 2 + (ny / W) ** 2 + (nz / H) ** 2);

export const modeType = (nx: number, ny: number, nz: number): ModeType => {
  const k = (nx > 0 ? 1 : 0) + (ny > 0 ? 1 : 0) + (nz > 0 ? 1 : 0);
  return k === 1 ? 'axial' : k === 2 ? 'tangential' : 'oblique';
};

/** Relative energy of a mode type (axial = 1). */
export const TYPE_ENERGY: Record<ModeType, number> = { axial: 1, tangential: 0.5, oblique: 0.25 };

/** Counts of modes with 0 < f ≤ fMax, by type (no list kept: cheap for large rooms). */
export function countModes(c: number, L: number, W: number, H: number, fMax: number): Record<ModeType, number> {
  const out: Record<ModeType, number> = { axial: 0, tangential: 0, oblique: 0 };
  const k = (2 * fMax) / c;
  const k2 = k * k;
  const nxM = Math.floor(k * L + 1e-9);
  for (let nx = 0; nx <= nxM; nx++) {
    const rx = k2 - (nx / L) ** 2;
    if (rx < -1e-12) break;
    const nyM = Math.floor(W * Math.sqrt(Math.max(rx, 0)) + 1e-9);
    for (let ny = 0; ny <= nyM; ny++) {
      const ry = rx - (ny / W) ** 2;
      if (ry < -1e-12) break;
      const nzM = Math.floor(H * Math.sqrt(Math.max(ry, 0)) + 1e-9);
      for (let nz = nx === 0 && ny === 0 ? 1 : 0; nz <= nzM; nz++) {
        if (modeFreq(c, L, W, H, nx, ny, nz) > fMax * (1 + 1e-12)) break;
        out[modeType(nx, ny, nz)]++;
      }
    }
  }
  return out;
}

/** All modes with 0 < f ≤ fMax, sorted by frequency (then nx, ny, nz). */
export function listModes(c: number, L: number, W: number, H: number, fMax: number): Mode[] {
  const out: Mode[] = [];
  const k = (2 * fMax) / c;
  for (let nx = 0; nx <= Math.floor(k * L + 1e-9); nx++)
    for (let ny = 0; ny <= Math.floor(k * W + 1e-9); ny++)
      for (let nz = 0; nz <= Math.floor(k * H + 1e-9); nz++) {
        if (nx + ny + nz === 0) continue;
        const f = modeFreq(c, L, W, H, nx, ny, nz);
        if (f <= fMax * (1 + 1e-12)) out.push({ nx, ny, nz, f, type: modeType(nx, ny, nz) });
      }
  out.sort((a, b) => a.f - b.f || a.nx - b.nx || a.ny - b.ny || a.nz - b.nz);
  return out;
}

/** Statistical mode count N(f) (Morse–Bolt / Kuttruff). */
export function modeCountEstimate(c: number, L: number, W: number, H: number, f: number): number {
  const V = L * W * H;
  const S = 2 * (L * W + L * H + W * H);
  const Le = 4 * (L + W + H);
  const q = f / c;
  return ((4 * Math.PI) / 3) * V * q ** 3 + (Math.PI / 4) * S * q ** 2 + (Le / 8) * q;
}

/** Half-power bandwidth of a mode, Hz, from the reverberation time: B = 3 ln10 / (π T). */
export const modeBandwidth = (t60: number) => (3 * Math.LN10) / (Math.PI * t60);

/** ITU-R BS.1116-3 §8.2.3.1 recommended mean reverberation time for a listening room of volume V. */
export const bs1116Tm = (v: number) => 0.25 * Math.cbrt(v / 100);

/** BS.1116-3 §8.2.2.3 proportion check, with l ≥ w taken as length and width (h = height). */
export function bs1116Ratios(l: number, w: number, h: number): { lh: number; wh: number; lo: number; hi: number; ok: boolean } {
  const lh = l / h;
  const wh = w / h;
  const lo = 1.1 * wh;
  const hi = 4.5 * wh - 4;
  return { lh, wh, lo, hi, ok: lh >= lo && lh <= hi && lh < 3 && wh < 3 };
}

// ── one-third-octave bands (base-10, IEC 61260-1): fm = 1000·10^(x/10), edges fm·10^(±1/20) ──
const NOMINAL = [10, 12.5, 16, 20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000];
export const bandIndex = (f: number) => Math.round(10 * Math.log10(f / 1000));
export const bandCentre = (x: number) => 1000 * 10 ** (x / 10);
export const bandNominal = (x: number) => NOMINAL[x + 20] ?? Number(bandCentre(x).toPrecision(3));
export const bandEdges = (x: number): [number, number] => [bandCentre(x) * 10 ** -0.05, bandCentre(x) * 10 ** 0.05];

/** Two modes count as coincident when their frequencies differ by less than this fraction (builder's choice). */
export const COINCIDENT_REL = 0.005;

export interface BonelloBand {
  x: number;
  nominal: number;
  lo: number;
  hi: number;
  count: number;
  /** pairs of adjacent modes in the band closer than COINCIDENT_REL */
  coincident: number;
  /** fewer modes than the band below */
  drop: boolean;
  /** coincident modes in a band with fewer than 5 modes */
  badCoincidence: boolean;
}

/**
 * Bonello check over the one-third-octave bands that hold the first 48 modes (`modes` sorted, ≥ 48 long or
 * all there are). Returns the bands from the one holding the lowest mode to the one holding the 48th.
 */
export function bonello(modes: Mode[], n = 48): { bands: BonelloBand[]; pass: boolean } {
  const first = modes.slice(0, n);
  if (!first.length) return { bands: [], pass: false };
  const x0 = bandIndex(first[0].f);
  const x1 = bandIndex(first[first.length - 1].f);
  const bands: BonelloBand[] = [];
  for (let x = x0; x <= x1; x++) {
    const [lo, hi] = bandEdges(x);
    // count every mode in the band (also beyond the 48th in the top band)
    const inBand = modes.filter((m) => bandIndex(m.f) === x);
    let coincident = 0;
    for (let i = 1; i < inBand.length; i++) if (inBand[i].f - inBand[i - 1].f < COINCIDENT_REL * inBand[i].f) coincident++;
    const prev = bands[bands.length - 1];
    bands.push({ x, nominal: bandNominal(x), lo, hi, count: inBand.length, coincident, drop: !!prev && inBand.length < prev.count, badCoincidence: coincident > 0 && inBand.length < 5 });
  }
  return { bands, pass: bands.every((b) => !b.drop && !b.badCoincidence) };
}
