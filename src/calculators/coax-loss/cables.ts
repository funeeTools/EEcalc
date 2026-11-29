/**
 * Coax cable data, typed in from the manufacturers’ data sheets (fetched 2026-11-29). Attenuation is the
 * nominal / typical value at +20…25 °C into a matched load, converted to dB/100 m (dB/100 ft × 3.28084 where
 * the sheet gives feet only). Belden values are printed to 0.1 dB/100 ft, so the low-frequency points carry
 * a rounding error of up to ±15 %.
 *
 *  - Belden 8240 (RG-58/U), 8216 (RG-174/U), 8267 (RG-213/U), 83284 (RG-316/U), 1694A (RG-6/U, 75 Ω):
 *    Belden technical data sheets, catalog.belden.com/techdata/EN/<part>_techdata.pdf (2026 revisions).
 *  - Times Microwave LMR-195, LMR-240, LMR-400, LMR-600: Times Microwave data as republished by Fairview
 *    Microwave (fairviewmicrowave.com/images/productPDF/LMR-<n>.pdf, rev. 1.3, 2020); the Times originals
 *    could not be fetched.
 *  - ANDREW (CommScope) LDF4-50A ½″ HELIAX: ANDREW data sheet, revised July 10, 2026 (“attenuation values
 *    typical, guaranteed within 5 %”; attenuation at 20 °C).
 */

export interface CableData {
  /** maker and part number, for the notes */
  part: string;
  z0: number;
  vf: number;
  /** jacket outside diameter, m */
  od: number;
  /** centre conductor OD and dielectric OD, m */
  d: number;
  D: number;
  /** upper frequency the data sheet states for the cable, Hz (null: not stated) */
  fRated: number | null;
  /** attenuation table: [MHz, dB/100 m] */
  atten: [number, number][];
  /** the fit uses the table points from this frequency up, MHz (below it the two-term law does not hold) */
  fitFrom: number;
  /** maximum CW input power table: [MHz, W] (null when the sheet gives none) */
  power: [number, number][] | null;
}

const FT = 100 / 30.48; // dB/100 ft → dB/100 m
const ft = (rows: [number, number][]): [number, number][] => rows.map(([f, a]) => [f, a * FT]);
const IN = 0.0254;

export const CABLES: Record<string, CableData> = {
  'RG-174/U (Belden 8216)': {
    part: 'Belden 8216',
    z0: 50,
    vf: 0.66,
    od: 0.11 * IN,
    d: 0.019 * IN,
    D: 0.06 * IN,
    fRated: null,
    atten: ft([[1, 1.9], [10, 3.3], [50, 5.8], [100, 8.4], [200, 12.5], [400, 19.0], [700, 27.0], [900, 31.0], [1000, 34.0]]),
    // 7 × 34 AWG copper-covered steel: below ~50 MHz the current reaches the steel and the loss rises
    fitFrom: 50,
    power: [[1, 976], [10, 354], [50, 197], [100, 161], [200, 136], [400, 120], [700, 112], [900, 109], [1000, 108]],
  },
  'RG-316/U (Belden 83284)': {
    part: 'Belden 83284',
    z0: 50,
    vf: 0.7,
    od: 0.098 * IN,
    d: 0.02 * IN,
    D: 0.06 * IN,
    // the sheet specifies VSWR from 1 to 3000 MHz (per M17/113-RG316); used as the stated range
    fRated: 3e9,
    atten: ft([[1, 1.2], [10, 2.7], [50, 5.6], [100, 8.3], [200, 12.0], [400, 17.5], [700, 23.7], [900, 27.3], [1000, 29.0], [1500, 36.5], [2000, 42.5], [2400, 47.2], [3000, 53.6]]),
    fitFrom: 10,
    power: null,
  },
  'RG-58/U (Belden 8240)': {
    part: 'Belden 8240',
    // nominal 52 Ω; the sheet’s note: actual impedance 51.5 ± 1.5 Ω
    z0: 52,
    vf: 0.66,
    od: 0.193 * IN,
    d: 0.033 * IN,
    D: 0.116 * IN,
    fRated: null,
    atten: ft([[1, 0.3], [10, 1.1], [50, 2.5], [100, 3.8], [200, 5.6], [400, 8.4], [700, 11.7], [900, 13.7], [1000, 14.5]]),
    fitFrom: 10,
    power: [[50, 530], [100, 350], [400, 160], [1000, 90]],
  },
  'RG-213/U (Belden 8267)': {
    part: 'Belden 8267',
    z0: 50,
    vf: 0.66,
    od: 0.405 * IN,
    d: 0.089 * IN,
    D: 0.285 * IN,
    fRated: null,
    atten: ft([[1, 0.17], [10, 0.55], [50, 1.3], [100, 1.9], [200, 2.7], [400, 4.1], [700, 6.5], [900, 7.6], [1000, 8.0], [4000, 21.5]]),
    fitFrom: 1,
    power: [[1, 9295], [10, 2761], [50, 1122], [100, 748], [200, 494], [400, 326], [700, 235], [900, 205], [1000, 194], [4000, 110]],
  },
  'RG-6/U 75 Ω (Belden 1694A)': {
    part: 'Belden 1694A',
    z0: 75,
    vf: 0.82,
    od: 0.274 * IN,
    d: 0.04 * IN,
    D: 0.18 * IN,
    fRated: null,
    atten: ft([[1, 0.24], [3.58, 0.44], [5, 0.52], [6, 0.57], [7, 0.61], [10, 0.71], [12, 0.78], [25, 1.08], [67.5, 1.65], [71.5, 1.69], [88.5, 1.86], [100, 1.95], [135, 2.24], [143, 2.3], [180, 2.57], [270, 3.17], [360, 3.69], [540, 4.5], [720, 5.3], [750, 5.4], [1000, 6.3], [1500, 7.8], [2000, 9.2], [2250, 9.8], [3000, 11.5], [4500, 14.5], [6000, 17.7]]),
    fitFrom: 50,
    power: null,
  },
  'LMR-195 (Times)': {
    part: 'Times Microwave LMR-195',
    z0: 50,
    vf: 0.8,
    od: 4.95e-3,
    d: 0.94e-3,
    D: 2.79e-3,
    fRated: 8e9,
    atten: ft([[50, 2.5], [150, 4.4], [220, 5.4], [450, 7.8], [900, 11.1], [1500, 14.5], [1800, 16], [2000, 16.9], [2500, 19], [5800, 29.9]]),
    fitFrom: 50,
    power: [[50, 680], [150, 390], [220, 320], [450, 220], [900, 160], [1500, 120], [1800, 110], [2000, 100], [2500, 90], [5800, 60]],
  },
  'LMR-240 (Times)': {
    part: 'Times Microwave LMR-240',
    z0: 50,
    vf: 0.84,
    od: 6.1e-3,
    d: 1.42e-3,
    D: 3.81e-3,
    fRated: 8e9,
    atten: ft([[50, 1.7], [150, 3], [220, 3.7], [450, 5.3], [900, 7.6], [1500, 9.9], [1800, 10.9], [2000, 11.5], [2500, 12.9], [5800, 20.4]]),
    fitFrom: 50,
    power: [[50, 1150], [150, 660], [220, 540], [450, 380], [900, 260], [1500, 200], [1800, 180], [2000, 170], [2500, 150], [5800, 100]],
  },
  'LMR-400 (Times)': {
    part: 'Times Microwave LMR-400',
    z0: 50,
    vf: 0.85,
    od: 10.29e-3,
    d: 2.74e-3,
    D: 7.24e-3,
    fRated: 6e9,
    atten: ft([[50, 0.9], [150, 1.5], [220, 1.9], [450, 2.7], [900, 3.9], [1500, 5.1], [1800, 5.7], [2000, 6], [2500, 6.8], [5800, 10.8]]),
    fitFrom: 50,
    power: [[50, 2570], [150, 1470], [220, 1200], [450, 830], [900, 580], [1500, 440], [1800, 400], [2000, 370], [2500, 330], [5800, 210]],
  },
  'LMR-600 (Times)': {
    part: 'Times Microwave LMR-600',
    z0: 50,
    vf: 0.87,
    od: 14.99e-3,
    d: 4.47e-3,
    D: 11.56e-3,
    fRated: 8e9,
    atten: ft([[50, 0.5], [150, 1], [220, 1.2], [450, 1.7], [900, 2.5], [1500, 3.3], [1800, 3.7], [2000, 3.9], [2500, 4.4], [5800, 7.3]]),
    fitFrom: 50,
    power: [[50, 4240], [150, 2410], [220, 1970], [450, 1350], [900, 930], [1500, 700], [1800, 630], [2000, 590], [2500, 520], [5800, 320]],
  },
  '½″ HELIAX LDF4-50A': {
    part: 'ANDREW LDF4-50A',
    z0: 50,
    vf: 0.88,
    od: 15.875e-3,
    d: 4.826e-3,
    D: 12.954e-3,
    fRated: 8.8e9,
    atten: [[1, 0.211], [1.5, 0.259], [2, 0.299], [10, 0.672], [20, 0.954], [30, 1.172], [50, 1.521], [85, 1.995], [88, 2.031], [100, 2.169], [108, 2.256], [150, 2.673], [174, 2.887], [200, 3.103], [204, 3.135], [300, 3.835], [400, 4.462], [450, 4.749], [460, 4.804], [500, 5.021], [512, 5.085], [600, 5.533], [700, 6.009], [800, 6.456], [824, 6.56], [894, 6.855], [960, 7.124], [1000, 7.284], [1218, 8.11], [1250, 8.226], [1500, 9.093], [1700, 9.744], [1794, 10.039], [1800, 10.058], [2000, 10.666], [2100, 10.961], [2200, 11.251], [2300, 11.535], [2500, 12.09], [2700, 12.627], [3000, 13.407], [3400, 14.401], [3600, 14.882], [3700, 15.118], [3800, 15.353], [3900, 15.585], [4000, 15.815], [4100, 16.042], [4200, 16.268], [4300, 16.492], [4400, 16.714], [4500, 16.934], [4600, 17.153], [4700, 17.37], [4800, 17.585], [4900, 17.798], [5000, 18.01], [6000, 20.055], [8000, 23.826], [8800, 25.244]],
    fitFrom: 1,
    // average power at 40 °C ambient, 100 °C inner conductor (kW in the sheet)
    power: [[1, 36110], [10, 11350], [50, 5020], [100, 3520], [200, 2460], [500, 1520], [1000, 1050], [2000, 720], [3000, 570], [5000, 420], [8800, 300]],
  },
};

export interface Fit {
  k1: number;
  k2: number;
  /** fit range, MHz */
  fLo: number;
  fHi: number;
  /** worst relative error of the fit over the fitted points, and where */
  maxErr: number;
  maxErrAt: number;
  rmsErr: number;
}

/**
 * Weighted least-squares fit of α = k₁√f + k₂f (dB/100 m, f in MHz) to the table points from `from` up,
 * minimising the relative error Σ((fit − α)/α)². k₂ is held at 0 if the free fit would make it negative.
 */
export function fitTable(rows: [number, number][], from: number): Fit {
  const pts = rows.filter(([f]) => f >= from);
  let s11 = 0;
  let s12 = 0;
  let s22 = 0;
  let b1 = 0;
  let b2 = 0;
  for (const [f, a] of pts) {
    const w = 1 / (a * a);
    const r = Math.sqrt(f);
    s11 += w * r * r;
    s12 += w * r * f;
    s22 += w * f * f;
    b1 += w * r * a;
    b2 += w * f * a;
  }
  const det = s11 * s22 - s12 * s12;
  let k1 = (b1 * s22 - b2 * s12) / det;
  let k2 = (s11 * b2 - s12 * b1) / det;
  if (k2 < 0) {
    k2 = 0;
    k1 = b1 / s11;
  }
  let maxErr = 0;
  let maxErrAt = pts[0][0];
  let ss = 0;
  for (const [f, a] of pts) {
    const e = (k1 * Math.sqrt(f) + k2 * f) / a - 1;
    ss += e * e;
    if (Math.abs(e) > Math.abs(maxErr)) {
      maxErr = e;
      maxErrAt = f;
    }
  }
  return { k1, k2, fLo: pts[0][0], fHi: pts[pts.length - 1][0], maxErr, maxErrAt, rmsErr: Math.sqrt(ss / pts.length) };
}

export const FITS: Record<string, Fit> = Object.fromEntries(Object.entries(CABLES).map(([k, c]) => [k, fitTable(c.atten, c.fitFrom)]));

/** Log–log interpolation of a [x, y] table (clamped to its end values outside). */
export function logInterp(rows: [number, number][], x: number): number {
  if (x <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    if (x <= rows[i][0]) {
      const [x0, y0] = rows[i - 1];
      const [x1, y1] = rows[i];
      const t = Math.log(x / x0) / Math.log(x1 / x0);
      return Math.exp(Math.log(y0) + t * Math.log(y1 / y0));
    }
  }
  return rows[rows.length - 1][1];
}
