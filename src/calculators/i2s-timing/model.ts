/**
 * I²S timing — clock and margin equations (pure, SI).
 *
 * Sources:
 * - NXP UM11732 "I2S bus specification", Rev. 3.0, 17 Feb 2022 (reconstructed from the Philips 1986/1996 spec):
 *   §3.1 MSB first, the MSB one clock period after WS changes; §3.2 WS = 0 left, latched on the leading (rising)
 *   edge; §4 Figures 2–3 and Table 3: clock HIGH/LOW ≥ 0.35T, transmitter delay t_dtr ≤ 0.8T and hold t_htr ≥ 0 from
 *   the rising edge, receiver set-up t_sr ≤ 0.2T and hold t_hr ≤ 0 (a compliant receiver needs no more), clock rise
 *   time ≤ 0.15T_tr for target transmitters; Tables 1–2: 2.5 MHz controller-transmitter / target-receiver example.
 * - TI PCM1808 data sheet (SLES177B) audio interface timing: BCK = 64 fs, BCK high/low ≥ 1.5·t(SCKI) in slave mode,
 *   DOUT delay from BCK falling −10…40 ns (slave), −10…20 ns (master); SCKI 256/384/512 fs.
 * - TI PCM5242 data sheet (SLASE12A) §7.8: t_DS = t_DH = 8 ns, BCK high/low ≥ 16 ns, BCK ≤ 24.576 MHz at 3.3 V.
 * - TI PCM5102A data sheet (SLAS859C) Figures 13–14: I²S (MSB one BCK after LRCK) and left-justified formats.
 */

export type Format = 'i2s' | 'lj' | 'rj' | 'tdm';
export type Edge = 'fall' | 'rise';

/** Bit clock: SCK = fs × bits per slot × slots per frame. */
export const sckOf = (fs: number, slot: number, ch: number) => fs * slot * ch;

/** Integer divider from MCLK to SCK, the SCK and fs it gives, and the relative fs error. */
export function divider(mclk: number, sck: number, slot: number, ch: number): { n: number; sck: number; fs: number; err: number } {
  const n = Math.max(1, Math.round(mclk / sck));
  const sckA = mclk / n;
  const fsA = sckA / (slot * ch);
  return { n, sck: sckA, fs: fsA, err: sckA / sck - 1 };
}

/** SCK bit position of the data MSB within its slot, counted from the WS edge. */
export function msbOffset(fmt: Format, slot: number, word: number): number {
  return fmt === 'i2s' || fmt === 'tdm' ? 1 : fmt === 'lj' ? 0 : slot - word;
}

export interface TimingIn {
  T: number;
  /** SCK high fraction */
  d: number;
  /** SCK arrival at the transmitter and at the receiver (trace from the controller) */
  cTx: number;
  cRx: number;
  /** SD trace delay transmitter → receiver */
  sd: number;
  tdMax: number;
  tdMin: number;
  ref: Edge;
  tSu: number;
  tH: number;
}

/** Transmitter delay and hold referred to the SCK rising edge, as UM11732 Figure 2 defines them. */
export const tdtr = (p: TimingIn) => (p.ref === 'fall' ? p.d * p.T : 0) + p.tdMax;
export const thtr = (p: TimingIn) => (p.ref === 'fall' ? p.d * p.T : 0) + p.tdMin;

/** Set-up and hold margins at the receiver, which latches SD on the rising edge. */
export function margins(p: TimingIn): { setup: number; hold: number; arrive: number } {
  const arrive = p.cTx + tdtr(p) + p.sd - p.cRx; // new bit valid, after the receiver's rising edge k
  return { arrive, setup: p.T - arrive - p.tSu, hold: p.cTx + thtr(p) + p.sd - p.cRx - p.tH };
}

/** UM11732 Table 3 limits relative to the clock period. */
export const SPEC = { pulse: 0.35, tdtr: 0.8, tsr: 0.2 } as const;

/**
 * Name of the bit the receiver latches on rising edge R_j, where WS changes in the SCK cycle before R0: its position
 * in the slot (I²S and TDM start the slot one SCK after the WS edge), then the data bit ('0' for padding).
 */
export function slotBitLabel(fmt: Format, slot: number, word: number, j: number): string {
  const idx = j - (fmt === 'i2s' || fmt === 'tdm' ? 1 : 0);
  const pos = idx < 0 ? slot + idx : idx;
  const b = pos - (fmt === 'rj' ? slot - word : 0);
  if (b < 0 || b >= word) return '0';
  return b === word - 1 ? 'LSB' : b === 0 ? 'MSB' : `MSB−${b}`;
}
