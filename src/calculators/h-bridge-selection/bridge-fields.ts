/** Shared bridge inputs (integrated driver presets or four discrete MOSFETs) for h-bridge-selection and motor-driver-power. DOM-free. */

import { InputError } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { PARTS } from '../mosfet-dissipation/def';
import { type BridgeIn, DRIVERS, type Decay, type Driver } from './model';

export interface BridgeState {
  build: 'ic' | 'discrete';
  drv: string;
  part: string;
  rHs: number;
  rLs: number;
  v0: number;
  alphaPct: number;
  tr: number;
  tf: number;
  tdt: number;
  vf: number;
  iq: number;
  thJA: number;
  tjMax: number;
  rds: number;
  vdsMax: number;
  vth: number;
  gfs: number;
  qg: number;
  qgs: number;
  qgd: number;
  qgth: number;
  rgInt: number;
  coss: number;
  qrr: number;
  vdrv: number;
  rDrv: number;
  rgExt: number;
}

export const DEFAULT_PART = 'CSD18540Q5B · 60 V · V_GS 10 V';

/** Driver preset values written into the state (null data-sheet entries leave the field as it is). */
export function applyDriver(r: Record<string, any>, key: string): void {
  const d = DRIVERS[key];
  if (!d) return;
  Object.assign(r, { rHs: d.rHs, rLs: d.rLs, v0: d.v0, alphaPct: d.alphaPct, tdt: d.tdt, iq: d.iq, tjMax: d.tjMax });
  if (d.tr != null) Object.assign(r, { tr: d.tr, tf: d.tf });
  if (d.vf != null) r.vf = d.vf;
  if (d.thJA != null) r.thJA = d.thJA;
}

export function applyPart(r: Record<string, any>, key: string): void {
  const p = PARTS[key];
  if (!p) return;
  Object.assign(r, { rds: p.rds25, alphaPct: p.alphaPct, vdsMax: p.vdsMax, vf: p.vsd, tjMax: p.tjMax, thJA: p.rthJA, vth: p.vth, gfs: p.gfs, qg: p.qg, qgs: p.qgs, qgd: p.qgd, qgth: p.qgth, rgInt: p.rgInt, coss: p.coss, qrr: p.qrr, vdrv: p.vgsSpec });
}

const differs = (a: number, b: number) => Math.abs(a - b) > 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-30);

/** def.sync: an edited preset value turns the preset into "Custom". The T_J limit and θ_JA belong to the design and
 * the board (θ_JA is also a solve target), not to the part, so editing them keeps the preset. */
export function syncBridge(s: BridgeState): void {
  // states saved before 0.1.1 had one HS + LS value
  const old = s as BridgeState & { rPath?: number };
  if (typeof old.rHs !== 'number' && typeof old.rPath === 'number') s.rHs = s.rLs = old.rPath / 2;
  const d = DRIVERS[s.drv];
  if (s.build === 'ic' && d) {
    const pairs: [number, number][] = [[s.rHs, d.rHs], [s.rLs, d.rLs], [s.alphaPct, d.alphaPct], [s.tdt, d.tdt], [s.iq, d.iq]];
    if (d.kind === 'bjt') pairs.push([s.v0, d.v0]);
    if (d.tr != null) pairs.push([s.tr, d.tr], [s.tf, d.tf!]);
    if (d.vf != null) pairs.push([s.vf, d.vf]);
    if (pairs.some(([a, b]) => differs(a, b))) s.drv = 'custom';
  }
  const p = PARTS[s.part];
  if (s.build === 'discrete' && p) {
    const pairs: [number, number][] = [[s.rds, p.rds25], [s.alphaPct, p.alphaPct], [s.vdsMax, p.vdsMax], [s.vf, p.vsd], [s.qg, p.qg], [s.qgs, p.qgs], [s.qgd, p.qgd], [s.qgth, p.qgth], [s.vth, p.vth], [s.gfs, p.gfs], [s.rgInt, p.rgInt], [s.coss, p.coss], [s.qrr, p.qrr]];
    if (pairs.some(([a, b]) => differs(a, b))) s.part = 'custom';
  }
}

export const bridgeDefaults = (): BridgeState => {
  const s = { build: 'ic', drv: 'drv8874', part: DEFAULT_PART, rHs: 0, rLs: 0, v0: 0, alphaPct: 0, tr: 0, tf: 0, tdt: 0, vf: 0, iq: 0, thJA: 0, tjMax: 0, rds: 0, vdsMax: 0, vth: 0, gfs: 0, qg: 0, qgs: 0, qgd: 0, qgth: 0, rgInt: 0, coss: 0, qrr: 0, vdrv: 10, rDrv: 2, rgExt: 4.7 } as BridgeState;
  applyPart(s, DEFAULT_PART);
  applyDriver(s, 'drv8874');
  return s;
};

export const drvOf = (s: { build: string; drv: string }): Driver | undefined => (s.build === 'ic' ? DRIVERS[s.drv] : undefined);
const isIc = (_s: any, r: any) => r.build === 'ic';
const isDisc = (_s: any, r: any) => r.build === 'discrete';
const hasTimes = (_s: any, r: any) => r.build === 'ic' && drvOf(r)?.tr !== null;
const hasVf = (_s: any, r: any) => r.build === 'discrete' || drvOf(r)?.vf !== null;

const WHY = {
  r: 'The on-resistance of a conducting switch is always more than 0; enter the data-sheet value (HS + LS for an integrated bridge).',
  th: 'The junction-to-ambient thermal resistance is the temperature rise per watt from the die to the air; 0 would be a perfect heat sink.',
  tj: 'The junction-temperature limit is the highest die temperature the data sheet allows (usually 150 °C, 130 °C for the L298); it must lie above the ambient.',
  alpha: 'R_DS(on) rises with temperature, typically 0.4–1 % per °C; read it from the data sheet’s normalized R_DS(on) curve. Negative values are not physical here.',
};

/** Bridge section(s); `solveTh` makes θ_JA a solve-for target (motor-driver-power). */
export function bridgeFields(o: { solveTh?: boolean } = {}): FieldSpec[] {
  return [
    {
      kind: 'section',
      title: 'Bridge',
      fields: [
        {
          kind: 'select', key: 'build', label: 'Construction',
          options: [{ value: 'ic', label: 'Integrated driver IC' }, { value: 'discrete', label: 'Discrete MOSFETs (4)' }],
          apply: (v: string, _s, r) => {
            if (v === 'ic') applyDriver(r, r.drv in DRIVERS ? r.drv : 'drv8874');
            else applyPart(r, r.part in PARTS ? r.part : DEFAULT_PART);
          },
          help: 'An integrated driver has the four switches, gate drive and protection on one die. A discrete bridge uses four MOSFETs and a gate driver. The solve-for choice is kept.',
        },
        {
          kind: 'select', key: 'drv', label: 'Driver', visible: isIc,
          options: [...Object.entries(DRIVERS).map(([value, d]) => ({ value, label: d.label })), { value: 'custom', label: 'Custom' }],
          apply: (v: string, _s, r) => applyDriver(r, v),
          help: 'Fills the data-sheet values (typical, 25 °C). The Tables tab checks every preset against the motor.',
        },
        {
          kind: 'select', key: 'part', label: 'MOSFET', visible: isDisc,
          options: [...Object.keys(PARTS).map((value) => ({ value, label: value })), { value: 'custom', label: 'Custom' }],
          apply: (v: string, _s, r) => applyPart(r, v),
          help: 'TI NexFET parts with data-sheet values (shared with the MOSFET dissipation page). R_DS(on) is the maximum at the gate voltage named.',
        },
        { kind: 'number', key: 'rHs', symbol: 'R_HS', label: 'High-side R_on', unit: 'Ω', min: 1e-4, max: 100, limitNote: WHY.r, visible: isIc, help: 'On-resistance of one high-side switch at 25 °C (bipolar bridge, L298: the slope of V_CE,sat(H)).' },
        { kind: 'number', key: 'rLs', symbol: 'R_LS', label: 'Low-side R_on', unit: 'Ω', min: 1e-4, max: 100, limitNote: WHY.r, visible: isIc, help: 'On-resistance of one low-side switch at 25 °C. The current flows through one high side and one low side, or through both low sides in slow decay.' },
        { kind: 'number', key: 'v0', symbol: 'V₀', label: 'Fixed drop', unit: 'V', min: 0, max: 10, visible: (_s, r: any) => drvOf(r)?.kind === 'bjt', help: 'Bipolar bridge: the total drop V_CE,sat(H) + V_CE,sat(L) is fitted as V₀ + r·I through the data-sheet points at 1 A and 2 A.' },
        { kind: 'number', key: 'rds', symbol: 'R_DS(on)', label: 'On-resistance (each)', unit: 'Ω', min: 1e-5, max: 100, limitNote: WHY.r, visible: isDisc, help: 'Per MOSFET at 25 °C and your gate voltage (use the data-sheet maximum for a worst case).' },
        { kind: 'number', key: 'vdsMax', symbol: 'V_DS,max', label: 'V_DS rating', unit: 'V', min: 1, max: 2000, visible: isDisc, help: 'Drain-source breakdown rating of the MOSFETs.' },
        { kind: 'number', key: 'alphaPct', symbol: 'α', label: 'R_on tempco', suffix: '%/°C', min: 0, max: 3, limitNote: WHY.alpha, help: 'Rise of the on-resistance per °C above 25 °C (straight-line fit of the data-sheet curve). Presets: see the Notes tab for how each was obtained.' },
        { kind: 'number', key: 'tr', symbol: 't_r', label: 'Output rise time', unit: 's', min: 0, max: 1e-4, visible: hasTimes, help: 'Output voltage rise (10–90 %) from the data sheet; with t_f it sets the switching loss ½·V·I·(t_r + t_f)·f.' },
        { kind: 'number', key: 'tf', symbol: 't_f', label: 'Output fall time', unit: 's', min: 0, max: 1e-4, visible: hasTimes },
        { kind: 'number', key: 'tdt', symbol: 't_dt', label: 'Dead time', unit: 's', min: 0, max: 1e-4, help: 'Both switches of a leg are off for t_dt at each edge so they never conduct together (shoot-through); the body diode carries the current meanwhile.' },
        { kind: 'number', key: 'vf', symbol: 'V_F', label: 'Body diode drop', unit: 'V', min: 0, max: 5, visible: hasVf, help: 'Body-diode forward voltage at the motor current (the diode conducts during the dead time).' },
        { kind: 'number', key: 'iq', symbol: 'I_VM', label: 'Supply current', unit: 'A', min: 0, max: 1, visible: isIc, help: 'Active-mode supply current from the data sheet; P_q = V_M·I_VM heats the die.' },
        {
          kind: 'number', key: 'thJA', symbol: 'θ_JA', label: 'Junction–ambient', suffix: '°C/W', min: 0.1, max: 1000, limitNote: WHY.th, solvable: o.solveTh,
          help: 'Data-sheet R_θJA is for the JEDEC test board; your board can be better or worse. For a discrete bridge: per MOSFET.',
        },
        { kind: 'number', key: 'tjMax', symbol: 'T_J,max', label: 'T_J limit', suffix: '°C', min: -40, max: 250, limitNote: WHY.tj, help: 'Highest allowed junction temperature: the data-sheet operating maximum, or lower for margin.' },
      ],
    },
    {
      kind: 'section',
      title: 'Gate drive (discrete)',
      collapsed: true,
      fields: [
        { kind: 'number', key: 'vdrv', symbol: 'V_drv', label: 'Gate drive voltage', unit: 'V', min: 1, max: 30, visible: isDisc },
        { kind: 'number', key: 'rDrv', symbol: 'R_drv', label: 'Driver resistance', unit: 'Ω', min: 0, max: 1000, visible: isDisc, help: 'Gate driver output resistance (source and sink taken equal).' },
        { kind: 'number', key: 'rgExt', symbol: 'R_G,ext', label: 'External gate R', unit: 'Ω', min: 0, max: 1000, visible: isDisc },
        { kind: 'number', key: 'qg', symbol: 'Q_g', label: 'Total gate charge', unit: 'C', min: 1e-12, max: 1e-5, visible: isDisc },
        { kind: 'number', key: 'qgs', symbol: 'Q_gs', label: 'Gate-source charge', unit: 'C', min: 1e-12, max: 1e-5, visible: isDisc },
        { kind: 'number', key: 'qgd', symbol: 'Q_gd', label: 'Gate-drain charge', unit: 'C', min: 1e-12, max: 1e-5, visible: isDisc },
        { kind: 'number', key: 'qgth', symbol: 'Q_g(th)', label: 'Charge to V_th', unit: 'C', min: 0, max: 1e-5, visible: isDisc },
        { kind: 'number', key: 'vth', symbol: 'V_th', label: 'Threshold voltage', unit: 'V', min: 0.2, max: 10, visible: isDisc },
        { kind: 'number', key: 'gfs', symbol: 'g_fs', label: 'Transconductance', unit: 'S', min: 0.1, max: 1e4, visible: isDisc },
        { kind: 'number', key: 'rgInt', symbol: 'R_G,int', label: 'Internal gate R', unit: 'Ω', min: 0, max: 100, visible: isDisc },
        { kind: 'number', key: 'coss', symbol: 'C_oss', label: 'Output capacitance', unit: 'F', min: 0, max: 1e-6, visible: isDisc },
        { kind: 'number', key: 'qrr', symbol: 'Q_rr', label: 'Body diode Q_rr', unit: 'C', min: 0, max: 1e-5, visible: isDisc },
      ],
    },
  ];
}

const NAME: Record<string, string> = { rHs: 'High-side R_on', rLs: 'Low-side R_on', v0: 'Fixed drop', rds: 'On-resistance (each)', vdsMax: 'V_DS rating', alphaPct: 'R_on tempco', tr: 'Output rise time', tf: 'Output fall time', tdt: 'Dead time', vf: 'Body diode drop', iq: 'Supply current', thJA: 'Junction–ambient', tjMax: 'T_J limit', vdrv: 'Gate drive voltage', rDrv: 'Driver resistance', rgExt: 'External gate R', qg: 'Total gate charge', qgs: 'Gate-source charge', qgd: 'Gate-drain charge', qgth: 'Charge to V_th', vth: 'Threshold voltage', gfs: 'Transconductance', rgInt: 'Internal gate R', coss: 'Output capacitance', qrr: 'Body diode Q_rr' };

/** Validates the bridge inputs (InputError, style guide §5b) and builds the model input. */
export function bridgeIn(s: BridgeState, op: { vs: number; i: number; dI: number; d: number; f: number; decay: Decay; ta: number }, skipTh = false): BridgeIn & { notes: string[] } {
  const ic = s.build === 'ic';
  const keys = ic ? ['rHs', 'rLs', 'v0', 'alphaPct', 'tr', 'tf', 'tdt', 'vf', 'iq', 'thJA', 'tjMax'] : ['rds', 'vdsMax', 'alphaPct', 'tdt', 'vf', 'thJA', 'tjMax', 'vdrv', 'rDrv', 'rgExt', 'qg', 'qgs', 'qgd', 'qgth', 'vth', 'gfs', 'rgInt', 'coss', 'qrr'];
  for (const k of keys) {
    if (skipTh && k === 'thJA') continue;
    const v = (s as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number from the data sheet.`]);
    if (v < 0) throw new InputError(`${NAME[k]} cannot be negative.`, [`${NAME[k]} is a data-sheet magnitude: enter it as a positive number.`]);
  }
  const rs: [number, string][] = ic ? [[s.rHs, 'High-side R_on'], [s.rLs, 'Low-side R_on']] : [[s.rds, 'On-resistance (each)']];
  for (const [v, n] of rs) if (!(v > 0)) throw new InputError(`${n} must be more than 0.`, [WHY.r]);
  if (!skipTh && !(s.thJA > 0)) throw new InputError('Junction–ambient must be more than 0.', [WHY.th]);
  const d = drvOf(s);
  const notes: string[] = [];
  if (ic && d?.tr === null) notes.push(`${d.label}: the data sheet gives no output rise/fall time, so switching loss is not included (TI notes about 20 % more loss at 200 kHz than at 20 kHz).`);
  if (ic && d && d.vf === null && d.tdt > 0) notes.push(`${d.label}: no body-diode drop is specified, so the dead-time diode loss is not included.`);
  if (ic && d?.bridges === 2) notes.push(`${d.label}: a two-bridge package; θ_JA is for the whole package and only this bridge’s loss is counted. If the second bridge also runs, its loss heats the same die: add it (about double the loss for two equal motors).`);
  if (ic && d?.thJA === null) notes.push(`${d.label}: θ_JA depends on the copper area (data-sheet thermal curves); the value entered is used.`);
  const gate = ic ? undefined : { vth: s.vth, gfs: s.gfs, qg: s.qg, qgs: s.qgs, qgd: s.qgd, qgth: s.qgth, rgInt: s.rgInt, coss: s.coss, qrr: s.qrr, vdrv: s.vdrv, rDrv: s.rDrv, rgExt: s.rgExt };
  if (gate && !(gate.qgs > gate.qgth)) throw new InputError('Gate-source charge must be more than the charge to V_th.', ['Q_gs runs from 0 V to the plateau; Q_g(th) is the part up to the threshold, so it is always smaller. The difference is the charge of the current rise.']);
  if (gate && !(gate.vdrv > gate.vth)) throw new InputError(`The gate drive voltage (${gate.vdrv} V) must be above the threshold voltage (${gate.vth} V).`, ['A MOSFET conducts only when its gate is driven well above the threshold. Use a gate drive of 10 V for standard parts or 4.5 V for logic-level parts.']);
  const bjt = ic && d?.kind === 'bjt';
  return {
    build: s.build,
    kind: bjt ? 'bjt' : 'mos',
    vs: op.vs,
    i: op.i,
    dI: op.dI,
    d: op.d,
    f: op.f,
    decay: op.decay,
    rHs: ic ? s.rHs : s.rds,
    rLs: ic ? s.rLs : s.rds,
    v0Sw: bjt ? s.v0 / 2 : 0,
    alpha: s.alphaPct / 100,
    swModel: ic ? 'times' : 'charge',
    tr: ic && d?.tr === null ? 0 : s.tr,
    tf: ic && d?.tf === null ? 0 : s.tf,
    gate,
    tdt: s.tdt,
    vf: ic && d?.vf === null ? 0 : s.vf,
    iq: ic ? s.iq : 0,
    thJA: s.thJA,
    ta: op.ta,
    notes,
  };
}
