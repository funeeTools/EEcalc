/**
 * CAN / CAN FD bit timing — equations only (pure, SI in/out, segment lengths in time quanta).
 *
 * Sources:
 * - F. Hartwich, A. Bassemir, "The Configuration of the CAN Bit Timing", 6th iCC, Turin 1999 (Robert Bosch GmbH):
 *   tq = BRP/f_sys; bit = Sync_Seg (1 tq) + Prop_Seg + Phase_Seg1 + Phase_Seg2; Prop_Seg ≥ 2·(node output delay + bus
 *   line delay + node input delay); oscillator tolerance conditions I and II; IPT ≤ 2 tq as the floor for Phase_Seg2;
 *   Table 1 minimum programmable ranges; registers hold value − 1; 8…25 tq per bit; bit rates up to 1000 kbit/s.
 * - F. Hartwich, "Bit Time Requirements for CAN FD", 14th iCC, Paris 2013: nominal tq no longer than the data tq,
 *   Prop_Seg may be 0 in the data phase, transmitter delay compensation (secondary sample point = measured loop
 *   delay + offset), no TDC needed while the loop delay ends before the data sample point.
 * - Microchip dsPIC33AK256MPS306 data sheet DS70005629C §14.6.3 (CAN FD module, quoting ISO 11898-1:2015):
 *   sample point (1 + TSEG1)/(bit tq) (eq. 14-7/14-8); T_PROP = 2·(t_TXD–RXD + T_BUS), 255 ns transceiver loop delay,
 *   about 5 ns/m cable (eq. 14-9); TDC needed when the loop delay exceeds 1 + DTSEG1 (eq. 14-10); oscillator tolerance
 *   conditions 1–5 (eq. 14-12 … 14-16); register ranges; worked example 500 kbit/s / 2 Mbit/s at 80 MHz → 0.78 %.
 */

export type Proto = 'classic' | 'fd';
export type CtlKey = 'iso' | 'fd';

export interface Range {
  brp: [number, number];
  tseg1: [number, number];
  tseg2: [number, number];
  sjw: number;
  /** Bit length in tq */
  nbt: [number, number];
  /** Largest separately programmable Prop_Seg / Phase_Seg1 (Bosch registers), Infinity for TSEG1-only controllers */
  propMax: number;
  ps1Max: number;
}

export interface Ctl {
  label: string;
  nom: Range;
  data: Range;
}

/** Controller register ranges. 'iso': the minimum ranges of Bosch 1999 Table 1. 'fd': Microchip DS70005629C Tables 14-5/14-6. */
export const CTL: Record<CtlKey, Ctl> = {
  iso: {
    label: 'CAN 2.0 minimum ranges (Bosch)',
    nom: { brp: [1, 32], tseg1: [2, 16], tseg2: [2, 8], sjw: 4, nbt: [8, 25], propMax: 8, ps1Max: 8 },
    data: { brp: [1, 32], tseg1: [1, 16], tseg2: [1, 8], sjw: 4, nbt: [8, 25], propMax: 8, ps1Max: 8 },
  },
  fd: {
    label: 'CAN FD controller (Microchip ranges)',
    nom: { brp: [1, 256], tseg1: [2, 256], tseg2: [1, 128], sjw: 128, nbt: [4, 385], propMax: Infinity, ps1Max: Infinity },
    data: { brp: [1, 256], tseg1: [1, 32], tseg2: [1, 16], sjw: 16, nbt: [3, 49], propMax: Infinity, ps1Max: Infinity },
  },
};

/** Information processing time: Phase_Seg2 may not be shorter than it (at most 2 tq, Bosch 1999 §5). */
export const IPT = 2;

/** Bit time segments in tq. tseg1 = Prop_Seg + Phase_Seg1 as most controllers store it; tseg2 = Phase_Seg2. */
export interface Seg {
  brp: number;
  tseg1: number;
  tseg2: number;
  sjw: number;
}

export const nbtOf = (s: Seg) => 1 + s.tseg1 + s.tseg2;
export const tqOf = (fclk: number, brp: number) => brp / fclk;
export const rateOf = (fclk: number, s: Seg) => fclk / (s.brp * nbtOf(s));
/** Sample point as a fraction of the bit: (Sync + TSEG1)/bit. */
export const spOf = (s: Seg) => (1 + s.tseg1) / nbtOf(s);

/** Round-trip propagation delay between the two most distant nodes: 2·(loop delay + extra node delay + L·t_cable). */
export const tProp = (len: number, tCable: number, tLoop: number, tExtra: number) => 2 * (tLoop + tExtra + len * tCable);

/** Prop_Seg needed to cover the round trip, in whole tq (at least 1, Bosch Table 1). */
export const propNeeded = (tp: number, tq: number) => Math.max(1, Math.ceil(tp / tq - 1e-9));

/** Split TSEG1 into Prop_Seg (what the bus needs) and Phase_Seg1 (the rest), within the register ranges. */
export function split(tseg1: number, propN: number, r: Range): { prop: number; ps1: number } {
  let prop = Math.min(propN, tseg1);
  let ps1 = tseg1 - prop;
  if (ps1 > r.ps1Max) {
    ps1 = r.ps1Max;
    prop = tseg1 - ps1;
  }
  return { prop, ps1 };
}

/** Classical CAN oscillator tolerance, Bosch 1999 §4: I = min(PS1, PS2)/(2·(13·bit − PS2)), II = SJW/(20·bit). */
export function dfClassic(ps1: number, ps2: number, sjw: number, nbt: number): { c1: number; c2: number } {
  return { c1: sjw / (20 * nbt), c2: Math.max(0, Math.min(ps1, ps2)) / (2 * (13 * nbt - ps2)) };
}

export interface PhaseSeg {
  brp: number;
  nbt: number;
  ps1: number;
  ps2: number;
  sjw: number;
}

/**
 * CAN FD oscillator tolerance, ISO 11898-1:2015 conditions 1–5 as given in Microchip DS70005629C eq. 14-12…14-16
 * (n: arbitration phase, d: data phase; segments in their own tq; tq_d/tq_n = BRP_d/BRP_n).
 */
export function dfFd(n: PhaseSeg, d: PhaseSeg): [number, number, number, number, number] {
  const c1 = n.sjw / (20 * n.nbt);
  const c2 = Math.max(0, Math.min(n.ps1, n.ps2)) / (2 * (13 * n.nbt - n.ps2));
  const c3 = d.sjw / (20 * d.nbt);
  const c4 = Math.max(0, Math.min(n.ps1, n.ps2)) / (2 * ((6 * d.nbt - d.ps2) * (d.brp / n.brp) + 7 * n.nbt));
  const c5 = Math.max(0, d.sjw - Math.max(0, n.brp / d.brp - 1)) / (2 * ((2 * n.nbt - n.ps2) * (n.brp / d.brp) + d.ps2 + 4 * d.nbt));
  return [c1, c2, c3, c4, c5];
}

/** Longest bus for these settings: Prop_Seg may take TSEG1 except Phase_Seg1 ≥ SJW (Microchip: SJW ≤ min(PS1, PS2)). */
export function maxLength(tseg1: number, sjw: number, tq: number, r: Range, tCable: number, tLoop: number, tExtra: number): number {
  const propAvail = Math.min(tseg1 - Math.max(1, sjw), r.propMax);
  return (propAvail * tq) / 2 / tCable - (tLoop + tExtra) / tCable;
}

export interface Target {
  fclk: number;
  rate: number;
  sp: number;
}

export interface Cand {
  n: Seg;
  d?: Seg;
  prop: number;
  ps1: number;
  /** Relative bit-rate error (actual/target − 1), nominal and data */
  err: number;
  derr: number;
  sp: number;
  dsp: number;
  df: number;
  dfs: number[];
  /** Propagation fits and the segments are inside the controller ranges */
  ok: boolean;
  why: string;
}

/** Segments for N tq at a target sample point inside a register range (nominal: PS2 ≥ IPT). */
function segsFor(nbt: number, sp: number, r: Range, ps2Min: number): { tseg1: number; tseg2: number } | null {
  let tseg2 = Math.min(Math.max(Math.round(nbt * (1 - sp)), ps2Min, r.tseg2[0]), r.tseg2[1]);
  let tseg1 = nbt - 1 - tseg2;
  if (tseg1 > r.tseg1[1]) {
    tseg1 = r.tseg1[1];
    tseg2 = nbt - 1 - tseg1;
  }
  if (tseg1 < r.tseg1[0] || tseg2 < Math.max(ps2Min, r.tseg2[0]) || tseg2 > r.tseg2[1]) return null;
  return { tseg1, tseg2 };
}

/** Prescalers with a whole number of tq per bit inside the range; inexact ones only when no exact one exists. */
function prescalers(fclk: number, rate: number, r: Range): { brp: number; nbt: number; err: number }[] {
  const out: { brp: number; nbt: number; err: number }[] = [];
  for (let brp = r.brp[0]; brp <= r.brp[1]; brp++) {
    const x = fclk / (brp * rate);
    if (x < r.nbt[0] - 0.5) break;
    const nbt = Math.round(x);
    if (nbt < r.nbt[0] || nbt > r.nbt[1]) continue;
    out.push({ brp, nbt, err: x / nbt - 1 });
  }
  const exact = out.filter((c) => Math.abs(c.err) < 1e-9);
  if (exact.length) return exact.map((c) => ({ ...c, err: 0 }));
  return out.filter((c) => Math.abs(c.err) < 0.01).sort((a, b) => Math.abs(a.err) - Math.abs(b.err)).slice(0, 12);
}

export interface DesignIn {
  proto: Proto;
  ctl: CtlKey;
  nom: Target;
  data?: Target;
  tp: number;
  tLoopTotal: number;
}

/** Every register setting that meets the targets, best first (Bosch 1999 §7: highest tolerance; Microchip: smallest BRP, equal BRPs). */
export function design(p: DesignIn): Cand[] {
  const c = CTL[p.ctl];
  const out: Cand[] = [];
  for (const pn of prescalers(p.nom.fclk, p.nom.rate, c.nom)) {
    const sn = segsFor(pn.nbt, p.nom.sp, c.nom, IPT);
    if (!sn) continue;
    const tq = tqOf(p.nom.fclk, pn.brp);
    const pNeed = propNeeded(p.tp, tq);
    const { prop, ps1 } = split(sn.tseg1, pNeed, c.nom);
    const sjw = Math.max(1, Math.min(c.nom.sjw, Math.max(ps1, 1), sn.tseg2));
    const n: Seg = { brp: pn.brp, tseg1: sn.tseg1, tseg2: sn.tseg2, sjw };
    const propOk = prop >= pNeed && prop <= c.nom.propMax && ps1 >= sjw;
    const base = { n, prop, ps1, err: pn.err, sp: spOf(n) };
    if (p.proto === 'classic') {
      const { c1, c2 } = dfClassic(ps1, sn.tseg2, sjw, pn.nbt);
      out.push({ ...base, derr: 0, dsp: 0, df: Math.min(c1, c2), dfs: [c1, c2], ok: propOk, why: propOk ? '' : 'bus too long' });
      continue;
    }
    const dt = p.data!;
    let best: Cand | null = null;
    for (const pd of prescalers(dt.fclk, dt.rate, c.data)) {
      const sd = segsFor(pd.nbt, dt.sp, c.data, 1);
      if (!sd) continue;
      const dsjw = Math.max(1, Math.min(c.data.sjw, sd.tseg1, sd.tseg2));
      const d: Seg = { brp: pd.brp, tseg1: sd.tseg1, tseg2: sd.tseg2, sjw: dsjw };
      const dfs = dfFd({ brp: pn.brp, nbt: pn.nbt, ps1, ps2: sn.tseg2, sjw }, { brp: pd.brp, nbt: pd.nbt, ps1: sd.tseg1, ps2: sd.tseg2, sjw: dsjw });
      const cand: Cand = { ...base, d, derr: pd.err, dsp: spOf(d), df: Math.min(...dfs), dfs, ok: propOk, why: propOk ? '' : 'bus too long' };
      if (!best || rank(cand, best, p) < 0) best = cand;
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => rank(a, b, p));
}

/** Sort order: usable first, exact bit rates, closest sample points, highest tolerance, equal prescalers, smallest prescaler. */
function rank(a: Cand, b: Cand, p: DesignIn): number {
  const key = (x: Cand) => [
    x.ok ? 0 : 1,
    Math.abs(x.err) + Math.abs(x.derr) < 1e-9 ? 0 : 1,
    +(Math.abs(x.err) + Math.abs(x.derr)).toPrecision(6),
    +(Math.abs(x.sp - p.nom.sp) + (p.data ? Math.abs(x.dsp - p.data.sp) : 0)).toFixed(6),
    -+x.df.toPrecision(6),
    x.d && x.d.brp === x.n.brp ? 0 : 1,
    x.n.brp,
  ];
  const ka = key(a);
  const kb = key(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
  return 0;
}

/**
 * Longest bus for these registers: Prop_Seg may grow while Phase_Seg1 stays ≥ SJW (SJW ≤ min(PS1, PS2)), within the
 * Prop_Seg range, and while the tolerance conditions (re-evaluated with the shorter Phase_Seg1) still cover `need`.
 */
export function maxLengthTol(tseg1: number, sjw: number, tq: number, r: Range, tCable: number, tNode: number, need: number, dfAt: (ps1: number) => number): { len: number; by: string } {
  let p = tseg1 - Math.max(1, sjw);
  let by = sjw > 1 ? 'phase seg 1 ≥ SJW' : 'phase seg 1 ≥ 1 tq';
  if (r.propMax < p) {
    p = r.propMax;
    by = `Prop_Seg ≤ ${r.propMax} tq`;
  }
  while (p >= 1 && dfAt(tseg1 - p) < need * (1 - 1e-12)) {
    p--;
    by = 'clock tolerance';
  }
  return { len: ((p * tq) / 2 - tNode) / tCable, by };
}
