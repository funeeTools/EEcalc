/**
 * SPI timing — loop and frame equations (pure, SI).
 *
 * Sources:
 * - Microchip ATmega8A data sheet, §23.4 Table 23-2 (CPOL/CPHA functionality): mode 0 samples on the rising leading
 *   edge and sets up on the falling trailing edge, mode 1 sets up on rising and samples on falling, mode 2 samples on
 *   falling and sets up on rising, mode 3 sets up on falling and samples on rising.
 * - Texas Instruments ADS8910B/12B/14B data sheet SBAS707B, "Timing Considerations": the read path is the SCLK trace
 *   delay, the isolator delay, the device clock-to-data delay, the SDO trace delay and the host setup time; in standard
 *   SPI it must fit in half an SCLK period because host and device launch and capture on alternate edges; a delayed
 *   capture in the host relaxes it.
 * - Freescale/NXP AN4375 Rev. 1 (QorIQ eSPI), §2 eq. 1–6: T_out = master output delay + board skew + device input
 *   setup; T_in = master input setup + board skew + device output delay; f_max = 1/max(T_in, T_out) for a full-cycle
 *   path; worked example P1022 + AT25DF641 → 100 MHz.
 * The hold checks and the frame time are derived here from the same edge relations (see theory).
 */

export type Mode = 0 | 1 | 2 | 3;
export type Sampling = 'half' | 'full';

/** Fraction of the period from a launch edge to the opposite (sampling) edge; d = SCLK high fraction. */
export function launchToSample(mode: Mode, d: number): number {
  // modes 0 and 3 launch on the falling edge and sample on the rising one: the low phase; modes 1 and 2 the high phase
  return mode === 0 || mode === 3 ? 1 - d : d;
}

/** Fraction of the period from the first (leading) SCLK edge to the second (trailing) one. */
export const leadingPhase = (mode: Mode, d: number) => (mode < 2 ? d : 1 - d);

export interface SpiIn {
  mode: Mode;
  sampling: Sampling;
  T: number;
  d: number;
  /** Master SCLK output delay (internal clock → SCLK pin) */
  tCk: number;
  tSuM: number;
  tHM: number;
  tMoV: number;
  tMoH: number;
  tV: number;
  tOH: number;
  tSuS: number;
  tHS: number;
  /** One-way trace delay master ↔ slave */
  tLine: number;
  /** Isolator delay per channel */
  tIso: number;
  /** RC 50 % delay of a driven line */
  tRc: number;
  /** Trace delay of one hop in a daisy chain */
  tHop: number;
}

export interface Margins {
  ks: number;
  ts: number;
  loopMax: number;
  loopMin: number;
  misoSetup: number;
  misoHold: number;
  mosiSetup: number;
  mosiHold: number;
  chainSetup: number;
  chainHold: number;
}

/** Fixed part of the read loop (everything but the slave output delay): SCLK out to the slave and MISO back. */
export const loopFixed = (p: SpiIn) => p.tCk + 2 * (p.tLine + p.tIso + p.tRc);

export function margins(p: SpiIn): Margins {
  const k = launchToSample(p.mode, p.d);
  const ts = p.sampling === 'half' ? k * p.T : p.T;
  const loopMax = loopFixed(p) + p.tV;
  const loopMin = loopFixed(p) + p.tOH;
  return {
    ks: k,
    ts,
    loopMax,
    loopMin,
    misoSetup: ts - loopMax - p.tSuM,
    // the next bit is launched one period after this one and arrives at the master loopMin later
    misoHold: p.T - ts + loopMin - p.tHM,
    // MOSI travels beside SCLK, so trace, isolator and RC delays cancel
    mosiSetup: k * p.T - p.tMoV - p.tSuS,
    mosiHold: (1 - k) * p.T + p.tMoH - p.tHS,
    chainSetup: k * p.T - (p.tV + p.tHop + p.tRc) - p.tSuS,
    chainHold: (1 - k) * p.T + p.tOH + p.tHop + p.tRc - p.tHS,
  };
}

export interface Limit {
  key: string;
  label: string;
  /** Shortest SCLK period this check allows (−∞ when it puts no lower bound on the period) */
  tMin: number;
}

/** Each check written as T ≥ tMin (all margins are linear in T). */
export function periodLimits(p: SpiIn, chain: boolean, fSlave: number | null): Limit[] {
  const k = launchToSample(p.mode, p.d);
  const kM = p.sampling === 'half' ? k : 1;
  const m0 = margins({ ...p, T: 0 });
  const lin = (c0: number, slope: number) => (slope > 0 ? -c0 / slope : c0 >= 0 ? -Infinity : Infinity);
  const out: Limit[] = [
    { key: 'misoSetup', label: 'MISO setup at the master', tMin: lin(m0.misoSetup, kM) },
    { key: 'misoHold', label: 'MISO hold at the master', tMin: lin(m0.misoHold, 1 - kM) },
    { key: 'mosiSetup', label: 'MOSI setup at the slave', tMin: lin(m0.mosiSetup, k) },
    { key: 'mosiHold', label: 'MOSI hold at the slave', tMin: lin(m0.mosiHold, 1 - k) },
  ];
  if (chain) out.push({ key: 'chainSetup', label: 'Chain hop setup', tMin: lin(m0.chainSetup, k) }, { key: 'chainHold', label: 'Chain hop hold', tMin: lin(m0.chainHold, 1 - k) });
  if (fSlave && fSlave > 0) out.push({ key: 'fSlave', label: 'Slave maximum SCLK', tMin: 1 / fSlave });
  return out;
}

/** Longest trace (one way) that keeps MISO setup ≥ 0 at period T. */
export function maxLine(p: SpiIn, tpd: number): number {
  const m = margins({ ...p, tLine: 0 });
  return m.misoSetup / (2 * tpd);
}

/** Time CS is active for B bits: lead + (B − 1) periods + the leading phase + lag. */
export function csActive(mode: Mode, d: number, T: number, bits: number, tLead: number, tLag: number): number {
  return tLead + (bits - 1) * T + leadingPhase(mode, d) * T + tLag;
}
