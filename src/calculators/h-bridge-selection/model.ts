/**
 * H-bridge for a brushed DC motor: requirements, losses per switch and junction temperature. Pure, SI in/out
 * (temperatures in °C, tempco α in 1/°C). Shared with ../motor-driver-power.
 *
 * Sign-magnitude PWM, forward: leg A switches at duty D, leg B holds the motor's other end (Mohan, Undeland &
 * Robbins, Power Electronics 3e, §7-6 and ch. 13). The current always flows through two switches:
 *   on (D):        HS-A + LS-B
 *   off, slow decay (synchronous low-side recirculation): LS-A + LS-B
 *   off, fast decay (synchronous reverse, the opposite diagonal):  LS-A + HS-B
 * Conduction, per switch with conduction share s: P = s·I_rms²·R_DS(on)(T_J), I_rms² = I² + ΔI²/12 (triangular
 *   ripple ΔI_pp on the mean I: the mean square of a linear ramp in each interval), R(T) = R₂₅·(1 + α(T − 25 °C)).
 *   Bipolar bridges (L298): P = s·(V₀·I + r·I_rms²) with the data-sheet total drop V_CE,sat(H)+V_CE,sat(L)
 *   fitted as V₀ + r·I through its 1 A and 2 A typical points, split equally over the two transistors.
 * Switching (hard-switched devices: HS-A; in fast decay also LS-B, because both legs commutate):
 *   from output rise/fall times (TI DRV8874 data sheet SLVSF66A eq. 12–13; Mohan eq. 2-6):
 *     E = ½·V·(I_v·t_r + I_p·t_f) per period (turn-on at the valley, turn-off at the peak current)
 *   or for discrete MOSFETs from the gate charges, reusing ../mosfet-dissipation (Balogh, TI SLUA618A):
 *     E = E_on + E_off + C_oss,eff·V² + Q_rr·V (own and opposite output charge, opposite body-diode recovery)
 * Dead time: the opposite device's body diode carries the current for t_dt at each of the two edges:
 *   P = V_F·t_dt·f·(I_p + max(I_v, 0))  (same expression as ../mosfet-dissipation, synchronous rectifier)
 * Quiescent (integrated drivers): P_q = V_M·I_VM (SLVSF66A eq. 9). Discrete gate drive: Q_g·V_drv·f per
 *   switching FET, dissipated in the gate driver (SLUA618A eq. 10), not in the FETs.
 * Junction temperature: T_J = T_A + θ_JA·P(T_J), linear in T_J, solved in closed form (runaway when
 *   θ_JA·α·P_cond,25 ≥ 1). An integrated bridge is one die (sum of all four switches + quiescent); a discrete
 *   bridge has one θ_JA per FET and the hottest FET is reported.
 */

import { edges as fetEdges } from '../mosfet-dissipation/model';

export type Decay = 'slow' | 'fast';
export type SwName = 'HS-A' | 'LS-A' | 'HS-B' | 'LS-B';
export const SWITCHES: SwName[] = ['HS-A', 'LS-A', 'HS-B', 'LS-B'];

/** Integrated driver data (one H-bridge). Values from the data sheets listed in `src`; null = not specified. */
export interface Driver {
  label: string;
  kind: 'mos' | 'bjt';
  /** recommended operating supply range and absolute maximum, V */
  vmMin: number;
  vmMax: number;
  vAbs: number;
  /** peak output current rating, A */
  iPeak: number;
  /** continuous (rms/DC) rating, A; null when the data sheet gives only a thermal limit */
  iCont: number | null;
  /** overcurrent-protection trip, minimum, A (null: no OCP) */
  iOcp: number | null;
  /** highest PWM input frequency, Hz (null: no input limit given) */
  fMax: number | null;
  /** high-side and low-side on-resistance at 25 °C (bipolar: the slope r of each V_CE,sat), Ω */
  rHs: number;
  rLs: number;
  /** bipolar: fixed part of the total drop V_CE,sat(H) + V_CE,sat(L), V (0.7 + 0.7 V for the L298 fit) */
  v0: number;
  /** H-bridges in the package: θ_JA is for the whole package, so a second bridge in use adds its heat */
  bridges: 1 | 2;
  /** R_DS(on) tempco, %/°C, and how it was obtained */
  alphaPct: number;
  /** output rise/fall times, s (null: not specified) */
  tr: number | null;
  tf: number | null;
  tdt: number;
  vf: number | null;
  /** supply current while active, A */
  iq: number;
  /** junction-to-ambient, °C/W (JEDEC board); null: board-dependent curve only */
  thJA: number | null;
  tjMax: number;
  src: string;
}

/**
 * Data-sheet values (fetched and read Nov 2026; typical unless noted). α: DRV8874 from its worked example
 * (R_DS(on) ×1.25 at 85 °C → 0.417 %/°C); DRV8871 from its example ("at 58 °C [ambient] the sum of R_DS(ON) is
 * about 0.72 Ω", junction 80 °C): 0.565 Ω at 25 °C → 0.72 Ω taken at T_J ≈ 80 °C → 0.50 %/°C (taken at the 58 °C
 * ambient it would be 0.83 %/°C; R_DS(on) follows the junction, so T_J is used); DRV8833 and VNH5019A-E only give a
 * maximum at a hot temperature, so α spans typical-at-25 °C to maximum-hot (an envelope, conservative); L298 gives
 * no temperature data (α = 0). DRV8833: its 50 kHz is the internal current-chopping frequency, not an input limit
 * (f_max null). L298 I_S 50 mA (Ven = H, Vi = H) is the whole chip with both bridges enabled: 25 mA per bridge.
 * L298 V_CE,sat fits through the typical 1 A and 2 A points: source 0.7 V + 0.65 Ω, sink 0.7 V + 0.5 Ω.
 */
export const DRIVERS: Record<string, Driver> = {
  drv8833: { label: 'TI DRV8833 (per bridge)', kind: 'mos', vmMin: 2.7, vmMax: 10.8, vAbs: 11.8, iPeak: 2, iCont: 1.5, iOcp: 2, fMax: null, rHs: 0.2, rLs: 0.16, v0: 0, bridges: 2, alphaPct: 1.11, tr: 180e-9, tf: 160e-9, tdt: 450e-9, vf: null, iq: 1.7e-3, thJA: 40.5, tjMax: 150, src: 'SLVSAR1E: HS 200 + LS 160 mΩ typ (25 °C), 600 mΩ max (85 °C); 1.5 A rms, 2 A peak (PWP); R_θJA 40.5 °C/W (PWP)' },
  drv8871: { label: 'TI DRV8871', kind: 'mos', vmMin: 6.5, vmMax: 45, vAbs: 50, iPeak: 3.6, iCont: 2, iOcp: 3.7, fMax: 200e3, rHs: 0.307, rLs: 0.258, v0: 0, bridges: 1, alphaPct: 0.5, tr: null, tf: null, tdt: 220e-9, vf: 0.8, iq: 3e-3, thJA: 41.1, tjMax: 150, src: 'SLVSCY9B: HS 307 + LS 258 mΩ; 3.6 A peak; 2 A rms measured at 25 °C on FR-4; R_θJA 41.1 °C/W (DDA)' },
  drv8874: { label: 'TI DRV8874', kind: 'mos', vmMin: 4.5, vmMax: 37, vAbs: 40, iPeak: 6, iCont: null, iOcp: 6, fMax: 100e3, rHs: 0.1, rLs: 0.1, v0: 0, bridges: 1, alphaPct: 0.417, tr: 150e-9, tf: 150e-9, tdt: 100e-9, vf: 0.9, iq: 3e-3, thJA: 36, tjMax: 150, src: 'SLVSF66A: HS 100 + LS 100 mΩ; 6 A peak; t_r = t_f = 150 ns; R_θJA 36.0 °C/W (PWP)' },
  l298: { label: 'ST L298 (per bridge)', kind: 'bjt', vmMin: 4.8, vmMax: 46, vAbs: 50, iPeak: 3, iCont: 2, iOcp: null, fMax: 40e3, rHs: 0.65, rLs: 0.5, v0: 1.4, bridges: 2, alphaPct: 0, tr: 0.7e-6, tf: 0.2e-6, tdt: 0, vf: null, iq: 25e-3, thJA: 35, tjMax: 130, src: 'DS0218 rev 5: I_S 50 mA whole chip (25 mA per bridge); total drop 2.55 V at 1 A, 3.7 V at 2 A (typ); 2 A DC, 3 A non-repetitive; R_θJA 35 °C/W (Multiwatt15); external diodes' },
  vnh5019: { label: 'ST VNH5019A-E', kind: 'mos', vmMin: 5.5, vmMax: 24, vAbs: 41, iPeak: 30, iCont: 30, iOcp: 30, fMax: 20e3, rHs: 0.012, rLs: 0.006, v0: 0, bridges: 1, alphaPct: 0.889, tr: 1e-6, tf: 1e-6, tdt: 0, vf: 0.6, iq: 4e-3, thJA: null, tjMax: 150, src: 'DocID15701 rev 11: HS 12 + LS 6 mΩ typ (25 °C), 38 mΩ max (150 °C); 30 A; t_r = t_f = 1 µs; R_θJA depends on copper area (Fig. 18)' },
};

/** Gate-charge data of a discrete MOSFET (the ../mosfet-dissipation part fields). */
export interface FetGate {
  vth: number;
  gfs: number;
  qg: number;
  qgs: number;
  qgd: number;
  qgth: number;
  rgInt: number;
  coss: number;
  qrr: number;
}

export interface BridgeIn {
  /** 'ic': one die with θ_JA for the package; 'discrete': four FETs, θ_JA each */
  build: 'ic' | 'discrete';
  kind: 'mos' | 'bjt';
  vs: number;
  /** mean motor current, A (≥ 0) */
  i: number;
  /** peak-to-peak ripple, A */
  dI: number;
  /** mean square of the ripple, A² (default ΔI²/12, a triangle) */
  acSq?: number;
  /** duty of the switching high side (0…1) */
  d: number;
  f: number;
  decay: Decay;
  /** high-side and low-side on-resistance at 25 °C (bipolar: slope r per transistor), Ω */
  rHs: number;
  rLs: number;
  /** per-switch fixed drop (bipolar), V */
  v0Sw: number;
  /** 1/°C */
  alpha: number;
  /** switching model: from output edge times, or from gate charges (discrete) */
  swModel: 'times' | 'charge';
  tr: number;
  tf: number;
  gate?: FetGate & { vdrv: number; rDrv: number; rgExt: number };
  tdt: number;
  vf: number;
  iq: number;
  thJA: number;
  ta: number;
}

export interface SwLoss {
  name: SwName;
  /** conduction share of the period */
  share: number;
  cond: number;
  sw: number;
  dt: number;
  total: number;
  tj: number;
}

export interface BridgeOut {
  irms: number;
  iPk: number;
  iV: number;
  sw: SwLoss[];
  cond: number;
  swLoss: number;
  dt: number;
  q: number;
  /** gate-drive power (discrete, in the gate driver) */
  gate: number;
  total: number;
  /** junction temperature: the die (ic) or the hottest FET (discrete), °C */
  tj: number;
  hottest: SwName;
  runaway: boolean;
}

/** Conduction share of each switch over one period. */
export function shares(d: number, decay: Decay): Record<SwName, number> {
  return decay === 'slow' ? { 'HS-A': d, 'LS-A': 1 - d, 'HS-B': 0, 'LS-B': 1 } : { 'HS-A': d, 'LS-A': 1 - d, 'HS-B': 1 - d, 'LS-B': d };
}
/** Hard-switched devices and the devices whose body diode carries the dead time. */
export const HARD: Record<Decay, SwName[]> = { slow: ['HS-A'], fast: ['HS-A', 'LS-B'] };
export const DIODE: Record<Decay, SwName[]> = { slow: ['LS-A'], fast: ['LS-A', 'HS-B'] };

/** Switching energy per period of one hard-switched device, J. */
export function swEnergy(p: BridgeIn, iV: number, iPk: number): number {
  if (p.swModel === 'charge' && p.gate) {
    const g = p.gate;
    const e = fetEdges({
      role: 'switch', v: p.vs, iL: p.i, dIL: p.dI, d: p.d, fsw: p.f, rds25: p.rHs, alpha: p.alpha, vth: g.vth, gfs: g.gfs, qg: g.qg, qgs: g.qgs, qgd: g.qgd, qgth: g.qgth,
      rgInt: g.rgInt, coss: g.coss, cossOpp: g.coss, vsd: p.vf, vdrv: g.vdrv, rSrc: g.rDrv, rSnk: g.rDrv, rgExt: g.rgExt, tdt: p.tdt, qrr: g.qrr, ta: p.ta, rth: 0,
    });
    const soft = e.zvs;
    return e.eOn + e.eOff + (soft ? 0 : g.coss * p.vs * p.vs + g.qrr * p.vs);
  }
  return 0.5 * p.vs * (Math.max(iV, 0) * p.tr + iPk * p.tf);
}

/** Gate drive can still enhance the FET at the peak current (plateau below V_drv). */
export function gateOk(p: BridgeIn): boolean {
  if (p.swModel !== 'charge' || !p.gate) return true;
  return p.gate.vth + (p.i + p.dI / 2) / p.gate.gfs < p.gate.vdrv;
}

const tjOf = (ta: number, th: number, fixed: number, c25: number, alpha: number) => {
  const den = 1 - th * c25 * alpha;
  if (!(den > 1e-9)) return Infinity;
  return (ta + th * (fixed + c25 * (1 - 25 * alpha))) / den;
};

export function bridge(p: BridgeIn): BridgeOut {
  const iPk = p.i + p.dI / 2;
  const iV = p.i - p.dI / 2;
  const ms = p.i * p.i + (p.acSq ?? (p.dI * p.dI) / 12);
  const irms = Math.sqrt(ms);
  const sh = shares(p.d, p.decay);
  const eSw = swEnergy(p, iV, iPk);
  const per = SWITCHES.map((name) => {
    const s = sh[name];
    // conduction at 25 °C (the part that scales with temperature) and the fixed bipolar part
    const c25 = s * ms * (name.startsWith('HS') ? p.rHs : p.rLs);
    const cFix = p.kind === 'bjt' ? s * p.v0Sw * p.i : 0;
    const sw = HARD[p.decay].includes(name) ? eSw * p.f : 0;
    const dt = DIODE[p.decay].includes(name) ? p.vf * p.tdt * p.f * (iPk + Math.max(iV, 0)) : 0;
    return { name, share: s, c25, cFix, sw, dt };
  });
  const q = p.vs * p.iq;
  const nHard = HARD[p.decay].length;
  const gate = p.swModel === 'charge' && p.gate ? nHard * 2 * p.gate.qg * p.gate.vdrv * p.f : 0;
  let tj: number;
  let hottest: SwName = 'HS-A';
  const sw: SwLoss[] = [];
  if (p.build === 'ic') {
    const fixed = per.reduce((a, x) => a + x.cFix + x.sw + x.dt, 0) + q;
    const c25 = per.reduce((a, x) => a + x.c25, 0);
    tj = tjOf(p.ta, p.thJA, fixed, c25, p.alpha);
    const k = 1 + p.alpha * (tj - 25);
    for (const x of per) sw.push({ name: x.name, share: x.share, cond: x.c25 * k + x.cFix, sw: x.sw, dt: x.dt, total: x.c25 * k + x.cFix + x.sw + x.dt, tj });
    hottest = sw.reduce((a, b) => (b.total > a.total ? b : a)).name;
  } else {
    tj = -Infinity;
    for (const x of per) {
      const t = tjOf(p.ta, p.thJA, x.cFix + x.sw + x.dt, x.c25, p.alpha);
      const k = 1 + p.alpha * (t - 25);
      const cond = x.c25 * k + x.cFix;
      sw.push({ name: x.name, share: x.share, cond, sw: x.sw, dt: x.dt, total: cond + x.sw + x.dt, tj: t });
      if (t > tj) {
        tj = t;
        hottest = x.name;
      }
    }
  }
  const runaway = !Number.isFinite(tj);
  const cond = sw.reduce((a, x) => a + x.cond, 0);
  const swLoss = sw.reduce((a, x) => a + x.sw, 0);
  const dt = sw.reduce((a, x) => a + x.dt, 0);
  return { irms, iPk, iV, sw, cond, swLoss, dt, q, gate, total: cond + swLoss + dt + q + gate, tj, hottest, runaway };
}

/** Stall (and start-up) current: the full bus across the motor resistance and the two conducting switches. */
export function stallCurrent(v: number, rM: number, kind: 'mos' | 'bjt', rPath: number, v0Path: number): number {
  return kind === 'bjt' ? Math.max(v - v0Path, 0) / (rM + rPath) : v / (rM + rPath);
}

/** Dead-time voltage loss: each switching leg loses about V·t_dt·f of its mean output (Mohan §8-6, blanking time). */
export function deadTimeVolts(vs: number, tdt: number, f: number, decay: Decay): number {
  return HARD[decay].length * vs * tdt * f;
}
