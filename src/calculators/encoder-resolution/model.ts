/**
 * Encoder resolution — equations (pure, SI in/out).
 *
 * Incremental (quadrature) encoder with N lines (pulses, or "cycles" in Broadcom data sheets) per revolution:
 * channels A and B are square waves 90° (electrical) apart. A decoder that counts rising edges of A gives N
 * counts/rev (×1), both edges of A 2N (×2), and every edge of A and B 4N (×4).
 *     f_A = N·n/60,   count rate f_c = k·N·n/60   (Broadcom HEDS-55xx data sheet: f = rpm·N/60, 100 kHz max)
 * Absolute encoder with b bits: 2^b positions per revolution.
 *
 * Speed measurement (Ohmae et al., IEEE Trans. IE-29, 1982; Briz et al., IECON 1994):
 *  - M method: count the edges in a fixed sample period T_s; one count is the resolution:
 *        n = 60·m/(C·T_s),  Δn_M = 60/(C·T_s)
 *  - T method: time one encoder period (rising A edge to rising A edge, 1/f_A) with a clock f_clk; one clock
 *    tick is the resolution:  n = 60·f_clk/(N·m_clk),  Δn_T ≈ n²·N/(60·f_clk)  (for m_clk ≫ 1)
 *  The two are equal at ω_x = 2π·√(f_clk/(C·N·T_s)) (C = counts/rev used by the M method).
 */

export const RPM = (2 * Math.PI) / 60;

/** Counts per revolution: lines × decoding factor (incremental) or 2^bits (absolute). */
export const countsPerRev = (incremental: boolean, ppr: number, k: number, bits: number) => (incremental ? ppr * k : 2 ** bits);

/** M method resolution (rad/s): one count in one sample period. */
export const mResolution = (cpr: number, ts: number) => (2 * Math.PI) / (cpr * ts);

/** T method resolution (rad/s) at speed ω: one clock tick on a period of one A cycle (2π/N rad). */
export function tResolution(ppr: number, fclk: number, w: number): number {
  const m = (fclk * 2 * Math.PI) / (ppr * w); // clock ticks per A period
  return w / m; // first-order: ω·(1/m); exact step is ω/(m − 1) − ω ≈ ω/m
}

/** Speed (rad/s) at which the M and T resolutions are equal. */
export const crossover = (cpr: number, ppr: number, ts: number, fclk: number) => Math.sqrt((2 * Math.PI * fclk * 2 * Math.PI) / (cpr * ts * ppr));

/**
 * Reflected-binary Gray-code track j of an absolute disc (j = 0 is the MSB, outermost): the track is split into
 * `sectors` equal parts starting at `offset` (fraction of a turn), and the even parts are set. The MSB is one half
 * turn; track j ≥ 1 has 2^(j−1) set arcs of 1/2^j turn, shifted by half an arc.
 */
export const grayTrack = (j: number) => {
  const sectors = j === 0 ? 2 : 2 ** j;
  return { sectors, offset: j === 0 ? 0 : 1 / (2 * sectors) };
};

/** Bit j of the disc code at a position given as a fraction of a turn. */
export function grayBit(j: number, frac: number): number {
  const { sectors, offset } = grayTrack(j);
  const u = ((((frac - offset) % 1) + 1) % 1) * sectors;
  return Math.floor(u + 1e-12) % 2 === 0 ? 1 : 0;
}
