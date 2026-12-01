/**
 * Class-D amplifier losses and efficiency, compared with class AB — equations only (pure, SI in/out).
 *
 * Output stage: half bridge (one leg, single-ended) or full bridge (two legs, BTL), each leg two switches between the
 * bus V_bus and ground, an LC output filter (inductor DCR per leg) and a resistive load R_L. Sine output of average
 * power P per channel; the filter removes the carrier, so the load current is i = I_pk·sin ωt with
 *   I_pk = √(2P/R_L),  I_rms = √(P/R_L),  mean |i| = 2·I_pk/π.
 * Per channel, with k = number of legs (1 or 2):
 *   conduction   P_cond = k · R_DS(on) · I_rms²         (the load current always flows through one switch per leg)
 *   filter DCR   P_L    = k · DCR · I_rms²
 *   switching    P_sw   = k · ½ · V_bus · |i|‾ · (t_r + t_f) · f_sw   (one hard-switched device per leg)
 *   C_oss        P_oss  = k · 2 · ½ · C_oss · V_bus² · f_sw
 *   gate drive   P_g    = k · 2 · Q_g · V_drv · f_sw
 * International Rectifier AN-1070 (J. Cerezo), “Class D audio amplifier performance relationship to MOSFET
 * parameters”: P_COND = I_D,rms²·R_DS(on); P_SW = ½·I_D·V_bus·(t_r + t_f)·f_sw + ½·C_oss·V_bus²·f_sw (+ Q_rr term);
 * P_GATE = 2·Q_g·V_driver·f_sw. The reverse-recovery term needs an empirical factor K and is left out.
 * Quiescent: P_q = V_bus · I_q for the whole device (idle switching, bias, logic; data-sheet value).
 *
 * Unclipped power limit (100 % modulation), TI TPA3116D2 data sheet SLOS708G eq. 2:
 *   P_max = (V_P · R_L / (R_L + 2R_S))² / (2R_L),  R_S = R_DS(on) + filter resistance, V_P = V_bus for a bridge;
 * for a half bridge V_P = V_bus/2 and one R_S. The data-sheet ratings (1 % / 10 % THD) differ from it and are shown separately for the presets.
 *
 * Class AB on the same bus and topology: ideal class-B supply power plus a bias current I_q,AB per channel,
 *   P_S = 2·V_S·I_pk/π + V_bus·I_q,AB,  V_S = V_bus/2 (half bridge, ±V_bus/2 rails) or V_bus (bridge)
 * (Sedra & Smith, Microelectronic Circuits, §12.3; reused from the power-amplifier page’s `supplyPower`).
 */

import { supplyPower } from '@/calculators/audio-amp-gain/model';

export type Bridge = 'fb' | 'hb';

export const legs = (b: Bridge) => (b === 'fb' ? 2 : 1);

export interface Stage {
  bridge: Bridge;
  vbus: number;
  rl: number;
  rds: number;
  dcr: number;
  fsw: number;
  /** t_r + t_f, s */
  tsw: number;
  qg: number;
  vdrv: number;
  coss: number;
}

export interface Losses {
  cond: number;
  dcr: number;
  sw: number;
  coss: number;
  gate: number;
  /** sum of the above, one channel */
  total: number;
}

/** Losses of one channel at average sine output power p. */
export function channelLosses(st: Stage, p: number): Losses {
  const k = legs(st.bridge);
  const i2 = p / st.rl;
  const ipk = Math.sqrt(2 * i2);
  const iAbs = (2 * ipk) / Math.PI;
  const cond = k * st.rds * i2;
  const dcr = k * st.dcr * i2;
  const sw = k * 0.5 * st.vbus * iAbs * st.tsw * st.fsw;
  const coss = k * st.coss * st.vbus * st.vbus * st.fsw;
  const gate = k * 2 * st.qg * st.vdrv * st.fsw;
  return { cond, dcr, sw, coss, gate, total: cond + dcr + sw + coss + gate };
}

/** Peak load voltage at 100 % modulation (unclipped limit). */
export function vpkMax(st: Stage): number {
  const k = legs(st.bridge);
  const vp = st.bridge === 'fb' ? st.vbus : st.vbus / 2;
  return (vp * st.rl) / (st.rl + k * (st.rds + st.dcr));
}
export const pMax = (st: Stage) => vpkMax(st) ** 2 / (2 * st.rl);

/** Bus voltage that just reaches power p unclipped. */
export function vbusFor(st: Stage, p: number): number {
  const k = legs(st.bridge);
  const vp = (Math.sqrt(2 * p * st.rl) * (st.rl + k * (st.rds + st.dcr))) / st.rl;
  return st.bridge === 'fb' ? vp : 2 * vp;
}

export interface Efficiency {
  losses: Losses;
  /** whole-device loss, all channels plus quiescent */
  loss: number;
  pq: number;
  eta: number;
  /** heat in the amplifier itself (inductor DCR loss is in the filter) */
  heatAmp: number;
}

export function classD(st: Stage, p: number, nch: number, iq: number): Efficiency {
  const losses = channelLosses(st, p);
  const pq = st.vbus * iq;
  const loss = nch * losses.total + pq;
  const out = nch * p;
  return { losses, loss, pq, eta: out + loss > 0 ? out / (out + loss) : 0, heatAmp: loss - nch * losses.dcr };
}

export interface ClassAB {
  ps: number;
  pd: number;
  eta: number;
}

/** Ideal class B plus bias current on the same bus and topology, one channel. */
export function classAB(bridge: Bridge, vbus: number, rl: number, p: number, iqAB: number): ClassAB {
  const vp = Math.sqrt(2 * p * rl);
  const ps = supplyPower(vp, rl, vbus, bridge === 'fb' ? 'btl' : 'se') + vbus * iqAB;
  return { ps, pd: ps - p, eta: ps > 0 ? p / ps : 0 };
}
