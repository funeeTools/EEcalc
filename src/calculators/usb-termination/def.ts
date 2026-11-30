/** USB termination — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { type ErrorDetailItem, InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { eValues, nearestE } from '@/core/eseries';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import {
  ADV_LABEL, RA_RANGE, RP_TABLE, SINK_TH, SINK_WIN, SRC_RA_MAX, SRC_RD, TOL_PU, V_HSOH, V_IHZ, V_TERM, VPU_RANGE, ZWIN, Z0_USB,
  gammaSrc, idleV, sinkReads, vHs, vcc, vccRange, type Adv, type CcImpl, type Speed,
} from './model';

export const ID = 'protocol/usb-termination';

export interface UsbState {
  solveFor: 'z' | 'rs';
  speed: Speed;
  rdrv: number;
  spread: number;
  rs: number;
  rsUnit: string;
  z: number;
  vterm: number;
  rpu: number;
  rpuUnit: string;
  rpd: number;
  rpdUnit: string;
  ccImpl: CcImpl;
  adv: Adv;
  vpu: number;
  rp: number;
  rpUnit: string;
  ip: number;
  ipUnit: string;
  rd: number;
  rdUnit: string;
  rdTol: number;
  ra: number;
  raUnit: string;
}

const zMid = (sp: Speed) => (ZWIN[sp][0] + ZWIN[sp][1]) / 2;

export const defaults = (): UsbState => ({
  solveFor: 'rs',
  speed: 'fs',
  rdrv: 10,
  spread: 20,
  rs: 26,
  rsUnit: 'Ω',
  z: 36,
  vterm: 3.3,
  rpu: 1500,
  rpuUnit: 'kΩ',
  rpd: 15e3,
  rpdUnit: 'kΩ',
  ccImpl: 'r5',
  adv: '1a5',
  vpu: 5,
  rp: 22e3,
  rpUnit: 'kΩ',
  ip: 180e-6,
  ipUnit: 'µA',
  rd: 5.1e3,
  rdUnit: 'kΩ',
  rdTol: 0.1,
  ra: 1e3,
  raUnit: 'kΩ',
});

const U_I: Record<string, number> = { 'µA': 1e-6, mA: 1e-3 };
const LIM = { rs: [0, 2000], z: [0.1, 2000] } as const;
/** Resistor units without mΩ: none of these resistors is ever below an ohm. */
const U_R: Record<string, number> = { 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6 };

/** Fill Rp (or the current) and the pull-up supply from Table 4-20. */
function fillRp(s: Record<string, any>) {
  const t = RP_TABLE[s.ccImpl as CcImpl]?.[s.adv as Adv];
  if (!t) return;
  if (s.ccImpl === 'isrc') s.ip = t.v;
  else {
    s.rp = t.v;
    s.vpu = s.ccImpl === 'r5' ? 5 : 3.3;
  }
}

/*
 * Mode-switch harness: the speed select moves the Z_DRV target to the centre of the new window when R_S is being
 * solved (a 36 Ω FS target is outside the HS window), so a speed switch never leaves the page solving for a stale target.
 * Harness run 2026-11-30 (1332 actions): the only medium flags are typed extremes that are real errors (driver ×10 =
 * 100 Ω above a 36 Ω target; target at its 0.1 Ω minimum). R_S max was raised to the Z_DRV max so a typed 2 kΩ target
 * solves instead of failing, and mΩ was dropped from the resistor units (it made 1.5 kΩ read "1.5e+6 mΩ").
 */

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'USB 2.0 data lines',
    fields: [
      {
        kind: 'select',
        key: 'speed',
        label: 'Speed',
        options: [
          { value: 'hs', label: 'High-speed capable (480 Mb/s)' },
          { value: 'fs', label: 'Full-speed only (12 Mb/s)' },
          { value: 'ls', label: 'Low-speed (1.5 Mb/s)' },
        ],
        apply: (v: Speed, s) => {
          if (s.solveFor === 'rs') s.z = zMid(v);
        },
        help: 'High-speed capable: each line is driven (and terminated) by 45 Ω ± 10 %. Full-/low-speed only: 28–44 Ω. The pull-up goes on D+ for full/high speed, on D− for low speed.',
      },
      { kind: 'number', key: 'rdrv', symbol: 'R_drv', label: 'Driver impedance', unit: 'Ω', min: 0, max: 200, help: 'Output impedance of the transceiver’s buffer alone, from its data sheet or IBIS model (typically 5–15 Ω for CMOS). Integrated PHYs with on-chip termination: enter the full value and R_S = 0.' },
      { kind: 'number', key: 'spread', symbol: '±ΔR_drv', label: 'Driver spread', suffix: '%', min: 0, max: 100, help: 'Process, supply and temperature spread of the buffer impedance; the page checks Z_DRV at both ends.' },
      { kind: 'number', key: 'rs', symbol: 'R_S', label: 'Series resistor', units: U_R, unitKey: 'rsUnit', solvable: true, min: LIM.rs[0], max: LIM.rs[1], help: 'External resistor in each data line between the transceiver pin and the connector. Solved: the value that puts Z_DRV on the target.' },
      { kind: 'number', key: 'z', symbol: 'Z_DRV', label: 'Output impedance', unit: 'Ω', solvable: true, min: LIM.z[0], max: LIM.z[1], help: 'Driver impedance seen from the cable, R_drv + R_S. As a target: the window centre (36 Ω full speed, 45 Ω high speed). Solved in the analysis.' },
      { kind: 'number', key: 'vterm', symbol: 'V_TERM', label: 'Pull-up supply', unit: 'V', min: 0.5, max: 6, help: 'Supply of the 1.5 kΩ pull-up: 3.0–3.6 V by the specification.' },
      { kind: 'number', key: 'rpu', symbol: 'R_PU', label: 'Device pull-up', units: U_R, unitKey: 'rpuUnit', min: 100, max: 100e3, help: '1.5 kΩ ± 5 % from V_TERM to D+ (full/high speed) or D− (low speed); signals attach and speed to the host.' },
      { kind: 'number', key: 'rpd', symbol: 'R_PD', label: 'Host pull-downs', units: U_R, unitKey: 'rpdUnit', min: 1e3, max: 1e6, help: '15 kΩ ± 5 % on both D+ and D− at the host or hub port (the ECN allows 14.25–24.8 kΩ).' },
    ],
  },
  {
    kind: 'section',
    title: 'USB Type-C CC',
    fields: [
      {
        kind: 'select',
        key: 'ccImpl',
        label: 'Source pull-up',
        options: [
          { value: 'r5', label: 'Rp to 5 V' },
          { value: 'r33', label: 'Rp to 3.3 V' },
          { value: 'isrc', label: 'Current source' },
        ],
        apply: (_v, s) => fillRp(s),
        help: 'How the source (DFP) pulls CC up. Type-C Table 4-20 fixes the value for each advertisement; this fills it.',
      },
      {
        kind: 'select',
        key: 'adv',
        label: 'Advertised current',
        options: [
          { value: 'def', label: 'Default USB power' },
          { value: '1a5', label: '1.5 A @ 5 V' },
          { value: '3a0', label: '3.0 A @ 5 V' },
        ],
        apply: (_v, s) => fillRp(s),
        help: 'The current the source offers. The page checks that the CC voltage lands in that window for every tolerance corner.',
      },
      { kind: 'number', key: 'vpu', symbol: 'V_pu', label: 'Rp supply', unit: 'V', min: 0.5, max: 25, visible: (s) => s.ccImpl !== 'isrc', help: 'Nominal supply of the Rp resistor: 5 V (spec range 4.75–5.5 V) or 3.3 V ± 5 %.' },
      { kind: 'number', key: 'rp', symbol: 'R_p', label: 'Pull-up Rp', units: U_R, unitKey: 'rpUnit', min: 100, max: 1e6, visible: (s) => s.ccImpl !== 'isrc', help: 'Source pull-up. Table 4-20: 56k/22k/10k to 5 V, 36k/12k/4.7k to 3.3 V. In the plug of a legacy cable or adapter (Type-C to Standard-A or Micro-B) it is 56 kΩ ± 5 % (Table 4-20 note 1).' },
      { kind: 'number', key: 'ip', symbol: 'I_p', label: 'Pull-up current', units: U_I, unitKey: 'ipUnit', min: 1e-6, max: 5e-3, visible: (s) => s.ccImpl === 'isrc', help: 'Source current: 80 µA ± 20 %, 180 µA ± 8 %, 330 µA ± 8 %.' },
      { kind: 'number', key: 'rd', symbol: 'R_d', label: 'Sink pull-down Rd', units: U_R, unitKey: 'rdUnit', min: 100, max: 1e6, help: '5.1 kΩ to ground in the sink (UFP), Table 4-21.' },
      {
        kind: 'select',
        key: 'rdTol',
        label: 'Rd tolerance',
        options: [
          { value: 0.1, label: '± 10 % (reads the current)' },
          { value: 0.2, label: '± 20 % (detects attach only)' },
        ],
        help: 'Table 4-21: a ± 10 % Rd lets the sink read the advertised current; a ± 20 % Rd only lets it detect the source (Table 4-31 window 0.25–2.18 V), so it must assume Default USB power.',
      },
      { kind: 'number', key: 'ra', symbol: 'R_a', label: 'Cable Ra', units: U_R, unitKey: 'raUnit', min: 1, max: 1e5, help: 'Termination on VCONN of an electronically marked cable: 800–1200 Ω. The source must tell it apart from Rd.' },
    ],
  },
];

const fR = (r: number) => si(r, 'Ω', 4);
const fV = (v: number) => si(v, 'V', 3);
const need = (ok: boolean, msg: string, ...detail: ErrorDetailItem[]) => {
  if (!ok) throw new InputError(msg, detail);
};
function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number in the unit shown beside the box.`]);
  return v;
}

export function compute(st: UsbState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: UsbState): CalcReport {
  const s: UsbState = { ...st };
  need(['hs', 'fs', 'ls'].includes(s.speed), 'Speed must be high, full or low speed.', 'USB 2.0 defines three signalling speeds; pick the one the transceiver runs at.');
  need([0.1, 0.2].includes(Number(s.rdTol)), 'Rd tolerance must be ± 10 % or ± 20 %.', 'Table 4-21 allows these two Rd implementations as resistors.');
  need(['r5', 'r33', 'isrc'].includes(s.ccImpl) && ['def', '1a5', '3a0'].includes(s.adv), 'Pick a source pull-up and an advertised current from the lists.', 'The Type-C specification defines three ways to pull CC up and three current levels.');
  need(finite('Driver impedance', s.rdrv) >= 0, 'Driver impedance cannot be negative.', 'The buffer’s own output resistance is a physical resistance: 0 Ω for an ideal switch, about 5–15 Ω for a CMOS USB buffer.');
  need(finite('Driver spread', s.spread) >= 0, 'Driver spread cannot be negative.', 'The spread is a ± percentage around the typical driver impedance.');
  for (const [k, n] of [['vterm', 'Pull-up supply'], ['rpu', 'Device pull-up'], ['rpd', 'Host pull-downs'], ['rd', 'Sink pull-down Rd'], ['ra', 'Cable Ra']] as const)
    need(finite(n, s[k]) > 0, `${n} must be more than 0.`, 'This is a resistor or supply of the bus termination; it cannot be zero or negative. Use the value from the specification or the schematic.');
  if (s.ccImpl === 'isrc') need(finite('Pull-up current', s.ip) > 0, 'Pull-up current must be more than 0.', 'The source advertises its current with 80, 180 or 330 µA into CC; zero means no source is attached.');
  else {
    need(finite('Rp supply', s.vpu) > 0, 'Rp supply must be more than 0.', 'Rp is pulled up to 5 V or 3.3 V; without a supply the CC line stays at 0 V and no sink can detect the source.');
    need(finite('Pull-up Rp', s.rp) > 0, 'Pull-up Rp must be more than 0.', 'A 0 Ω pull-up ties CC straight to the supply; use the Table 4-20 value.');
  }
  const win = ZWIN[s.speed];
  if (s.solveFor === 'rs') {
    need(finite('Output impedance', s.z) > 0, 'Output impedance must be more than 0.', 'The target is the driver impedance seen from the cable: the window centre, 36 Ω for full speed or 45 Ω for high speed.');
    if (s.z < s.rdrv)
      return failReport(
        ID,
        `The driver alone (${fR(s.rdrv)}) is already above the output impedance target (${fR(s.z)}).`,
        [
          'The series resistor adds to the buffer’s own output resistance, so the impedance seen from the cable can only go up from the driver’s value:',
          { eq: 'Z_DRV = R_drv + R_S,  R_S ≥ 0' },
          `Raise the target to at least ${fR(s.rdrv)} (the window is ${win[0]}–${win[1]} Ω), or choose a transceiver with a lower-impedance buffer. If the buffer already sits inside the window, no series resistor is needed.`,
        ],
        { solveFor: s.solveFor },
      );
    s.rs = s.z - s.rdrv;
  } else {
    need(finite('Series resistor', s.rs) >= 0, 'Series resistor cannot be negative.', 'Enter 0 when the transceiver has no external series resistor.');
    s.z = s.rdrv + s.rs;
  }
  return report(s);
}

function report(s: UsbState): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const it = (key: string, label: string, value: number | string, unit: string, display: string, x: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...x });
  const win = ZWIN[s.speed];
  const zLo = s.rdrv * (1 - s.spread / 100) + s.rs;
  const zHi = s.rdrv * (1 + s.spread / 100) + s.rs;
  const zOk = s.z >= win[0] && s.z <= win[1];
  const cornersOk = zLo >= win[0] && zHi <= win[1];
  const rsLo = Math.max(0, win[0] - s.rdrv * (1 - s.spread / 100));
  const rsHi = win[1] - s.rdrv * (1 + s.spread / 100);
  const rsFits = rsHi >= rsLo;
  const rsE = nearestE(Math.max(s.rs, 1), 'E24');
  const line = s.speed === 'ls' ? 'D−' : 'D+';
  const vIdle = idleV(s.vterm, s.rpu, s.rpd);
  const vtLo = Math.min(s.vterm, V_TERM[0]);
  const vtHi = Math.max(s.vterm, V_TERM[1]);
  const vIdleLo = idleV(vtLo, s.rpu * (1 + TOL_PU), s.rpd * (1 - TOL_PU));
  const vIdleHi = idleV(vtHi, s.rpu * (1 - TOL_PU), s.rpd * (1 + TOL_PU));
  const ipu = s.vterm / (s.rpu + s.rpd);
  const g = gammaSrc(s.z);
  const vhs = vHs(s.z);

  // ── Type-C CC
  const t = RP_TABLE[s.ccImpl][s.adv];
  const isI = s.ccImpl === 'isrc';
  const vpuR: [number, number] = isI ? [0, 0] : s.ccImpl === 'r5' ? [s.vpu * (VPU_RANGE.r5[0] / 5), s.vpu * (VPU_RANGE.r5[1] / 5)] : [s.vpu * 0.95, s.vpu * 1.05];
  const rpR: [number, number] = [s.rp * (1 - t.tol), s.rp * (1 + t.tol)];
  const ipR: [number, number] = [s.ip * (1 - t.tol), s.ip * (1 + t.tol)];
  const vcc0 = vcc(s.ccImpl, s.vpu, s.rp, s.ip, s.rd);
  const rdT = Number(s.rdTol) === 0.2 ? 0.2 : 0.1;
  const attachOnly = rdT === 0.2;
  const [vccLo, vccHi] = vccRange(s.ccImpl, vpuR, rpR, ipR, [s.rd * (1 - rdT), s.rd * (1 + rdT)]);
  const reads = sinkReads(vcc0);
  // Table 4-31: a ± 20 % Rd sink only checks vRd-Connect (0.25–2.18 V); Table 4-32 windows otherwise
  const want: [number, number] = attachOnly ? [0.25, 2.18] : SINK_WIN[s.adv];
  const wantTxt = attachOnly ? 'attach window (± 20 % Rd)' : `${ADV_LABEL[s.adv]} window`;
  // Table 4-32 gives its windows to 10 mV; the spec's own Rp/Rd corners reach 1.164 V (1.5 A) and 2.042 V (3.0 A), so allow the rounding.
  const RND = 0.005;
  const ccOk = vccLo >= want[0] - RND && vccHi <= want[1] + RND;
  const srcWin = SRC_RD[s.adv];
  const srcOk = vccLo >= srcWin[0] - RND && vccHi <= srcWin[1] + RND;
  // worst case over the cable's Ra (Table 4-22: up to 1.2 kΩ) as well as the entered value
  const raHi = Math.max(s.ra, RA_RANGE[1]);
  const [, vRaHi] = vccRange(s.ccImpl, vpuR, rpR, ipR, [raHi, raHi]);
  const vRa = vcc(s.ccImpl, s.vpu, s.rp, s.ip, s.ra);
  const raOk = vRaHi <= SRC_RA_MAX[s.adv];
  const readTxt = reads === 'none' ? 'nothing (below vRa 0.2 V)' : attachOnly ? 'attach only (Default USB power)' : ADV_LABEL[reads];

  const prim: ResultItem[] = [];
  if (s.solveFor === 'rs') prim.push(it('rs', 'Series resistor', s.rs, 'Ω', fR(s.rs), { symbol: 'R_S', solved: true, primary: true, note: `nearest E24 ${fR(rsE)} → Z_DRV = ${fR(s.rdrv + rsE)}` }));
  prim.push(it('z', 'Driver output impedance', s.z, 'Ω', fR(s.z), { symbol: 'Z_DRV', solved: s.solveFor === 'z', primary: true, tone: !zOk ? 'fail' : !cornersOk ? 'warn' : 'pass', note: `window ${win[0]}–${win[1]} Ω · spread ${fR(zLo)}–${fR(zHi)}` }));
  prim.push(it('vidle', `Idle voltage on ${line}`, vIdle, 'V', fV(vIdle), { symbol: 'V_idle', primary: true, tone: vIdleLo < V_IHZ[0] ? 'warn' : '', note: `worst case ${fV(vIdleLo)}–${fV(vIdleHi)} · spec 2.7–3.6 V` }));
  prim.push(it('vcc', 'CC voltage on Rd', vcc0, 'V', fV(vcc0), { symbol: 'V_CC', primary: true, tone: ccOk ? 'pass' : 'fail', note: `sink reads ${readTxt} · range ${fV(vccLo)}–${fV(vccHi)}` }));

  const sec: ResultItem[] = [
    it('zlo', 'Z_DRV, low corner', zLo, 'Ω', fR(zLo), { group: 'Data lines', tone: zLo < win[0] ? 'fail' : '', note: `R_drv − ${s.spread} %` }),
    it('zhi', 'Z_DRV, high corner', zHi, 'Ω', fR(zHi), { group: 'Data lines', tone: zHi > win[1] ? 'fail' : '', note: `R_drv + ${s.spread} %` }),
    it('rsWin', 'R_S range for the window', rsLo, 'Ω', rsFits ? `${fR(rsLo)} … ${fR(rsHi)}` : 'none: driver spread wider than the window', { group: 'Data lines', tone: rsFits ? '' : 'fail', note: rsFits ? 'keeps both corners inside' : `driver spans ${fR(2 * s.rdrv * s.spread / 100)}, window ${fR(win[1] - win[0])}` }),
    it('gamma', 'Reflection at this end', g, '', `Γ = ${g.toFixed(3)}`, { symbol: 'Γ', group: 'Data lines', note: `Z_DRV against Z₀/2 = ${Z0_USB / 2} Ω per line` }),
  ];
  if (s.speed === 'hs') sec.push(it('vhs', 'HS high level', vhs, 'V', si(vhs, 'V', 3), { symbol: 'V_HSOH', group: 'Data lines', tone: vhs < V_HSOH[0] || vhs > V_HSOH[1] ? 'warn' : '', note: '17.78 mA into Z_DRV ∥ 45 Ω · spec 360–440 mV' }));
  sec.push(
    it('vidleLo', 'Idle, worst low', vIdleLo, 'V', fV(vIdleLo), { group: 'Pull-up', tone: vIdleLo < V_IHZ[0] ? 'fail' : 'pass', note: `V_TERM ${fV(vtLo)}, R_PU +5 %, R_PD −5 % · ≥ 2.7 V` }),
    it('vidleHi', 'Idle, worst high', vIdleHi, 'V', fV(vIdleHi), { group: 'Pull-up', tone: vIdleHi > V_IHZ[1] ? 'fail' : '', note: `V_TERM ${fV(vtHi)}, R_PU −5 %, R_PD +5 % · ≤ 3.6 V` }),
    it('ipu', 'Pull-up current', ipu, 'A', si(ipu, 'A', 3), { symbol: 'I_PU', group: 'Pull-up', note: `through R_PU + R_PD · ${si(ipu * ipu * s.rpu, 'W', 2)} in R_PU` }),
    it('vccLo', 'CC voltage, low corner', vccLo, 'V', fV(vccLo), { group: 'Type-C CC', tone: vccLo < want[0] - RND ? 'fail' : '', note: `${wantTxt} ${want[0]}–${want[1]} V` }),
    it('vccHi', 'CC voltage, high corner', vccHi, 'V', fV(vccHi), { group: 'Type-C CC', tone: vccHi > want[1] + RND ? 'fail' : '', note: `${isI ? `I_p ± ${t.tol * 100} %` : `R_p ± ${t.tol * 100} %, supply range`}, R_d ± ${rdT * 100} %` }),
    it('srcOk', 'Source sees Rd', srcOk ? 1 : 0, '', srcOk ? 'yes' : 'not in every corner', { group: 'Type-C CC', tone: srcOk ? 'pass' : 'fail', note: `vRd at the source ${srcWin[0]}–${srcWin[1]} V` }),
    it('vra', 'Voltage on Ra', vRa, 'V', fV(vRa), { symbol: 'V_Ra', group: 'Type-C CC', tone: raOk ? 'pass' : 'fail', note: `up to ${fV(vRaHi)} with Ra ≤ ${si(raHi, 'Ω', 3)} · must stay below ${SRC_RA_MAX[s.adv]} V (vRa)` }),
    it('ipCc', 'CC current into Rd', vcc0 / s.rd, 'A', si(vcc0 / s.rd, 'A', 3), { group: 'Type-C CC' }),
  );
  rep.results = [...prim, ...sec];
  rep.status = zOk && vIdleLo >= V_IHZ[0] && ccOk && raOk ? { text: 'WITHIN SPEC', tone: 'pass' } : { text: 'OUT OF SPEC', tone: 'fail' };
  rep.summary = `${s.speed === 'hs' ? 'High-speed' : s.speed === 'fs' ? 'Full-speed' : 'Low-speed'} · Z_DRV window ${win[0]}–${win[1]} Ω · pull-up on ${line} · CC ${ADV_LABEL[s.adv]}`;

  // ── warnings and notes
  if (!zOk) rep.warnings.push(`Z_DRV = ${fR(s.z)} is outside the ${win[0]}–${win[1]} Ω window: use R_S ≈ ${fR(Math.max(0, zMid(s.speed) - s.rdrv))} for the centre.`);
  else if (!cornersOk && !rsFits) rep.warnings.push(`No series resistor keeps both driver corners inside: the buffer spreads over ${fR(2 * s.rdrv * s.spread / 100)}, wider than the ${fR(win[1] - win[0])} window. Use a buffer with a tighter (or calibrated) output impedance.`);
  else if (!cornersOk) rep.warnings.push(`With a ±${s.spread} % driver spread Z_DRV spans ${fR(zLo)}–${fR(zHi)} and leaves the window: move R_S toward the centre or use a buffer with tighter impedance.`);
  if (vIdleLo < V_IHZ[0]) rep.warnings.push(`The idle ${line} can fall to ${fV(vIdleLo)}, below the 2.7 V the host needs to detect attach and speed: keep R_PU at 1.5 kΩ (≤ 1575 Ω) and V_TERM ≥ 3.0 V.`);
  if (vIdleHi > V_IHZ[1]) rep.warnings.push(`The idle ${line} can reach ${fV(vIdleHi)}, above 3.6 V: lower V_TERM (3.0–3.6 V).`);
  if (!ccOk) rep.warnings.push(`Over its tolerances the CC voltage spans ${fV(vccLo)}–${fV(vccHi)}, not inside the ${wantTxt} (${want[0]}–${want[1]} V): ${attachOnly ? 'the sink may not detect the source' : 'a sink may read the wrong current'}. Use the Table 4-20 Rp with its tolerance and Rd = 5.1 kΩ.`);
  if (!raOk) rep.warnings.push(`A cable’s Ra can reach ${fV(vRaHi)}, above the ${SRC_RA_MAX[s.adv]} V the source uses to tell Ra from Rd: the source may treat a marked cable as a sink.`);
  if (s.speed === 'hs' && (vhs < V_HSOH[0] || vhs > V_HSOH[1])) rep.warnings.push(`The HS high level is ${si(vhs, 'V', 3)}, outside 400 mV ± 10 %: the termination is off nominal.`);
  if (s.speed === 'hs' && s.rs > 0 && s.rdrv < 1) rep.notes.push('Most high-speed PHYs terminate on chip (45 Ω calibrated); add no series resistor unless the data sheet asks for it.');
  if (s.speed === 'ls') rep.notes.push('Low-speed edges are slew-limited (75–300 ns rise time), and the captive cable plus device must present 200–450 pF per line (USB 2.0 §7.1.1.2), so the impedance window matters less than the rise time; the cable acts as a lumped load.');
  if (attachOnly && s.adv !== 'def') rep.notes.push(`A ± 20 % Rd sink cannot read the ${ADV_LABEL[s.adv]} advertisement and must draw only Default USB power.`);
  rep.notes.push('CC windows are checked with 5 mV of slack: Table 4-32 quotes them to 10 mV, and the specification’s own Rp/Rd corners reach 1.164 V and 2.042 V.');
  if (s.rpd > 15.75e3) rep.notes.push('Pull-downs above 15.75 kΩ (the ECN allows up to 24.8 kΩ) raise the idle voltage of a 1.5 kΩ pull-up toward 4 V; the device must tolerate it.');
  rep.notes.push('Corners use the specification’s tolerances: R_PU and R_PD ± 5 %, V_TERM 3.0–3.6 V (or your value if outside), Rp per Table 4-20, Rd ± 10 %.');

  rep.tables = [rsTable(s, win)];
  rep.graphs = graphs(s, win, vcc0, zLo, zHi);
  rep.details = { zLo, zHi, vIdleLo, vIdleHi, vccLo, vccHi, reads, rsE, vRa, vRaHi };
  return rep;
}

function rsTable(s: UsbState, win: [number, number]): TableSpec {
  const vals = [0, ...eValues('E24', 1, 100)].filter((r) => r + s.rdrv * (1 + s.spread / 100) > win[0] - 12 && r + s.rdrv * (1 - s.spread / 100) < win[1] + 12).slice(0, 14);
  const rows = vals.map((r) => ({ rs: r, z: s.rdrv + r, zlo: s.rdrv * (1 - s.spread / 100) + r, zhi: s.rdrv * (1 + s.spread / 100) + r }));
  return {
    id: 'rs',
    title: 'E24 series resistors',
    columns: [
      { key: 'rs', label: 'R_S', unit: 'Ω' },
      { key: 'z', label: 'Z_DRV', unit: 'Ω' },
      { key: 'zlo', label: 'low corner', unit: 'Ω' },
      { key: 'zhi', label: 'high corner', unit: 'Ω' },
    ],
    rows,
    display: rows.map((r) => ({ rs: fR(r.rs), z: fR(r.z), zlo: fR(r.zlo), zhi: fR(r.zhi) })),
    rowTones: rows.map((r) => (r.zlo >= win[0] && r.zhi <= win[1] ? 'pass' : r.z >= win[0] && r.z <= win[1] ? 'warn' : 'fail')),
    note: `Driver ${fR(s.rdrv)} ± ${s.spread} %. Green: both corners inside ${win[0]}–${win[1]} Ω; yellow: only the typical value; red: outside.`,
  };
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));

function graphs(s: UsbState, win: [number, number], vcc0: number, zLo: number, zHi: number): GraphSpec[] {
  const isI = s.ccImpl === 'isrc';
  const xs = isI ? logspace(20e-6, 1e-3, 160) : logspace(1e3, 200e3, 160);
  const cc = xs.map((x) => (isI ? x * s.rd : vcc(s.ccImpl, s.vpu, x, 0, s.rd)));
  const ths = [
    { value: SINK_TH.ra, label: 'vRa 0.2 V' },
    { value: SINK_TH.usb, label: '0.66 V' },
    { value: SINK_TH.a15, label: '1.23 V' },
    { value: 2.04, label: '2.04 V' },
  ];
  const rsx = Array.from({ length: 121 }, (_, i) => (i * Math.max(80, s.rs * 1.5)) / 120);
  return [
    {
      id: 'cc-vs-rp',
      title: isI ? 'CC voltage vs pull-up current' : 'CC voltage vs Rp',
      subtitle: `R_d = ${fR(s.rd)}${isI ? '' : `, ${fV(s.vpu)} pull-up`} · sink thresholds from Type-C Table 4-32`,
      x: isI ? { label: 'Pull-up current I_p', unit: 'A', log: true } : { label: 'Pull-up R_p', unit: 'Ω', log: true },
      y: [{ id: 'v', label: 'CC voltage on Rd', unit: 'V' }],
      series: [{ label: 'V_CC', x: xs, y: cc, axis: 'v', width: 2.4 }],
      hlines: ths.map((h, i) => ({ ...h, axis: 'v', color: i === 3 ? '#8b1e1e' : '#9a8f7a', dash: [5, 3] })),
      vlines: [{ value: isI ? s.ip : s.rp, label: isI ? `I_p = ${si(s.ip, 'A', 3)}` : `R_p = ${si(s.rp, 'Ω', 3)}`, color: '#9a8f7a' }],
      markers: [{ x: isI ? s.ip : s.rp, y: vcc0, axis: 'v', label: fV(vcc0) }],
    },
    {
      id: 'z-vs-rs',
      title: 'Driver output impedance vs series resistor',
      subtitle: `R_drv = ${fR(s.rdrv)} ± ${s.spread} %`,
      x: { label: 'Series resistor R_S', unit: 'Ω' },
      y: [{ id: 'z', label: 'Z_DRV', unit: 'Ω' }],
      series: [
        { label: 'typical', x: rsx, y: rsx.map((r) => s.rdrv + r), axis: 'z', width: 2.4 },
        { label: 'low corner', x: rsx, y: rsx.map((r) => s.rdrv * (1 - s.spread / 100) + r), axis: 'z', width: 1.2, dash: [4, 3], color: '#9a8f7a' },
        { label: 'high corner', x: rsx, y: rsx.map((r) => s.rdrv * (1 + s.spread / 100) + r), axis: 'z', width: 1.2, dash: [4, 3], color: '#6b5b95' },
      ],
      hlines: [
        { value: win[0], label: `${win[0]} Ω`, axis: 'z', color: '#8b1e1e', dash: [6, 4] },
        { value: win[1], label: `${win[1]} Ω`, axis: 'z', color: '#8b1e1e', dash: [6, 4] },
      ],
      markers: [{ x: s.rs, y: s.z, axis: 'z', label: `${fR(s.z)} (${fR(zLo)}–${fR(zHi)})` }],
    },
  ];
}

export const def: CalcDef<UsbState> = {
  id: ID,
  version: '0.1.1',
  method:
    'USB 2.0 ch. 7: Z_DRV = R_drv + R_S in 28–44 Ω (FS/LS) or 40.5–49.5 Ω (HS-capable, also the 45 Ω HS termination), V_HSOH = 17.78 mA × (Z ∥ 45 Ω), idle level V_TERM·R_PD/(R_PU + R_PD) ≥ 2.7 V at the tolerance corners. Type-C R1.3: Rp/current per Table 4-20, Rd 5.1 kΩ, V_CC = V·Rd/(Rp + Rd) or I·Rd over the tolerances against the Table 4-32 sink windows and Tables 4-28…30 source windows, Ra 800–1200 Ω.',
  fields,
  defaults,
  solve: {
    default: 'rs',
    analysis: 'z',
    options: [
      { key: 'z', label: 'Output impedance from R_S (analysis)' },
      { key: 'rs', label: 'Series resistor for a target impedance' },
    ],
  },
  compute,
  examples: [
    { id: 'default', label: 'Full-speed MCU, 10 Ω buffer: R_S for 36 Ω, 1.5 A Type-C source', state: defaults() },
    { id: 'fs-22r', label: 'Full-speed MCU with the usual 22 Ω resistors (analysis)', state: { ...defaults(), solveFor: 'z', speed: 'fs', rdrv: 10, rs: 22 } },
    { id: 'hs-phy', label: 'High-speed PHY, 5 Ω buffer: R_S for 45 Ω; 3.0 A Rp to 3.3 V', state: { ...defaults(), solveFor: 'rs', speed: 'hs', rdrv: 5, spread: 10, z: 45, ccImpl: 'r33', adv: '3a0', vpu: 3.3, rp: 4.7e3 } },
    { id: 'ls-isrc', label: 'Low-speed device (pull-up on D−); 80 µA current-source source', state: { ...defaults(), solveFor: 'z', speed: 'ls', rdrv: 12, rs: 27, ccImpl: 'isrc', adv: 'def', ip: 80e-6 } },
    { id: 'bad-rp', label: 'Wrong part: 10 kΩ Rp to 3.3 V reads as 1.5 A, not 3.0 A', state: { ...defaults(), solveFor: 'z', rs: 27, ccImpl: 'r33', adv: '3a0', vpu: 3.3, rp: 10e3 } },
  ],
};
