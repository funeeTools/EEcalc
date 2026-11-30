/** Ethernet cable — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { type ErrorDetailItem, InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import {
  APPS, C0, CAT_FMAX, CAT_LABEL, DELAY_MAX, PD_SLACK, POE, SKEW_MAX, awgOhmPerM, ilLimit, insertionLoss, lenForIl, lenForPower, poe, rLoop,
  type App, type Cat, type PoeType,
} from './model';

export const ID = 'protocol/ethernet-cable';

export interface EthState {
  solveFor: 'ppd' | 'len';
  app: App;
  cat: Cat;
  len: number;
  lenUnit: string;
  nconn: number;
  nvp: number;
  skew: number;
  skewUnit: string;
  f: number;
  fUnit: string;
  ilb: number;
  ptype: PoeType;
  pairs: 2 | 4;
  wire: string;
  rpm: number;
  rpmUnit: string;
  vpse: number;
  ppse: number;
  ppd: number;
}

/** Conductor resistance presets (Ω per metre of one conductor). */
export const WIRES: Record<string, number | null> = {
  Custom: null,
  '802.3 channel, 12.5 Ω loop per 100 m': 0.125,
  '802.3 Type 1 channel (Cat 3), 20 Ω': 0.2,
  '24 AWG solid copper, 20 °C': awgOhmPerM(24),
  '23 AWG solid copper, 20 °C': awgOhmPerM(23),
  '26 AWG patch cord, 20 °C': awgOhmPerM(26),
};

/** Cable lengths and PHY frequencies: only units that read sensibly for 1 m … 10 km and 1 MHz … 1 GHz. */
const U_LEN_CBL: Record<string, number> = { m: 1, ft: 0.3048, km: 1e3 };
const U_F: Record<string, number> = { MHz: 1e6, GHz: 1e9 };
const U_RPM: Record<string, number> = { 'Ω/100 m': 0.01, 'Ω/m': 1, 'Ω/km': 1e-3 };
const U_SKEW: Record<string, number> = { 'ns/100 m': 1e-9 };

export const defaults = (): EthState => ({
  solveFor: 'ppd',
  app: '1000base-t',
  cat: 'cat6u',
  len: 90,
  lenUnit: 'm',
  nconn: 4,
  nvp: 0.68,
  skew: 25e-9,
  skewUnit: 'ns/100 m',
  f: 100e6,
  fUnit: 'MHz',
  ilb: ilLimit('1000base-t', 100e6),
  ptype: 't4',
  pairs: 4,
  wire: '802.3 channel, 12.5 Ω loop per 100 m',
  rpm: 0.125,
  rpmUnit: 'Ω/100 m',
  vpse: 52,
  ppse: 90,
  ppd: 71.3,
});

/*
 * Mode-switch harness (2026-11-30, 1873 actions), flags reviewed:
 *  - "roundtrip" (medium): the length solve returns the shorter of the PoE length and the insertion-loss length, so
 *    from an analysis state it returns the binding limit, not the length already entered, and in the length solve the
 *    PD power is above its target when the loss limit binds (bt-max-len example). Intended.
 *  - one "error-after-switch" (high) is a ◎ click on Cable length after typing a 0.28 dB loss budget, which the
 *    connectors alone exceed: the user asked for that solve, so the error stands (style guide §5a).
 *  - "error-after-edit": typed extremes (×10 length, PSE power ÷10, budget at its minimum) that are real errors.
 *  - "unreadable": fixed by dropping mm/cm/mil and kHz/Hz from the length and frequency units.
 */

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Link',
    fields: [
      {
        kind: 'select',
        key: 'app',
        label: 'Ethernet PHY',
        options: Object.entries(APPS).map(([value, a]) => ({ value, label: a.label })),
        apply: (v: App, s) => {
          s.f = APPS[v].fmax;
          s.ilb = ilLimit(v, APPS[v].fmax);
        },
        help: 'Sets the frequency and the insertion-loss budget to the top of that PHY’s link-segment specification.',
      },
      {
        kind: 'select',
        key: 'cat',
        label: 'Cable category',
        options: Object.entries(CAT_LABEL).map(([value, label]) => ({ value, label })),
        help: 'Cat 5e: TIA-568-C.2 attenuation. Cat 6 / 6A: the 802.3 clause 55 link-segment loss (Class E extended to 500 MHz); unscreened Cat 6 carries 10GBASE-T only 55 m because of alien crosstalk.',
      },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Cable length', units: U_LEN_CBL, unitKey: 'lenUnit', unitFamily: 'none', solvable: true, min: 0, max: 1e4, help: 'Total channel length including patch cords. Solved: the longest cable that meets both the PD power and the insertion-loss budget.' },
      { kind: 'number', key: 'nconn', symbol: 'n', label: 'Connections', integer: true, min: 0, max: 10, help: 'Mated connector pairs in the channel: 2 for a direct cable, 4 for patch panel + wall outlet (the standard channel).' },
      { kind: 'number', key: 'nvp', symbol: 'NVP', label: 'Velocity factor', min: 0.4, max: 1, help: 'Nominal velocity of propagation from the cable data sheet: 0.64–0.72 for twisted pair.' },
      { kind: 'number', key: 'skew', symbol: 'Δt', label: 'Skew per 100 m', units: U_SKEW, unitKey: 'skewUnit', min: 0, max: 200e-9, help: 'Delay difference between the fastest and slowest pair (cable data sheet; TIA allows 45 ns per 100 m of cable).' },
    ],
  },
  {
    kind: 'section',
    title: 'Insertion loss',
    fields: [
      { kind: 'number', key: 'f', symbol: 'f', label: 'Frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', min: 1e6, max: 1e9, help: 'Where the loss is checked; the PHY select puts it at the top of the specified band.' },
      { kind: 'number', key: 'ilb', symbol: 'IL_max', label: 'Loss budget', suffix: 'dB', min: 0.1, max: 200, help: 'Highest insertion loss allowed at f: the PHY’s channel limit (filled by the PHY select) or your own budget.' },
    ],
  },
  {
    kind: 'section',
    title: 'Power over Ethernet',
    fields: [
      {
        kind: 'select',
        key: 'ptype',
        label: 'PSE type',
        options: Object.entries(POE).map(([value, p]) => ({ value, label: `${p.label} · ${p.ppse} W` })),
        apply: (v: PoeType, s) => {
          const p = POE[v];
          s.vpse = p.vpse;
          s.ppse = p.ppse;
          s.pairs = p.pairs;
          if (s.solveFor === 'len') s.ppd = p.ppd;
        },
        help: 'Fills the PSE’s minimum port voltage and output power and the pairs it powers. Types 3 and 4 above 30 W use all four pairs.',
      },
      {
        kind: 'select',
        key: 'pairs',
        label: 'Pairs powered',
        options: [
          { value: 2, label: '2 pairs (one pairset)' },
          { value: 4, label: '4 pairs (two pairsets)' },
        ],
        help: 'Two pairs: current out on one pair and back on another. Four pairs: two such loops share the current, which halves the resistance.',
      },
      {
        kind: 'select',
        key: 'wire',
        label: 'Conductor',
        options: Object.keys(WIRES),
        apply: (v, s) => {
          const r = WIRES[v];
          if (r != null) s.rpm = r;
        },
        help: '802.3 sizes PoE on a worst-case channel: 12.5 Ω per pairset loop over 100 m (20 Ω on Cat 3 for Type 1). Real cable at 20 °C is lower; hot bundles are higher (+0.4 %/°C).',
      },
      { kind: 'number', key: 'rpm', symbol: 'r', label: 'Conductor resistance', units: U_RPM, unitKey: 'rpmUnit', min: 1e-4, max: 1, help: 'Resistance of one wire per length. A pairset loop is r·L (two wires in parallel each way).' },
      { kind: 'number', key: 'vpse', symbol: 'V_PSE', label: 'PSE voltage (min)', unit: 'V', min: 1, max: 60, help: 'Lowest port voltage of the PSE: 44 V (Type 1), 50 V (Types 2–3), 52 V (Type 4).' },
      { kind: 'number', key: 'ppse', symbol: 'P_PSE', label: 'PSE output power', unit: 'W', min: 0.1, max: 200, help: 'Power the PSE delivers into the cable: 15.4, 30, 60 or 90 W.' },
      { kind: 'number', key: 'ppd', symbol: 'P_PD', label: 'Power at the PD', unit: 'W', solvable: true, min: 0, max: 200, help: 'Power left at the powered device. Solved in the analysis; as a target it sets the longest cable that still delivers it (the class power: 13, 25.5, 51 or 71.3 W).' },
    ],
  },
];

const fW = (w: number) => si(w, 'W', 4);
const fLen = (m: number) => si(m, 'm', 4);
const dB = (x: number) => `${x.toFixed(2)} dB`;
const need = (ok: boolean, msg: string, ...detail: ErrorDetailItem[]) => {
  if (!ok) throw new InputError(msg, detail);
};
function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number in the unit shown beside the box.`]);
  return v;
}

export function compute(st: EthState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: EthState): CalcReport {
  const s: EthState = { ...st, pairs: Number(st.pairs) === 4 ? 4 : 2 };
  need(s.app in APPS && s.cat in CAT_LABEL && s.ptype in POE, 'Pick the PHY, cable category and PSE type from the lists.', 'The page knows the 802.3 twisted-pair PHYs from 10BASE-T to 10GBASE-T, Cat 5e to Cat 6A cable and the four PoE types.');
  for (const [k, n] of [['nvp', 'Velocity factor'], ['f', 'Frequency'], ['ilb', 'Loss budget'], ['rpm', 'Conductor resistance'], ['vpse', 'PSE voltage'], ['ppse', 'PSE output power']] as const)
    need(finite(n, s[k]) > 0, `${n} must be more than 0.`, 'This value describes the cable or the power source, and none of them can be zero or negative. Use the data-sheet value or the one the PHY and PSE selects fill in.');
  need(finite('Connections', s.nconn) >= 0 && Number.isInteger(s.nconn), 'Connections must be a whole number, 0 or more.', 'Count the mated connector pairs in the channel: 4 for the standard patch panel and outlet arrangement.');
  need(finite('Skew per 100 m', s.skew) >= 0, 'Skew per 100 m cannot be negative.', 'Skew is the delay difference between the fastest and the slowest pair, so it is zero or more.');
  const ipse = s.ppse / s.vpse;
  if (s.solveFor === 'len') {
    need(finite('Power at the PD', s.ppd) >= 0, 'Power at the PD cannot be negative.', 'Enter the power the powered device needs at its input, such as its class power.');
    if (s.ppd >= s.ppse)
      return failReport(ID, `The power at the PD (${fW(s.ppd)}) must be less than the PSE output power (${fW(s.ppse)}).`, [
        'The PSE puts its power into the cable, and the cable’s resistance turns part of it into heat, so the device always gets less than the PSE sends:',
        { eq: 'P_PD = P_PSE − I²·R_loop,  I = P_PSE / V_PSE' },
        higherTypes(s.ppd).length
          ? `Ask for less than ${fW(s.ppse)} at the PD, or choose a PSE type with more power (${higherTypes(s.ppd).join(', ')}).`
          : `No PoE type delivers more than 90 W from the PSE: reduce the PD’s load below ${fW(s.ppse)} or give the device a local supply.`,
      ], { solveFor: s.solveFor });
    const b0 = insertionLoss(s.cat, s.f, 0, s.nconn);
    if (s.ilb <= b0)
      return failReport(ID, `The loss budget (${dB(s.ilb)}) is used up by the ${s.nconn} connections alone (${dB(b0)}).`, [
        'The insertion loss of a channel is the cable’s loss, which grows with length, plus a fixed loss for every mated connector pair:',
        { eq: 'IL = (L/100)·IL_cable,100m(f) + n·IL_conn(f)' },
        `At ${si(s.f, 'Hz', 3)} the connectors already take ${dB(b0)}, so no cable length is left. Raise the budget, lower the frequency, or use fewer connections.`,
      ], { solveFor: s.solveFor });
    const lP = lenForPower(s.ppse, s.vpse, s.ppd, s.rpm, s.pairs);
    const lI = lenForIl(s.cat, s.f, s.nconn, s.ilb);
    // the run is also capped by the 802.3 length for this PHY and cable and by the 570 ns delay
    const lims = lengthLimits(s, lP, lI);
    s.len = lims[0][1];
    return report(s, ipse, lP, lI, lims[0][0]);
  }
  need(finite('Cable length', s.len) >= 0, 'Cable length cannot be negative.', 'Enter the total channel length including patch cords.');
  const r = rLoop(s.rpm, s.len, s.pairs);
  const p = poe(s.ppse, s.vpse, r);
  if (p.ppd <= 0)
    return failReport(ID, `The cable (${si(r, 'Ω', 3)} loop) takes all of the PSE output power: nothing reaches the PD.`, [
      'At its minimum voltage the PSE drives I = P_PSE / V_PSE through the cable loop, and the loop turns I²·R into heat:',
      { eq: `I²·R = ${si(ipse, 'A', 3)}² × ${si(r, 'Ω', 3)} = ${fW(ipse * ipse * r)}  >  P_PSE = ${fW(s.ppse)}` },
      `Shorten the cable (well under ${fLen(lenForPower(s.ppse, s.vpse, 0, s.rpm, s.pairs))})${s.pairs === 2 ? ', power all four pairs' : ''}, or use thicker wire.`,
    ], { solveFor: s.solveFor });
  s.ppd = p.ppd;
  return report(s, ipse, lenForPower(s.ppse, s.vpse, POE[s.ptype].ppd, s.rpm, s.pairs), lenForIl(s.cat, s.f, s.nconn, s.ilb));
}

/** PSE types that put out more than `p` watts, for the error advice. */
function higherTypes(p: number): string[] {
  return Object.values(POE).filter((t) => t.ppse > p).map((t) => `${t.label}: ${t.ppse} W`);
}

/** Length limits of the length solve, shortest first: [name, metres]. */
function lengthLimits(s: EthState, lP: number, lI: number): [string, number][] {
  const lStd = APPS[s.app].len[s.cat];
  const out: [string, number][] = [
    [`${fW(s.ppd)} at the PD`, lP],
    [`${dB(s.ilb)} at ${si(s.f, 'Hz', 3)}`, lI],
    [`the 570 ns delay`, DELAY_MAX * s.nvp * C0],
  ];
  if (lStd > 0) out.push([`the 802.3 length for ${APPS[s.app].label}`, lStd]);
  return out.sort((a, b) => a[1] - b[1]);
}

function report(s: EthState, ipse: number, lP: number, lI: number, bound = ''): CalcReport {
  const rep: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const it = (key: string, label: string, value: number | string, unit: string, display: string, x: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...x });
  const a = APPS[s.app];
  const lStd = a.len[s.cat];
  const r = rLoop(s.rpm, s.len, s.pairs);
  const p = poe(s.ppse, s.vpse, r);
  const il = insertionLoss(s.cat, s.f, s.len, s.nconn);
  const lim = ilLimit(s.app, s.f);
  const margin = s.ilb - il;
  const delay = s.len / (s.nvp * C0);
  const skew = (s.skew * s.len) / 100;
  const pairsets = s.pairs / 2;
  const classP = POE[s.ptype].ppd;
  const solved = s.solveFor;
  const lenTone = lStd === 0 || s.len > lStd ? 'warn' : '';

  const prim: ResultItem[] = [];
  if (solved === 'len') prim.push(it('len', 'Maximum cable length', s.len, 'm', fLen(s.len), { symbol: 'L_max', solved: true, primary: true, tone: lenTone, note: `set by ${bound}${lP > s.len * (1 + 1e-9) ? ` · PoE alone: ${fLen(lP)}` : ''} · 802.3: ${lStd ? `${lStd} m` : 'not supported'}` }));
  // in the length solve P_PD is the target; the card shows what actually arrives at the solved length
  const pdNow = solved === 'len' ? p.ppd : s.ppd;
  prim.push(it('ppd', 'Power at the PD', pdNow, 'W', fW(pdNow), { symbol: 'P_PD', solved: solved === 'ppd', primary: true, tone: solved === 'ppd' ? (s.ppd < classP - PD_SLACK ? 'warn' : 'pass') : '', note: `${solved === 'len' ? `target ${fW(s.ppd)} · ` : ''}${POE[s.ptype].label} guarantees ${classP} W · ${s.pairs} pairs` }));
  prim.push(it('il', 'Insertion loss', il, 'dB', dB(il), { symbol: 'IL', primary: true, tone: margin < 0 ? 'fail' : 'pass', note: `at ${si(s.f, 'Hz', 3)} · margin ${margin.toFixed(2)} dB to ${dB(s.ilb)}` }));
  prim.push(it('loss', 'Power lost in the cable', p.loss, 'W', fW(p.loss), { symbol: 'P_loss', primary: true, note: `I²R, ${si(r, 'Ω', 3)} loop · V_PD = ${si(p.vpd, 'V', 3)}` }));

  const sec: ResultItem[] = [
    it('lstd', '802.3 maximum length', lStd, 'm', lStd ? `${lStd} m` : 'not supported', { group: 'Link', tone: lStd === 0 || s.len > lStd ? 'fail' : 'pass', note: `${a.label} on ${CAT_LABEL[s.cat]}` }),
    it('delay', 'Propagation delay', delay, 's', si(delay, 's', 3), { symbol: 't_pd', group: 'Link', tone: delay > DELAY_MAX ? 'fail' : '', note: `limit 570 ns (802.3 clause 55${s.app === '10gbase-t' ? '' : `, assumed for ${a.label}`}) · ${si(1 / (s.nvp * C0), 's', 3)}/m` }),
    it('skewL', 'Delay skew', skew, 's', si(skew, 's', 3), { group: 'Link', tone: skew > SKEW_MAX ? 'fail' : '', note: 'limit 50 ns' }),
    it('rpair', 'DC loop resistance of a pair', 2 * s.rpm * s.len, 'Ω', si(2 * s.rpm * s.len, 'Ω', 3), { group: 'Link', note: 'both wires of one pair in series' }),
    it('illim', 'PHY channel limit', lim, 'dB', dB(lim), { group: 'Insertion loss', note: `${a.label} at ${si(s.f, 'Hz', 3)}, 100 m, 4 connections` }),
    it('lil', 'Length for the loss budget', lI, 'm', lI > 0 ? fLen(lI) : 'none', { group: 'Insertion loss', note: `IL = ${dB(s.ilb)} at ${si(s.f, 'Hz', 3)}` }),
    it('ipair', 'Current per pairset', ipse / pairsets, 'A', si(ipse / pairsets, 'A', 3), { symbol: 'I', group: 'PoE', note: `P_PSE/V_PSE = ${si(ipse, 'A', 3)} over ${pairsets} pairset${pairsets > 1 ? 's' : ''}` }),
    it('rloop', 'Loop resistance', r, 'Ω', si(r, 'Ω', 3), { symbol: 'R_loop', group: 'PoE', note: s.pairs === 4 ? 'two pairset loops in parallel' : 'one pairset loop' }),
    it('vpd', 'Voltage at the PD', p.vpd, 'V', si(p.vpd, 'V', 3), { symbol: 'V_PD', group: 'PoE' }),
    it('eff', 'Cable efficiency', pdNow / s.ppse, '', `${((100 * pdNow) / s.ppse).toFixed(1)} %`, { group: 'PoE' }),
    it('lpoe', solved === 'len' ? 'Length for this PD power' : 'Length for the class power', lP, 'm', lP > 0 ? fLen(lP) : 'none', { group: 'PoE', note: `P_PD = ${fW(solved === 'len' ? s.ppd : classP)}` }),
  ];
  rep.results = [...prim, ...sec];
  rep.status = margin >= 0 && lStd > 0 && s.len <= lStd && delay <= DELAY_MAX && skew <= SKEW_MAX ? { text: 'LINK OK', tone: 'pass' } : { text: 'LINK OUT OF SPEC', tone: 'fail' };
  rep.summary = `${a.label} on ${fLen(s.len)} of ${CAT_LABEL[s.cat]} · ${POE[s.ptype].label}, ${s.pairs} pairs`;

  // ── warnings and notes
  if (lStd === 0) rep.warnings.push(`802.3 does not support ${a.label} on ${CAT_LABEL[s.cat]}: use Cat 6 (55 m unscreened) or Cat 6A (100 m).`);
  else if (s.len > lStd) rep.warnings.push(`${fLen(s.len)} is longer than the ${lStd} m 802.3 allows for ${a.label} on ${CAT_LABEL[s.cat]}: ${s.cat === 'cat6u' && s.app === '10gbase-t' ? 'alien crosstalk limits unscreened Cat 6; use Cat 6A or screened Cat 6' : 'insert a switch or use fibre'}.`);
  if (margin < 0) rep.warnings.push(`The loss at ${si(s.f, 'Hz', 3)} (${dB(il)}) exceeds the ${dB(s.ilb)} budget: shorten the run to ${fLen(Math.max(lI, 0))} or use fewer connections.`);
  if (delay > DELAY_MAX) rep.warnings.push(`The delay (${si(delay, 's', 3)}) exceeds the 570 ns of 802.3 clause 55${s.app === '10gbase-t' ? '' : ` (used here for ${a.label} too)`}: shorten the run.`);
  if (skew > SKEW_MAX) rep.warnings.push(`The skew (${si(skew, 's', 3)}) exceeds 50 ns: use cable with lower skew or a shorter run.`);
  if (solved === 'ppd' && s.ppd < classP - PD_SLACK) rep.warnings.push(`Only ${fW(s.ppd)} reaches the PD, less than the ${classP} W a ${POE[s.ptype].label} PSE guarantees: shorten the cable below ${fLen(lP)}, power four pairs or use thicker wire.`);
  if (s.pairs === 2 && (s.ptype === 't3' || s.ptype === 't4') && s.ppse > 30) rep.warnings.push(`${POE[s.ptype].label} above 30 W needs all four pairs: on two pairs the current per pair is ${si(ipse, 'A', 3)}, over the per-pairset limit.`);
  if (s.f > CAT_FMAX[s.cat]) rep.warnings.push(`The ${CAT_LABEL[s.cat]} loss formula is published to ${si(CAT_FMAX[s.cat], 'Hz', 3)}; at ${si(s.f, 'Hz', 3)} it is extrapolated.`);
  if (s.f > a.fmax * 1.0001) rep.notes.push(`${a.label} is specified up to ${si(a.fmax, 'Hz', 3)}; the check at ${si(s.f, 'Hz', 3)} is beyond what the PHY uses.`);
  if (solved === 'ppd' && s.ppd > classP + PD_SLACK) rep.notes.push(`${fW(s.ppd)} is available, but a ${POE[s.ptype].label} PD may draw at most ${classP} W; the rest is margin for a hotter or longer cable.`);
  rep.notes.push('PoE sized as 802.3 does: the PSE delivers its rated power at its minimum voltage, so the current is P_PSE/V_PSE and the cable loss I²R.');
  if (a.limit === 'classD' && s.app !== '2.5gbase-t' && s.app !== '5gbase-t') rep.notes.push('Loss limit taken as the Class D (Cat 5e) 100 m channel, which is at least as strict as this PHY’s own limit.');

  rep.tables = [appTable(s)];
  rep.graphs = graphs(s, lP, lI);
  rep.details = { il, lim, margin, delay, skew, r, i: ipse, loss: p.loss, vpd: p.vpd, lP, lI, lStd };
  return rep;
}

function appTable(s: EthState): TableSpec {
  const rows = (Object.keys(APPS) as App[]).map((k) => {
    const a = APPS[k];
    const il = insertionLoss(s.cat, a.fmax, s.len, s.nconn);
    const lim = ilLimit(k, a.fmax);
    return { app: a.label, lstd: a.len[s.cat], f: a.fmax, il, lim, ok: a.len[s.cat] > 0 && s.len <= a.len[s.cat] && il <= lim };
  });
  return {
    id: 'apps',
    title: `PHYs on ${fLen(s.len)} of ${CAT_LABEL[s.cat]}`,
    columns: [
      { key: 'app', label: 'PHY', align: 'left' },
      { key: 'lstd', label: '802.3 length', unit: 'm' },
      { key: 'f', label: 'f_max', unit: 'Hz' },
      { key: 'il', label: 'IL', unit: 'dB' },
      { key: 'lim', label: 'limit', unit: 'dB' },
    ],
    rows: rows.map(({ ok: _ok, ...r }) => r),
    display: rows.map((r) => ({ app: r.app, lstd: r.lstd ? `${r.lstd} m` : 'not supported', f: si(r.f, 'Hz', 3), il: dB(r.il), lim: dB(r.lim) })),
    rowTones: rows.map((r) => (r.ok ? (r.lim - r.il < 1 ? 'warn' : 'pass') : 'fail')),
    note: `${s.nconn} connections. Green: length within 802.3 and loss below the limit at the PHY’s top frequency; yellow: less than 1 dB margin; red: too long, too lossy or not supported.`,
  };
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));

function graphs(s: EthState, lP: number, lI: number): GraphSpec[] {
  const fs = logspace(1e6, Math.max(500e6, s.f), 160);
  const a = APPS[s.app];
  const lmax = Math.max(150, s.len * 1.3, Math.min(Math.max(lP, lI), 400));
  const ls = Array.from({ length: 121 }, (_, i) => (i * lmax) / 120);
  const pd = (pairs: 2 | 4) => ls.map((l) => poe(s.ppse, s.vpse, rLoop(s.rpm, l, pairs)).ppd);
  const il = insertionLoss(s.cat, s.f, s.len, s.nconn);
  return [
    {
      id: 'il-vs-f',
      title: 'Insertion loss vs frequency',
      subtitle: `${fLen(s.len)} of ${CAT_LABEL[s.cat]}, ${s.nconn} connections`,
      x: { label: 'Frequency', unit: 'Hz', log: true },
      y: [{ id: 'il', label: 'Insertion loss', unit: 'dB' }],
      series: [
        { label: 'this channel', x: fs, y: fs.map((f) => insertionLoss(s.cat, f, s.len, s.nconn)), axis: 'il', width: 2.4 },
        { label: `${a.label} limit (100 m)`, x: fs.filter((f) => f <= a.fmax * 1.0001), y: fs.filter((f) => f <= a.fmax * 1.0001).map((f) => ilLimit(s.app, f)), axis: 'il', width: 1.4, dash: [6, 4], color: '#8b1e1e' },
      ],
      vlines: [{ value: s.f, label: `f = ${si(s.f, 'Hz', 3)}`, color: '#9a8f7a' }],
      markers: [{ x: s.f, y: il, axis: 'il', label: dB(il) }],
      legend: 'below',
    },
    {
      id: 'ppd-vs-len',
      title: 'Power at the PD vs cable length',
      subtitle: `${POE[s.ptype].label}: ${s.ppse} W at ${s.vpse} V · r = ${si(s.rpm * 100, 'Ω', 3)}/100 m`,
      x: { label: 'Cable length', unit: 'm' },
      y: [{ id: 'p', label: 'Power at the PD', unit: 'W' }],
      series: [
        { label: '4 pairs', x: ls, y: pd(4), axis: 'p', width: s.pairs === 4 ? 2.4 : 1.2, dash: s.pairs === 4 ? undefined : [5, 3] },
        { label: '2 pairs', x: ls, y: pd(2), axis: 'p', width: s.pairs === 2 ? 2.4 : 1.2, dash: s.pairs === 2 ? undefined : [5, 3] },
      ],
      hlines: [{ value: s.solveFor === 'len' ? s.ppd : POE[s.ptype].ppd, label: s.solveFor === 'len' ? `target ${fW(s.ppd)}` : `class ${POE[s.ptype].ppd} W`, axis: 'p', color: '#8b1e1e', dash: [6, 4] }],
      vlines: [{ value: 100, label: '100 m', color: '#9a8f7a' }],
      markers: [{ x: s.len, y: s.ppd, axis: 'p', label: `${fW(s.ppd)} at ${fLen(s.len)}` }],
      legend: 'below',
    },
  ];
}

export const def: CalcDef<EthState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Insertion loss: Cat 5e IL = (L/100 + 0.02)(1.967√f + 0.023f + 0.05/√f) + n·0.04√f (TIA-568-C.2 as adopted for 802.3bz); Cat 6/6A IL = (L/100)·1.05(1.82√f + 0.0169f + 0.25/√f) + n·0.02√f (802.3 clause 55.7.2.1, Class E extended to 500 MHz), f in MHz. Delay L/(NVP·c) ≤ 570 ns, skew ≤ 50 ns. PoE per 802.3af/at/bt: I = P_PSE/V_PSE, R_loop = r·L (2-pair) or r·L/2 (4-pair), P_PD = P_PSE − I²R; length solves are linear.',
  fields,
  defaults,
  solve: {
    default: 'ppd',
    analysis: 'ppd',
    options: [
      { key: 'ppd', label: 'Power and loss for this length (analysis)' },
      { key: 'len', label: 'Longest cable for a PD power and loss budget' },
    ],
  },
  compute,
  sync: (s) => {
    const r = WIRES[s.wire];
    if (r != null && Math.abs(r - s.rpm) > 1e-12) s.wire = 'Custom';
    if (!(s.wire in WIRES)) s.wire = 'Custom';
  },
  examples: [
    { id: 'default', label: '1000BASE-T + 90 W Type 4 PoE over 90 m of Cat 6', state: defaults() },
    { id: 'af-100m', label: '802.3af camera: Type 1 on the 20 Ω Cat 3 channel, 100 m', state: { ...defaults(), app: '100base-tx', cat: 'cat5e', f: 100e6, ilb: ilLimit('100base-tx', 100e6), len: 100, ptype: 't1', pairs: 2, vpse: 44, ppse: 15.4, wire: '802.3 Type 1 channel (Cat 3), 20 Ω', rpm: 0.2 } },
    { id: 'bt-max-len', label: 'Type 4 on 24 AWG at 20 °C: longest 1000BASE-T run for 71.3 W', state: { ...defaults(), solveFor: 'len', wire: '24 AWG solid copper, 20 °C', rpm: awgOhmPerM(24), ppd: 71.3, app: '1000base-t', f: 100e6, ilb: ilLimit('1000base-t', 100e6) } },
    { id: '10g-cat6', label: '10GBASE-T on unscreened Cat 6: 55 m limit', state: { ...defaults(), app: '10gbase-t', cat: 'cat6u', f: 500e6, ilb: ilLimit('10gbase-t', 500e6), len: 70, ptype: 't2', pairs: 2, vpse: 50, ppse: 30 } },
    { id: 'il-budget', label: '2.5GBASE-T on Cat 5e: longest run for the 100 MHz loss limit', state: { ...defaults(), solveFor: 'len', app: '2.5gbase-t', cat: 'cat5e', f: 100e6, ilb: ilLimit('2.5gbase-t', 100e6), nconn: 2, ptype: 't2', pairs: 2, vpse: 50, ppse: 30, ppd: 15 } },
  ],
};
