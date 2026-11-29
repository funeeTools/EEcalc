/** 5G NR link budget: numerology → noise, TR 38.901 path loss → cell-edge SINR → 38.306 rate. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, type TableSpec, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { brent } from '@/core/calc/solve';
import { si } from '@/core/units';
import { qinv } from '@/calculators/link-margin/model';
import { KT0_DBM_HZ } from '@/calculators/rf-link-budget/model';
import { type CapKind, type FR, type PathInputs, type Scenario, breakpoint, efficiencyCap, d3dOf, nrb, pathLoss, peakRate, rateEstimate, shannonEfficiency, sigmaSF, symbolTime, validPairs, validity } from './model';

const U_GHZ: Record<string, number> = { GHz: 1e9, MHz: 1e6 };
const U_D: Record<string, number> = { m: 1, km: 1e3 };

export interface NrLinkState {
  solveFor: 'sinr' | 'd';
  f: number;
  fUnit: string;
  dir: 'DL' | 'UL';
  scs: number;
  bw: number;
  pGnb: number;
  gGnb: number;
  lGnb: number;
  nfGnb: number;
  hBS: number;
  hBSUnit: string;
  pUe: number;
  gUe: number;
  nfUe: number;
  hUT: number;
  hUTUnit: string;
  lBody: number;
  scenario: Scenario;
  los: 'LOS' | 'NLOS';
  d: number;
  dUnit: string;
  h: number;
  hUnit: string;
  w: number;
  wUnit: string;
  lPen: number;
  lOther: number;
  /** cell-edge reliability (%) for the shadow-fading margin */
  edge: number;
  mI: number;
  /** SINR at the cell edge: result in analysis, target when solving for the radius */
  sinr: number;
  layers: number;
  qm: number;
  scale: number;
  alpha: number;
  /** ceiling of the Shannon efficiency: NR peak Q_m·R_max or TR 36.942 Thru_MAX */
  cap: CapKind;
  /** last valid (SCS, bandwidth) per frequency range, restored when the carrier returns to that range */
  numMem: { FR1: [number, number]; FR2: [number, number]; last?: FR };
}

export const defaults = (): NrLinkState => ({
  solveFor: 'sinr',
  f: 3.5e9,
  fUnit: 'GHz',
  dir: 'DL',
  scs: 30,
  bw: 100,
  pGnb: 49,
  gGnb: 17,
  lGnb: 1,
  nfGnb: 5,
  hBS: 25,
  hBSUnit: 'm',
  pUe: 23,
  gUe: 0,
  nfUe: 7,
  hUT: 1.5,
  hUTUnit: 'm',
  lBody: 3,
  scenario: 'UMa',
  los: 'NLOS',
  d: 500,
  dUnit: 'm',
  h: 5,
  hUnit: 'm',
  w: 20,
  wUnit: 'm',
  lPen: 0,
  lOther: 0,
  edge: 90,
  mI: 3,
  sinr: 8.45,
  layers: 2,
  qm: 8,
  scale: 1,
  alpha: 0.6,
  cap: 'nr',
  numMem: { FR1: [30, 100], FR2: [120, 100] },
});

const ID = 'rf/5g-nr-link-budget';
const D_LIM: [number, number] = [1, 50e3];
const SC_NAME: Record<Scenario, string> = { UMa: 'UMa', UMi: 'UMi-Street Canyon', RMa: 'RMa', InH: 'InH-Office' };
const HBS_DEFAULT: Record<Scenario, number> = { UMa: 25, UMi: 10, RMa: 35, InH: 3 };

export const frOf = (f: number): FR | null => (f >= 410e6 && f <= 7.125e9 ? 'FR1' : f >= 24.25e9 && f <= 71e9 ? 'FR2' : null);

/** Snap SCS and bandwidth to a pair Table 5.3.2-1 defines in the carrier's frequency range. */
function snapNumerology(s: NrLinkState): void {
  const fr = frOf(s.f);
  if (!fr) return;
  const mem: NrLinkState['numMem'] = (s.numMem = { ...{ FR1: [30, 100] as [number, number], FR2: [120, 100] as [number, number] }, ...(s.numMem ?? {}) });
  if (nrb(fr, s.scs, s.bw) != null) return;
  // the carrier moved into another frequency range: restore the pair last used there (FR2 → FR1 → FR2 keeps
  // 120 kHz × 400 MHz); a select change inside one range snaps to the nearest defined pair instead
  const back = mem[fr];
  if (mem.last && mem.last !== fr && back && nrb(fr, back[0], back[1]) != null) {
    [s.scs, s.bw] = back;
    return;
  }
  const pairs = validPairs(fr);
  const sameBw = pairs.filter(([, b]) => b === s.bw).sort((a, b) => Math.abs(Math.log2(a[0] / s.scs)) - Math.abs(Math.log2(b[0] / s.scs)));
  if (sameBw.length) {
    s.scs = sameBw[0][0];
    return;
  }
  const sameScs = pairs.filter(([c]) => c === s.scs).sort((a, b) => Math.abs(Math.log(a[1] / s.bw)) - Math.abs(Math.log(b[1] / s.bw)));
  if (sameScs.length) {
    s.bw = sameScs[0][1];
    return;
  }
  const any = pairs.sort((a, b) => Math.abs(Math.log(a[1] / s.bw)) - Math.abs(Math.log(b[1] / s.bw)));
  s.scs = any[0][0];
  s.bw = any[0][1];
}

/** Snap, then remember the result for this frequency range. */
function syncNumerology(s: NrLinkState): void {
  snapNumerology(s);
  const fr = frOf(s.f);
  if (fr && nrb(fr, s.scs, s.bw) != null) s.numMem = { ...s.numMem, [fr]: [s.scs, s.bw], last: fr };
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Carrier',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f_c', label: 'Carrier frequency', units: U_GHZ, unitKey: 'fUnit', unitFamily: 'none', min: 410e6, max: 71e9, help: 'FR1 410 MHz–7.125 GHz or FR2 24.25–71 GHz. TR 38.901 path loss is defined from 0.5 GHz (RMa to 30 GHz).', limitNote: 'NR is specified from 410 MHz (FR1) to 71 GHz (FR2-2).' },
      {
        kind: 'select',
        key: 'dir',
        label: 'Link direction',
        options: [
          { value: 'DL', label: 'Downlink (gNB → UE)' },
          { value: 'UL', label: 'Uplink (UE → gNB)' },
        ],
        // TR 36.942 Table A.1 baseline attenuation: 0.6 downlink, 0.4 uplink
        apply: (v, s) => {
          s.alpha = v === 'UL' ? 0.4 : 0.6;
        },
      },
      { kind: 'select', key: 'scs', label: 'Subcarrier spacing', options: [15, 30, 60, 120, 480, 960].map((v) => ({ value: v, label: `${v} kHz (µ = ${Math.log2(v / 15)})` })), help: 'FR1: 15/30/60 kHz. FR2: 60/120 kHz, and 480/960 kHz from 400 MHz channels. A pair that Table 5.3.2-1 does not define is moved to the nearest one that it does.' },
      { kind: 'select', key: 'bw', label: 'Channel bandwidth', options: [5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 200, 400, 800, 1600, 2000].map((v) => ({ value: v, label: `${v} MHz` })) },
    ],
  },
  {
    kind: 'section',
    title: 'gNB (base station)',
    fields: [
      { kind: 'number', key: 'pGnb', symbol: 'P_gNB', label: 'Transmit power', suffix: 'dBm', min: -20, max: 80, visible: (s) => s.dir === 'DL', help: 'Total conducted power over the carrier (46 dBm = 40 W, 49 dBm = 80 W, 53 dBm = 200 W).' },
      { kind: 'number', key: 'gGnb', symbol: 'G_gNB', label: 'Antenna gain', suffix: 'dBi', min: -10, max: 50, help: 'Gain towards the UE: 15–18 dBi for a passive sector panel; a massive-MIMO beam adds the array gain (24–30 dBi).' },
      { kind: 'number', key: 'lGnb', symbol: 'L_gNB', label: 'Feeder loss', suffix: 'dB', min: 0, max: 30, help: 'Cable and connector loss between radio and antenna; about 0 for an active antenna unit.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'nfGnb', symbol: 'NF_gNB', label: 'Noise figure', suffix: 'dB', min: 0, max: 30, visible: (s) => s.dir === 'UL', help: 'Receiver noise figure of the base station: 2–5 dB.', limitNote: 'A noise figure cannot be below 0 dB.' },
      { kind: 'number', key: 'hBS', symbol: 'h_BS', label: 'Antenna height', units: U_D, unitKey: 'hBSUnit', unitFamily: 'none', min: 1, max: 300, help: 'TR 38.901 defaults: UMa 25 m, UMi 10 m, RMa 35 m (10–150 m), InH 3 m (ceiling).', limitNote: 'The antenna must be at least 1 m up; masts above 300 m are outside any of the models.' },
    ],
  },
  {
    kind: 'section',
    title: 'UE (device)',
    fields: [
      { kind: 'number', key: 'pUe', symbol: 'P_UE', label: 'Transmit power', suffix: 'dBm', min: -40, max: 40, visible: (s) => s.dir === 'UL', help: 'Power class 3 = 23 dBm, PC2 = 26 dBm, FR2 handsets are limited by EIRP instead.' },
      { kind: 'number', key: 'gUe', symbol: 'G_UE', label: 'Antenna gain', suffix: 'dBi', min: -20, max: 40, help: 'Handset: −3 to 0 dBi in FR1; an FR2 module array 5–10 dBi; CPE 5–20 dBi.' },
      { kind: 'number', key: 'nfUe', symbol: 'NF_UE', label: 'Noise figure', suffix: 'dB', min: 0, max: 30, visible: (s) => s.dir === 'DL', help: 'UE receiver noise figure: 7–9 dB FR1, 10–13 dB FR2.', limitNote: 'A noise figure cannot be below 0 dB.' },
      { kind: 'number', key: 'hUT', symbol: 'h_UT', label: 'Antenna height', units: U_D, unitKey: 'hUTUnit', unitFamily: 'none', min: 0.5, max: 50, help: 'UE height: 1.5 m at street level; UMa/UMi accept 1.5–22.5 m (higher floors), RMa 1–10 m.', limitNote: 'The UE height must be 0.5–50 m.' },
      { kind: 'number', key: 'lBody', symbol: 'L_body', label: 'Body loss', suffix: 'dB', min: 0, max: 40, help: 'Head and hand of the user: 3–8 dB for a handset, 0 for a CPE.', limitNote: 'A loss is 0 dB or more.' },
    ],
  },
  {
    kind: 'section',
    title: 'Path (TR 38.901)',
    fields: [
      {
        kind: 'select',
        key: 'scenario',
        label: 'Scenario',
        options: [
          { value: 'UMa', label: 'UMa (urban macro)' },
          { value: 'UMi', label: 'UMi-Street Canyon' },
          { value: 'RMa', label: 'RMa (rural macro)' },
          { value: 'InH', label: 'InH-Office' },
        ],
        // each scenario has its own reference mast height; keep a distance inside its range
        apply: (v: Scenario, s) => {
          s.hBS = HBS_DEFAULT[v];
          if (v === 'InH') {
            s.hUT = 1;
            if (s.d > 150) s.d = 50;
          } else if (s.hUT < 1.5 && v !== 'RMa') s.hUT = 1.5;
          if (v === 'RMa' && s.hUT > 10) s.hUT = 1.5;
          if (v !== 'InH' && s.d < 10) s.d = 100;
          if (s.solveFor === 'd') s.solveFor = 'sinr';
        },
      },
      {
        kind: 'select',
        key: 'los',
        label: 'Line of sight',
        options: [
          { value: 'NLOS', label: 'NLOS (no line of sight)' },
          { value: 'LOS', label: 'LOS' },
        ],
      },
      { onSolve: (_sc: Record<string, any>, root: Record<string, any>) => { if (root.solveFor === 'sinr' && Number.isFinite(root.sinr)) root.sinr = Math.round(root.sinr * 100) / 100; root.solveFor = 'd'; }, kind: 'number', key: 'd', symbol: 'd_2D', label: 'Distance (cell radius)', units: U_D, unitKey: 'dUnit', unitFamily: 'none', solvable: true, min: D_LIM[0], max: D_LIM[1], help: 'Horizontal distance from the mast to the UE (InH: the model uses the 3-D distance). Solved, it is the largest radius that still gives the target SINR.', limitNote: 'Distances from 1 m to 50 km; the models are defined over 10 m–5 km (RMa LOS to 10 km, InH 1–150 m).' },
      { kind: 'number', key: 'h', symbol: 'h', label: 'Building height', units: U_D, unitKey: 'hUnit', unitFamily: 'none', min: 1, max: 100, visible: (s) => s.scenario === 'RMa', help: 'Average building height (RMa default 5 m, range 5–50 m).', limitNote: 'Average building height must be 1–100 m.' },
      { kind: 'number', key: 'w', symbol: 'W', label: 'Street width', units: U_D, unitKey: 'wUnit', unitFamily: 'none', min: 1, max: 100, visible: (s) => s.scenario === 'RMa', help: 'Average street width (RMa default 20 m, range 5–50 m).', limitNote: 'Average street width must be 1–100 m.' },
      { kind: 'number', key: 'lPen', symbol: 'L_pen', label: 'Penetration loss', suffix: 'dB', min: 0, max: 80, help: 'Building entry (TR 38.901 §7.4.3: about 10–15 dB low-loss, 20–30 dB high-loss with IRR glass) or car (9 dB at FR1).', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'lOther', symbol: 'L_o', label: 'Other losses', suffix: 'dB', min: 0, max: 80, help: 'Foliage, rain at FR2, cable at the UE, implementation margin.', limitNote: 'A loss is 0 dB or more.' },
      { kind: 'number', key: 'edge', symbol: 'P_edge', label: 'Edge reliability', suffix: '%', min: 50, max: 99.99, help: 'Probability that the UE at the cell edge is above the target despite shadowing; sets the shadow-fading margin σ_SF·Q⁻¹(1 − P). 50 % = median, no margin.', limitNote: 'Below 50 % the margin would be negative (planning for less than the median); above 99.99 % it grows without bound.' },
      { kind: 'number', key: 'mI', symbol: 'M_I', label: 'Interference margin', suffix: 'dB', min: 0, max: 40, help: 'Noise rise from other cells and users: 1–3 dB lightly loaded, 6 dB or more at full load. 0 = noise-limited SNR.', limitNote: 'A margin is 0 dB or more.' },
      { kind: 'number', key: 'sinr', symbol: 'SINR', label: 'SINR at the edge', suffix: 'dB', solvable: true, min: -1000, max: 1000, help: 'Solved, it is the SINR at the entered distance. When you solve for the radius it is the target: about −5 dB for a control channel, 0–5 dB for a usable data rate, 20 dB for 256-QAM.' },
    ],
  },
  {
    kind: 'section',
    title: 'Throughput estimate',
    collapsed: true,
    fields: [
      { kind: 'number', key: 'layers', symbol: 'v', label: 'MIMO layers', integer: true, min: 1, max: 8, help: 'Spatial layers. At the cell edge rank 1–2 is typical; the estimate applies the edge SINR to every layer, so more layers are optimistic.', limitNote: 'NR supports 1 to 8 layers.' },
      { kind: 'select', key: 'qm', label: 'Max modulation', options: [{ value: 2, label: 'QPSK (Q_m = 2)' }, { value: 4, label: '16-QAM (4)' }, { value: 6, label: '64-QAM (6)' }, { value: 8, label: '256-QAM (8)' }, { value: 10, label: '1024-QAM (10)' }] },
      { kind: 'select', key: 'scale', label: 'Scaling factor f', options: [{ value: 1, label: '1' }, { value: 0.8, label: '0.8' }, { value: 0.75, label: '0.75' }, { value: 0.4, label: '0.4' }], help: 'UE capability scalingFactor of TS 38.306 (1 for a full-rate UE).' },
      {
        kind: 'select',
        key: 'cap',
        label: 'Efficiency ceiling',
        options: [
          { value: 'nr', label: 'NR peak Q_m·R_max' },
          { value: 'tr36942', label: 'TR 36.942 Thru_MAX (LTE)' },
        ],
        help: 'Where the attenuated Shannon curve is truncated. NR peak: Q_m·948/1024 (7.41 bit/RE for 256-QAM), as NR link adaptation reaches. TR 36.942 baseline: 4.4 bit/s/Hz downlink, 2.0 uplink (its LTE 64-QAM / 16-QAM assumption).',
      },
      { kind: 'number', key: 'alpha', symbol: 'α', label: 'Shannon attenuation', min: 0.1, max: 1, help: 'Implementation loss of the attenuated Shannon bound: TR 36.942 baseline 0.6 downlink, 0.4 uplink (set by the direction). 1 = the Shannon bound itself.', limitNote: 'α is a fraction of the Shannon bound, between 0.1 and 1.' },
    ],
  },
];

const NAME: Record<string, string> = { f: 'Carrier frequency', pGnb: 'gNB transmit power', gGnb: 'gNB antenna gain', lGnb: 'gNB feeder loss', nfGnb: 'gNB noise figure', hBS: 'gNB antenna height', pUe: 'UE transmit power', gUe: 'UE antenna gain', nfUe: 'UE noise figure', hUT: 'UE antenna height', lBody: 'Body loss', d: 'Distance', h: 'Building height', w: 'Street width', lPen: 'Penetration loss', lOther: 'Other losses', edge: 'Edge reliability', mI: 'Interference margin', sinr: 'SINR at the edge', layers: 'MIMO layers', alpha: 'Shannon attenuation' };
const BUDGET = 'The SINR at the cell edge is the received signal power over the noise of the receiver bandwidth plus the interference margin:';
const BUDGET_EQ = { eq: 'SINR = P_tx + G_tx + G_rx − L − PL(d) − M_SF − (kT₀·N_RB·12·Δf + NF + M_I)' };

const db = (v: number) => `${v.toFixed(2)} dB`;
/** A number for a message, with a typographic minus. */
const mn = (v: number | string) => String(v).replace(/^-/, '−');
const dbm = (v: number) => `${v.toFixed(2)} dBm`;
const fmtD = (m: number) => (m < 1e3 ? `${+m.toPrecision(4)} m` : `${+(m / 1e3).toPrecision(4)} km`);
const rate = (b: number) => si(b, 'bit/s', 4);

export function compute(st: NrLinkState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

interface Link {
  s: number;
  pl: number;
  sf: number;
  sigma: number;
  noise: number;
  ktb: number;
  sinr: number;
  eirp: number;
}

function run(st: NrLinkState): CalcReport {
  const s: NrLinkState = { ...st };
  for (const k of Object.keys(NAME)) {
    const v = (s as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  if (!['UMa', 'UMi', 'RMa', 'InH'].includes(s.scenario)) s.scenario = 'UMa';
  const fr = frOf(s.f);
  if (!fr)
    throw new InputError(`The carrier frequency (${si(s.f, 'Hz', 4)}) is between FR1 and FR2, where NR defines no numerology.`, [
      'TS 38.101-1 covers 410 MHz–7.125 GHz (FR1) and TS 38.101-2 covers 24.25–71 GHz (FR2); the resource-block tables this page needs exist only there. The 7.125–24.25 GHz range (FR3) is not yet specified.',
      'To fix it, enter a carrier inside FR1 or FR2, such as 3.5 GHz or 28 GHz.',
    ]);
  syncNumerology(s);
  const nRB = nrb(fr, s.scs, s.bw);
  if (nRB == null)
    throw new InputError(`${s.scs} kHz subcarrier spacing with a ${s.bw} MHz channel is not defined in ${fr}.`, [
      `Table 5.3.2-1 of TS 38.101-${fr === 'FR1' ? 1 : 2} lists the resource-block count for each pair it supports; this pair is not one of them.`,
      fr === 'FR1' ? 'FR1 uses 15, 30 or 60 kHz with 5–100 MHz channels.' : 'FR2 uses 60 or 120 kHz with 50–400 MHz channels, and 480 or 960 kHz with 400–2000 MHz channels.',
    ]);
  const mu = Math.round(Math.log2(s.scs / 15));
  const dl = s.dir !== 'UL';
  const p: PathInputs = { scenario: s.scenario, los: s.los === 'LOS', f: s.f, hBS: s.hBS, hUT: s.hUT, h: s.h, w: s.w };
  if (s.scenario !== 'InH' && !(s.hBS > s.hUT)) throw new InputError(`The gNB antenna (${s.hBS} m) must be higher than the UE (${s.hUT} m) in the outdoor scenarios.`, ['The UMa, UMi and RMa formulas describe a mast above the users. With the base station at or below the UE height the breakpoint and the NLOS terms lose their meaning.', 'To fix it, raise the gNB antenna or lower the UE.']);

  const occ = nRB * 12 * s.scs * 1e3;
  const ktb = KT0_DBM_HZ + 10 * Math.log10(occ);
  const nf = dl ? s.nfUe : s.nfGnb;
  const noise = ktb + nf;
  const pTx = dl ? s.pGnb : s.pUe;
  const gTx = dl ? s.gGnb : s.gUe;
  const gRx = dl ? s.gUe : s.gGnb;
  const lFixed = s.lGnb + s.lBody + s.lPen + s.lOther;
  const eirp = pTx + gTx - (dl ? s.lGnb : s.lBody);
  const zEdge = qinv(1 - s.edge / 100);
  const at = (d: number): Link => {
    const pl = pathLoss(d, p);
    const sigma = sigmaSF(d, p);
    const sf = sigma * zEdge;
    const sig = pTx + gTx + gRx - lFixed - pl - sf;
    return { s: sig, pl, sf, sigma, noise, ktb, sinr: sig - noise - s.mI, eirp };
  };
  const target = s.sinr;
  const warnings: string[] = [];
  const notes: string[] = [];

  if (s.solveFor === 'd') {
    const [lo, hi] = D_LIM;
    const g = (lnD: number) => at(Math.exp(lnD)).sinr - target;
    if (g(Math.log(lo)) < 0)
      return failReport(ID, `Even 1 m from the gNB the SINR would be only ${mn(at(lo).sinr.toFixed(1))} dB, below the target (${mn(+target.toFixed(2))} dB).`, [
        BUDGET,
        BUDGET_EQ,
        'A shorter distance cannot reach the target. To fix it, add transmit power or antenna gain, reduce the losses, the noise figure, the interference or shadowing margin, or lower the target SINR.',
      ], { solveFor: s.solveFor });
    if (g(Math.log(hi)) > 0)
      return failReport(ID, `The SINR stays above the target (${mn(+target.toFixed(2))} dB) beyond 50 km.`, [
        BUDGET,
        BUDGET_EQ,
        `At 50 km the SINR is still ${mn(at(hi).sinr.toFixed(1))} dB. The TR 38.901 models end at 5–10 km, so a radius this large means something else limits the cell (timing advance, the horizon). Raise the target SINR.`,
      ], { solveFor: s.solveFor });
    s.d = Math.exp(brent(g, Math.log(lo), Math.log(hi), 1e-13));
    // a jump in the budget (RMa LOS: σ_SF steps 4 → 6 dB at d_BP) can leave the target between two SINRs
    const got = at(s.d).sinr;
    if (Math.abs(got - target) > 1e-6) {
      const a = at(s.d * (1 - 1e-6)).sinr;
      const b = at(s.d * (1 + 1e-6)).sinr;
      return failReport(ID, `The target SINR (${mn(+target.toFixed(2))} dB) falls in the step at ${fmtD(s.d)}, where the SINR jumps from ${mn(a.toFixed(2))} to ${mn(b.toFixed(2))} dB.`, [
        BUDGET,
        BUDGET_EQ,
        `TR 38.901 changes the ${SC_NAME[s.scenario]} ${s.los} shadow-fading standard deviation at the breakpoint distance (RMa LOS: 4 dB before, 6 dB after), so the shadow margin, and with it the SINR, jumps there. No distance gives exactly the target.`,
        `Choose a target above ${mn(a.toFixed(2))} dB (radius just inside ${fmtD(s.d)}) or below ${mn(b.toFixed(2))} dB (radius beyond it).`,
      ], { solveFor: s.solveFor });
    }
  }
  const L = at(s.d);
  if (s.solveFor === 'sinr') s.sinr = L.sinr;
  const v = validity(s.d, p);
  const bp = breakpoint(p);
  // MAPL for the target SINR when solving the radius; in analysis (no target) for SINR_min = −10 dB
  const sinrRef = s.solveFor === 'd' ? target : -10;
  const mapl = L.pl + (L.sinr - sinrRef);
  const rIn = { layers: Math.round(s.layers), qm: s.qm, scale: s.scale, nrb: nRB, mu, fr, dl };
  const peak = peakRate(rIn);
  const capBits = efficiencyCap(s.cap === 'tr36942' ? 'tr36942' : 'nr', s.qm, dl);
  const est = rateEstimate(rIn, L.sinr, s.alpha, capBits);
  const eff = shannonEfficiency(L.sinr, s.alpha, capBits);

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'd') primary.push(item('d', 'Cell radius for the target SINR', s.d, 'm', fmtD(s.d), { symbol: 'd_max', primary: true, solved: true, note: `${SC_NAME[s.scenario]} ${s.los} · ${s.edge} % edge reliability` }));
  primary.push(item('sinr', 'SINR at the cell edge', L.sinr, 'dB', db(L.sinr), { symbol: 'SINR', primary: true, solved: s.solveFor === 'sinr', tone: s.solveFor === 'sinr' && L.sinr < -10 ? 'fail' : '', note: s.solveFor === 'sinr' ? `at ${fmtD(s.d)}, ${s.edge} % reliability` : 'target' }));
  primary.push(item('pl', 'Path loss (TR 38.901)', L.pl, 'dB', db(L.pl), { symbol: 'PL', primary: true, note: `${SC_NAME[s.scenario]} ${s.los}, median` }));
  primary.push(item('rate', 'Throughput estimate', est, 'bit/s', rate(est), { symbol: 'R_est', primary: true, tone: est === 0 ? 'warn' : '', note: `estimate · ${eff.toFixed(2)} bit/RE/layer` }));
  primary.push(item('peak', 'Peak rate (TS 38.306)', peak, 'bit/s', rate(peak), { symbol: 'R_max', primary: true, note: `${rIn.layers} layer${rIn.layers > 1 ? 's' : ''}, Q_m ${s.qm}` }));

  const rest: ResultItem[] = [
    item('nrb', 'Resource blocks N_RB', nRB, '', String(nRB), { symbol: 'N_RB', group: 'Numerology', note: `${s.scs} kHz (µ = ${mu}), ${s.bw} MHz, ${fr}` }),
    item('occ', 'Occupied bandwidth', occ, 'Hz', si(occ, 'Hz', 5), { symbol: 'N_RB·12·Δf', group: 'Numerology' }),
    item('ts', 'OFDM symbol duration', symbolTime(mu), 's', si(symbolTime(mu), 's', 4), { symbol: 'T_s', group: 'Numerology', note: 'average, normal CP' }),
    item('ktb', 'Thermal noise kT₀B', ktb, 'dBm', dbm(ktb), { symbol: 'kT₀B', group: 'Receiver' }),
    item('noise', 'Noise floor (with NF)', noise, 'dBm', dbm(noise), { symbol: 'N', group: 'Receiver', note: `NF ${nf} dB` }),
    item('pr', 'Received signal (with SF margin)', L.s, 'dBm', dbm(L.s), { symbol: 'S', group: 'Receiver' }),
    item('eirp', 'EIRP', L.eirp, 'dBm', dbm(L.eirp), { symbol: 'EIRP', group: 'Link' }),
    item('sigma', 'Shadow-fading σ (TR 38.901)', L.sigma, 'dB', db(L.sigma), { symbol: 'σ_SF', group: 'Link' }),
    item('sfMargin', 'Shadow-fading margin', L.sf, 'dB', db(L.sf), { symbol: 'M_SF', group: 'Link', note: `${s.edge} % → ${zEdge.toFixed(3)} σ` }),
    item('mapl', 'Max. allowable path loss', mapl, 'dB', db(mapl), { symbol: 'MAPL', group: 'Link', note: s.solveFor === 'd' ? `for SINR ${mn(target.toFixed(2))} dB` : 'for SINR_min −10 dB' }),
    item('d3d', '3-D distance', d3dOf(s.d, p), 'm', fmtD(d3dOf(s.d, p)), { symbol: 'd_3D', group: 'Link' }),
  ];
  if (bp != null) rest.push(item('bp', s.scenario === 'RMa' ? 'Breakpoint d_BP' : 'Breakpoint d′_BP', bp, 'm', fmtD(bp), { symbol: 'd_BP', group: 'Link', note: s.d > bp ? 'beyond: 40 dB/decade' : 'before the breakpoint' }));

  // ── warnings
  if ((s.scenario === 'UMa' || s.scenario === 'UMi') && s.hUT <= 1) warnings.push(`With the UE at ${s.hUT} m, at or below the effective environment height h_E = 1 m, the effective breakpoint d′_BP is 0: the LOS formula uses its 40 dB/decade branch at every distance. TR 38.901 defines ${s.scenario} for h_UT ≥ 1.5 m.`);
  if (v.issues.length) warnings.push(`Outside the TR 38.901 ${SC_NAME[s.scenario]} applicability: ${v.issues.join('; ')}. The value is an extrapolation.`);
  if (L.sinr < -10) warnings.push(`The SINR (${L.sinr.toFixed(1)} dB) is below −10 dB, where even the most robust NR modulation and coding fails: no throughput. Shrink the cell or improve the budget.`);
  if (fr === 'FR2' && s.gGnb < 20) warnings.push('FR2 links rely on beamforming: a gNB gain below about 20 dBi is unusual at mmWave.');
  if (s.scs >= 480 && s.f < 52.6e9) notes.push(`${s.scs} kHz SCS is only used in FR2-2 (band n263, 52.6–71 GHz).`);
  notes.push(
    'Path loss is the TR 38.901 median; shadowing enters as the margin for the edge reliability, and the LOS probability is not applied (choose LOS or NLOS).',
    'The throughput is an estimate: the TS 38.306 peak-rate formula with the per-RE efficiency taken from the attenuated Shannon bound (TR 36.942 Annex A) at the edge SINR, capped at Q_m·R_max. It ignores the TDD split, scheduling, HARQ and MIMO rank adaptation.',
    'Power is spread over all N_RB resource blocks. An uplink UE scheduled on fewer RBs puts more power per RB and reaches further.',
  );
  if (s.scenario === 'UMa' || s.scenario === 'UMi') notes.push('Breakpoint with h_E = 1 m and c = 3.0·10⁸ m/s, as in the table notes.');

  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: [...primary, ...rest], graphs: [], tables: [], warnings, notes };
  report.summary = `${SC_NAME[s.scenario]} ${s.los} at ${si(s.f, 'Hz', 4)} · ${s.dir} · ${nRB} RB × ${s.scs} kHz · ${fmtD(s.d)} → SINR ${L.sinr.toFixed(1)} dB`;
  report.details = { link: L, nrb: nRB, fr, mu, dl, validity: v, breakpoint: bp, peak, est };
  report.tables = [chain(s, L, dl, nf)];
  report.graphs = graphs(s, p, at, target, fr, rIn, zEdge, capBits);
  return report;
}

function chain(s: NrLinkState, L: Link, dl: boolean, nf: number): TableSpec {
  const rows: [string, number | null, number | null][] = [];
  let lvl = dl ? s.pGnb : s.pUe;
  const step = (name: string, ch: number) => {
    lvl += ch;
    rows.push([name, ch, lvl]);
  };
  rows.push([dl ? 'gNB transmit power' : 'UE transmit power', null, lvl]);
  if (dl) {
    step('gNB feeder loss', -s.lGnb);
    step('gNB antenna gain', s.gGnb);
  } else {
    step('UE antenna gain', s.gUe);
    step('Body loss', -s.lBody);
  }
  step('Path loss (median)', -L.pl);
  step('Shadow-fading margin', -L.sf);
  if (s.lPen) step('Penetration loss', -s.lPen);
  if (s.lOther) step('Other losses', -s.lOther);
  if (dl) {
    step('UE antenna gain', s.gUe);
    step('Body loss', -s.lBody);
  } else {
    step('gNB antenna gain', s.gGnb);
    step('gNB feeder loss', -s.lGnb);
  }
  rows.push(['= Received signal S', null, L.s]);
  rows.push(['Thermal noise kT₀B', null, L.ktb]);
  rows.push([`+ noise figure ${nf} dB`, nf, L.noise]);
  rows.push([`+ interference margin`, s.mI, L.noise + s.mI]);
  rows.push(['SINR', L.sinr, null]);
  const sgn = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} dB`;
  return {
    id: 'chain',
    title: `Link budget (${dl ? 'downlink' : 'uplink'})`,
    columns: [
      { key: 'item', label: 'Item', align: 'left' },
      { key: 'ch', label: 'Change', unit: 'dB' },
      { key: 'lvl', label: 'Level', unit: 'dBm' },
    ],
    rows: rows.map(([item, ch, lvl]) => ({ item, ch, lvl })),
    display: rows.map(([item, ch, lvl]) => ({ item, ch: ch == null ? '' : item === 'SINR' ? `${ch.toFixed(2)} dB` : sgn(ch), lvl: lvl == null ? '' : `${lvl.toFixed(2)} dBm` })),
    note: 'Each row adds its change to the running level; the noise rows build the noise-plus-interference level the signal is compared with.',
  };
}

function graphs(s: NrLinkState, p: PathInputs, at: (d: number) => Link, target: number, fr: FR, rIn: Parameters<typeof peakRate>[0], z: number, capBits: number): GraphSpec[] {
  const scen: [Scenario, string][] = [
    ['UMa', '#1f4e5f'],
    ['UMi', '#c47b17'],
    ['RMa', '#4f8a8b'],
    ['InH', '#6b5b95'],
  ];
  const dHi = Math.min(Math.max(s.d * 4, 2000), 50e3);
  const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
  const series: NonNullable<GraphSpec['series']> = [];
  // the other scenarios at their own reference heights, same everything else
  for (const [sc, color] of scen) {
    const pp: PathInputs = { ...p, scenario: sc, hBS: sc === s.scenario ? p.hBS : HBS_DEFAULT[sc], hUT: sc === s.scenario ? p.hUT : sc === 'InH' ? 1 : Math.max(1.5, Math.min(p.hUT, sc === 'RMa' ? 10 : 22.5)) };
    const lo = sc === 'InH' ? 1 : 10;
    const hi = sc === 'InH' ? 150 : dHi;
    const ds = logspace(lo, hi, 160);
    const here = at(s.d);
    const off = here.sinr + here.pl + here.sf; // SINR = off − PL(d) − σ(d)·z, the rest of the budget is shared
    const ys = ds.map((d) => off - pathLoss(d, pp) - sigmaSF(d, pp) * z);
    series.push({ label: `${sc} ${s.los}`, x: ds, y: ys, width: sc === s.scenario ? 2.6 : 1.3, color, dash: sc === s.scenario ? undefined : [5, 3] });
  }
  const dsT = logspace(s.scenario === 'InH' ? 1 : 10, s.scenario === 'InH' ? 150 : dHi, 160);
  return [
    {
      id: 'sinr-vs-d',
      title: 'Cell-edge SINR vs distance',
      subtitle: `${s.los}, same budget; other scenarios at their reference heights`,
      x: { label: 'Distance', unit: 'm', log: true },
      y: [{ id: 's', label: 'SINR', unit: 'dB' }],
      series,
      hlines: [...(s.solveFor === 'd' ? [{ value: target, label: `target ${target.toFixed(1)} dB`, color: '#2f7d4f', dash: [5, 4] }] : []), { value: -10, label: 'SINR_min −10 dB', color: '#8b1e1e', dash: [5, 4] }],
      vlines: [{ value: s.d, label: `d = ${fmtD(s.d)}`, color: '#9a8f7a' }],
      markers: [{ x: s.d, y: at(s.d).sinr, label: `${at(s.d).sinr.toFixed(1)} dB` }],
    },
    {
      id: 'rate-vs-d',
      title: 'Throughput estimate vs distance',
      subtitle: `${SC_NAME[s.scenario]} ${s.los} · ${rIn.layers} layer(s) · ${fr} ${s.dir}`,
      x: { label: 'Distance', unit: 'm', log: true },
      y: [{ id: 'r', label: 'Throughput', unit: 'bit/s' }],
      series: [{ label: 'estimate', x: dsT, y: dsT.map((d) => rateEstimate(rIn, at(d).sinr, s.alpha, capBits)), width: 2.3, color: '#1f4e5f' }],
      hlines: [{ value: peakRate(rIn), label: 'TS 38.306 peak', color: '#c47b17', dash: [5, 4] }],
      vlines: [{ value: s.d, label: `d = ${fmtD(s.d)}`, color: '#9a8f7a' }],
      markers: [{ x: s.d, y: rateEstimate(rIn, at(s.d).sinr, s.alpha, capBits), label: rate(rateEstimate(rIn, at(s.d).sinr, s.alpha, capBits)) }],
    },
  ];
}

export const def: CalcDef<NrLinkState> = {
  id: ID,
  version: '0.1.0',
  method:
    'N_RB from TS 38.101-1/-2 V20.1.0 Table 5.3.2-1 → noise kT₀·N_RB·12·Δf + NF; path loss from 3GPP TR 38.901 V19.5.0 Table 7.4.1-1 (UMa, UMi-Street Canyon, RMa, InH-Office; LOS/NLOS; breakpoints and σ_SF from its notes) with a shadow margin σ·Q⁻¹(1 − P_edge); SINR = S − N − M_I; peak rate from TS 38.306 V19.4.0 §4.1.2 and an estimate with the TR 36.942 Annex A attenuated Shannon bound (α, SINR_min from Table A.1; truncated at the NR peak Q_m·R_max by default — a departure from the table’s LTE Thru_MAX of 4.4/2.0 bit/s/Hz, which is selectable). The cell radius is solved by Brent’s method on log d.',
  fields,
  defaults,
  sync: syncNumerology,
  solve: {
    default: 'sinr',
    analysis: 'sinr',
    options: [
      { key: 'sinr', label: 'SINR at the entered distance' },
      { key: 'd', label: 'Cell radius for a target SINR' },
    ],
  },
  compute,
  examples: [
    { id: 'n78-uma', label: 'n78 3.5 GHz UMa NLOS, 100 MHz, 80 W, 500 m, DL', state: defaults() },
    { id: 'n78-radius', label: 'Same cell: radius for 0 dB SINR, 10 dB building entry', state: { ...defaults(), solveFor: 'd', lPen: 10, sinr: 0 } },
    { id: 'n78-ul', label: 'Uplink of that cell at 300 m: 23 dBm UE, 5 dB NF gNB', state: { ...defaults(), dir: 'UL', alpha: 0.4, d: 300, layers: 1, qm: 6 } },
    { id: 'n28-rma', label: 'n28 700 MHz RMa NLOS, 20 MHz at 15 kHz, 35 m mast, radius for −3 dB', state: { ...defaults(), solveFor: 'd', f: 700e6, fUnit: 'MHz', scs: 15, bw: 20, scenario: 'RMa', los: 'NLOS', hBS: 35, hUT: 1.5, h: 5, w: 20, pGnb: 46, gGnb: 16, sinr: -3, layers: 2, qm: 6 } },
    { id: 'n257-umi', label: 'n257 28 GHz UMi LOS, 120 kHz × 400 MHz, beamformed 30 dBi, 200 m', state: { ...defaults(), f: 28e9, fUnit: 'GHz', scs: 120, bw: 400, scenario: 'UMi', los: 'LOS', hBS: 10, hUT: 1.5, pGnb: 33, gGnb: 30, lGnb: 0, gUe: 8, nfUe: 10, lBody: 3, d: 200, mI: 1 } },
    { id: 'inh', label: 'Indoor office 3.5 GHz InH NLOS, 24 dBm small cell, 40 m', state: { ...defaults(), scenario: 'InH', los: 'NLOS', hBS: 3, hUT: 1, pGnb: 24, gGnb: 4, lGnb: 0, d: 40, scs: 30, bw: 100, mI: 2 } },
  ],
};
