/** Motor driver power — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { U_FREQ, U_IND } from '@/core/unitsets';
import { si } from '@/core/units';
import { type BridgeState, applyDriver, applyPart, bridgeDefaults, bridgeFields, bridgeIn, drvOf, syncBridge } from '../h-bridge-selection/bridge-fields';
import { type BridgeOut, type Decay, bridge } from '../h-bridge-selection/model';
import { operatingPoint } from './model';

export type MdpSolve = 'tj' | 'iM' | 'thJA';

export interface MdpState extends BridgeState {
  solveFor: MdpSolve;
  vs: number;
  iM: number;
  vMot: number;
  l: number;
  lUnit: string;
  rM: number;
  f: number;
  fUnit: string;
  decay: Decay;
  ta: number;
  tj: number;
}

export const defaults = (): MdpState => ({
  ...bridgeDefaults(),
  solveFor: 'tj',
  vs: 24,
  iM: 1.5,
  vMot: 12,
  l: 1e-3,
  lUnit: 'mH',
  rM: 2,
  f: 20e3,
  fUnit: 'kHz',
  decay: 'slow',
  ta: 40,
  tj: 25,
});

const WHY = {
  vs: 'The supply voltage is the bridge’s DC bus, from about 1 V to 1 kV.',
  iM: 'The motor current is the mean current in the winding at the operating point: what the load torque needs (torque / K_t plus the no-load current).',
  vMot: 'The motor voltage is the mean voltage across the winding: the back-EMF at your speed plus I·R. It lies between 0 and the supply voltage.',
};

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Operating point',
    fields: [
      { kind: 'number', key: 'vs', symbol: 'V_M', label: 'Supply voltage', unit: 'V', min: 1, max: 1000, limitNote: WHY.vs },
      { kind: 'number', key: 'iM', symbol: 'I_M', label: 'Motor current', unit: 'A', min: 0, max: 1000, limitNote: WHY.iM, solvable: true, help: 'Mean winding current. When solved: the largest current at which the junction stays at its T_J limit.' },
      { kind: 'number', key: 'vMot', symbol: 'V_mot', label: 'Motor voltage', unit: 'V', min: 0, max: 1000, limitNote: WHY.vMot, help: 'Mean voltage across the motor: back-EMF K_e·ω plus I·R. Sets the duty (V_mot/V_M in slow decay).' },
      { kind: 'number', key: 'l', symbol: 'L', label: 'Winding inductance', units: U_IND, unitKey: 'lUnit', min: 0, max: 10, zeroHint: 'none', help: 'Armature inductance from the motor data sheet; with f it sets the current ripple. 0 ignores the ripple.' },
      { kind: 'number', key: 'rM', symbol: 'R_M', label: 'Winding resistance', unit: 'Ω', min: 1e-4, max: 1e4, limitNote: 'Every winding has some resistance; with L it sets the time constant L/R that bounds the ripple to V/R, so 0 Ω would allow an unbounded ripple.', help: 'Terminal resistance of the motor. With L it sets the time constant L/R that bounds the ripple (never more than V/R) and its shape.' },
      { kind: 'number', key: 'f', symbol: 'f_PWM', label: 'PWM frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e6 },
      {
        kind: 'select', key: 'decay', label: 'Decay mode',
        options: [{ value: 'slow', label: 'Slow (brake, low sides)' }, { value: 'fast', label: 'Fast (reverse diagonal)' }],
        help: 'What the bridge does in the off-time. Slow decay shorts the motor through both low sides; fast decay turns on the opposite diagonal, so the motor sees −V_M and gives energy back to the supply.',
      },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient', suffix: '°C', min: -55, max: 200 },
      {
        kind: 'number', key: 'tj', symbol: 'T_J', label: 'Junction temperature', suffix: '°C', min: -55, max: 1e4, solvable: true,
        // always computed (the analysis result); its ◎ returns to the analysis from another solve
        solvedWhen: () => true, onSolve: (_s, root) => (root.solveFor = 'tj'),
        help: 'Computed junction temperature of the driver (the hottest MOSFET for a discrete bridge).',
      },
    ],
  },
  ...bridgeFields({ solveTh: true }),
];

const ID = 'motor/motor-driver-power';
const NAME: Record<string, string> = { vs: 'Supply voltage', iM: 'Motor current', vMot: 'Motor voltage', l: 'Winding inductance', rM: 'Winding resistance', f: 'PWM frequency', ta: 'Ambient' };
const fW = (v: number) => (Number.isFinite(v) ? si(v, 'W', 3) : '—');
const fT = (t: number) => (Number.isFinite(t) ? `${t.toFixed(1)} °C` : 'runaway');

export function compute(st: MdpState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

/** Bridge result at a motor current (and θ_JA), for a decay mode. */
export function evalAt(s: MdpState, i: number, decay: Decay = s.decay, thJA = s.thJA): { o: BridgeOut; d: number; dI: number; iSupply: number; notes: string[] } {
  const op = operatingPoint({ vs: s.vs, i, vMot: s.vMot, l: s.l, r: s.rM, f: s.f, decay });
  const bi = bridgeIn(s, { vs: s.vs, i, dI: op.dI, d: op.d, f: s.f, decay, ta: s.ta }, true);
  return { o: bridge({ ...bi, thJA, acSq: op.acSq }), ...op, notes: bi.notes };
}

function run(st: MdpState): CalcReport {
  for (const k of Object.keys(NAME)) {
    const v = (st as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  if (!(st.vs > 0)) throw new InputError('Supply voltage must be more than 0.', [WHY.vs]);
  if (!(st.f > 0)) throw new InputError('PWM frequency must be more than 0.', ['Enter the PWM frequency of your controller, typically 20 kHz.']);
  if (!(st.rM > 0)) throw new InputError('Winding resistance must be more than 0.', ['Every winding has some resistance; with the inductance it sets the time constant L/R that bounds the ripple to V/R. Enter the motor’s terminal resistance from its data sheet.']);
  if (st.l < 0) throw new InputError('Winding inductance cannot be negative.', ['Enter the data-sheet inductance, or 0 to ignore the ripple.']);
  if (st.vMot < 0) throw new InputError('Motor voltage cannot be negative.', [WHY.vMot, 'For the other direction the bridge mirrors itself: enter the magnitude.']);
  if (st.solveFor !== 'thJA' && !(st.thJA > 0)) throw new InputError('Junction–ambient must be more than 0.', ['The junction-to-ambient thermal resistance is the temperature rise per watt from the die to the air; 0 would be a perfect heat sink.']);
  if (st.solveFor !== 'iM' && st.iM < 0) throw new InputError('Motor current cannot be negative.', [WHY.iM]);
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: st.solveFor });
  if (st.vMot > st.vs)
    return fail(`The motor voltage (${si(st.vMot, 'V', 3)}) cannot be more than the supply voltage (${si(st.vs, 'V', 3)}).`, [
      'An H-bridge only switches the supply across the motor or shorts it, so the mean motor voltage is a share of the supply: D·V_M in slow decay, (2D − 1)·V_M in fast decay, never more than V_M.',
      'To fix it, raise the supply voltage or lower the motor voltage (the back-EMF at your speed plus I·R).',
    ]);
  if (!(st.tjMax > st.ta)) return fail(`The T_J limit (${st.tjMax} °C) must be above the ambient (${st.ta} °C).`, ['Heat flows from the die to the air only when the die is hotter, so the junction always sits above the ambient by θ_JA times the power.', 'To fix it, lower the ambient or enter the data-sheet junction limit (usually 150 °C).']);

  const s: MdpState = { ...st };
  const warnings: string[] = [];
  const notes: string[] = [];
  const d = drvOf(s);
  const tjOf = (i: number) => evalAt(s, i).o.tj;

  // largest current at the T_J limit (also shown in the analysis)
  const iAtLimit = (): { i: number; why?: string } => {
    const t0 = tjOf(0);
    if (!(t0 < s.tjMax)) return { i: NaN, why: 'zero' };
    let hi = 1;
    while (tjOf(hi) < s.tjMax && hi < 1e4) hi *= 2;
    if (tjOf(hi) < s.tjMax) return { i: NaN, why: 'huge' };
    return { i: brent((i) => (Number.isFinite(tjOf(i)) ? tjOf(i) : 1e9) - s.tjMax, 0, hi, 1e-13) };
  };

  // iM and θ_JA are the values at the T_J limit (maxima), not inverses of the state's own current or board, so
  // harness "roundtrip" flags for them from a forward state are expected (style guide §12.3).
  if (s.solveFor === 'iM') {
    const r = iAtLimit();
    if (r.why === 'zero') {
      const t0 = tjOf(0);
      return fail(Number.isFinite(t0) ? `With no motor current the driver already reaches ${fT(t0)}, above its T_J limit (${s.tjMax} °C).` : `With no motor current the driver already runs away thermally, past its T_J limit (${s.tjMax} °C).`, ['The driver’s own supply current and the gate drive heat the die before the motor draws any current.', { eq: `T_J = T_A + θ_JA × P_q = ${fT(t0)}` }, 'To fix it, lower the ambient or improve the board’s θ_JA.']);
    }
    if (r.why === 'huge') return fail('The junction stays below its limit even at 10 kA, so no current limit is found.', ['The loss grows with the square of the current, so a real bridge always reaches its limit well below 10 kA.', 'Check θ_JA and the on-resistance for a slipped prefix (mΩ against µΩ).']);
    s.iM = r.i;
  } else if (s.solveFor === 'thJA') {
    const pAt = (th: number) => evalAt(s, s.iM, s.decay, th).o.tj - s.tjMax;
    if (!(pAt(0.1) < 0)) return fail(`Even 0.1 °C/W cannot keep the junction at its limit (${s.tjMax} °C) at this current.`, ['With almost no thermal resistance the junction sits near the ambient; here the loss is so high that even an excellent heat sink is not enough, or the loss runs away.', 'To fix it, lower the current, the ambient or the PWM frequency, or use a bridge with lower on-resistance.']);
    // tiny loss: every board up to the field's 1000 °C/W keeps the limit; show that bound instead of an error
    if (pAt(1000) < 0) {
      s.thJA = 1000;
      notes.push('The loss is so small that even 1000 °C/W keeps the junction below its limit: any board will do.');
    } else s.thJA = brent(pAt, 0.1, 1000, 1e-12);
  }

  const e = evalAt(s, s.iM);
  notes.push(...e.notes);
  const o = e.o;
  if (o.runaway) warnings.push('Thermal runaway: the on-resistance rises with temperature faster than the heat can leave (θ_JA·α·P_cond ≥ 1), so there is no steady junction temperature. Lower the current, improve the board’s θ_JA, or use a bridge with lower on-resistance.');
  const other: Decay = s.decay === 'slow' ? 'fast' : 'slow';
  const eo = evalAt(s, s.iM, other);
  const lim = s.solveFor === 'iM' ? { i: s.iM } : iAtLimit();

  // ── checks
  const ic = s.build === 'ic';
  if (o.tj > s.tjMax + 1e-9 && !o.runaway) warnings.push(`Junction ${fT(o.tj)} is above the T_J limit (${s.tjMax} °C). Lower the current or the PWM frequency, improve the board’s θ_JA, or use slow decay.`);
  if (d) {
    if (s.vs > d.vmMax || s.vs < d.vmMin) warnings.push(`The supply (${si(s.vs, 'V', 3)}) is outside the ${d.label} operating range (${d.vmMin}–${d.vmMax} V).`);
    if (o.iPk > d.iPeak) warnings.push(`Peak current ${si(o.iPk, 'A', 3)} exceeds the ${d.label} peak rating (${d.iPeak} A).`);
    if (d.iCont != null && o.irms > d.iCont) warnings.push(`RMS current ${si(o.irms, 'A', 3)} exceeds the ${d.label} continuous rating (${d.iCont} A).`);
    if (d.fMax != null && s.f > d.fMax) warnings.push(`PWM ${si(s.f, 'Hz', 3)} is above the ${d.label} limit (${si(d.fMax, 'Hz', 3)}).`);
  }
  if (!ic && s.vs > s.vdsMax) warnings.push(`The supply (${si(s.vs, 'V', 3)}) exceeds the MOSFET V_DS rating (${s.vdsMax} V).`);
  if (o.iV < 0) notes.push(`The ripple (${si(e.dI, 'A', 3)} p-p) is more than twice the mean current, so the current reverses in every period; it keeps flowing through the synchronous switches, and the switching estimate is rough there.`);
  if (e.dI > 0.5 * Math.max(s.iM, 1e-12) && o.iV >= 0) notes.push(`Ripple ${si(e.dI, 'A', 3)} p-p is large against the mean current: raise the PWM frequency or add series inductance to cut the extra I_rms² loss.`);
  if (s.l > 0 && s.rM > 0 && s.rM / (s.l * s.f) > 1) warnings.push(`The winding time constant L/R (${si(s.l / s.rM, 's', 3)}) is shorter than the PWM period (${si(1 / s.f, 's', 3)}): the current follows each pulse (ripple ${si(e.dI, 'A', 3)} p-p, at most V/R). Raise the PWM frequency or add series inductance.`);
  if (s.decay === 'fast') notes.push('Fast decay: both legs switch, the ripple roughly doubles, and the off-time current flows back into the supply, which must absorb it (bulk capacitor).');
  const sumP = o.total;
  const pMot = s.vMot * s.iM;
  const eff = pMot + sumP > 0 ? pMot / (pMot + sumP) : 0;

  // ── results
  const res: ResultItem[] = [];
  const sv = s.solveFor;
  if (sv === 'iM') res.push({ key: 'iM', label: 'Max motor current', symbol: 'I_M', value: s.iM, unit: 'A', display: si(s.iM, 'A', 4), primary: true, solved: true, note: `T_J at ${s.tjMax} °C` });
  if (sv === 'thJA') res.push({ key: 'thJA', label: 'Max thermal resistance', symbol: 'θ_JA', value: s.thJA, unit: '°C/W', display: `${s.thJA.toPrecision(4)} °C/W`, primary: true, solved: true, note: `for T_J ${s.tjMax} °C${d?.thJA != null ? ` · data sheet ${d.thJA} °C/W` : ''}` });
  res.push({ key: 'tj', label: ic ? 'Junction temperature' : `Junction (hottest, ${o.hottest})`, symbol: 'T_J', value: o.tj, unit: '°C', display: fT(o.tj), primary: true, solved: true, tone: sv !== 'tj' ? '' : !(o.tj <= s.tjMax) ? 'fail' : o.tj > s.tjMax - 20 ? 'warn' : 'pass', note: `limit ${s.tjMax} °C` });
  res.push({ key: 'pTot', label: 'Driver dissipation', symbol: 'P_D', value: sumP, unit: 'W', display: si(sumP, 'W', 3), primary: true, note: `η ${(eff * 100).toFixed(1)} % to the motor` });
  if (sv !== 'iM') res.push({ key: 'iMax', label: 'Max current at T_J limit', symbol: 'I_M,max', value: Number.isFinite(lim.i) ? lim.i : null, unit: 'A', display: Number.isFinite(lim.i) ? si(lim.i, 'A', 3) : '—', primary: true });
  const g1 = 'Operating point';
  res.push({ key: 'duty', label: 'Duty cycle', symbol: 'D', value: e.d * 100, unit: '%', display: `${(e.d * 100).toFixed(1)} %`, group: g1 });
  res.push({ key: 'dI', label: 'Ripple (p-p)', symbol: 'ΔI', value: e.dI, unit: 'A', display: si(e.dI, 'A', 3), group: g1 });
  res.push({ key: 'irms', label: 'RMS current', symbol: 'I_rms', value: o.irms, unit: 'A', display: si(o.irms, 'A', 4), group: g1 });
  res.push({ key: 'iPk', label: 'Peak current', symbol: 'I_pk', value: o.iPk, unit: 'A', display: si(o.iPk, 'A', 3), group: g1 });
  res.push({ key: 'iSupply', label: 'Mean supply current', symbol: 'I_VM', value: e.iSupply, unit: 'A', display: si(e.iSupply, 'A', 3), group: g1, note: 'switched motor current, without losses' });
  res.push({ key: 'pMot', label: 'Power to the motor', symbol: 'P_mot', value: pMot, unit: 'W', display: si(pMot, 'W', 3), group: g1 });
  const g2 = 'Losses';
  res.push({ key: 'pCond', label: 'Conduction', symbol: 'P_cond', value: o.cond, unit: 'W', display: si(o.cond, 'W', 3), group: g2 });
  res.push({ key: 'pSw', label: 'Switching', symbol: 'P_sw', value: o.swLoss, unit: 'W', display: si(o.swLoss, 'W', 3), group: g2 });
  res.push({ key: 'pDt', label: 'Dead-time diode', symbol: 'P_dt', value: o.dt, unit: 'W', display: si(o.dt, 'W', 3), group: g2 });
  if (ic) res.push({ key: 'pQ', label: 'Quiescent', symbol: 'P_q', value: o.q, unit: 'W', display: si(o.q, 'W', 3), group: g2 });
  else res.push({ key: 'pGate', label: 'Gate drive (in driver)', symbol: 'P_G', value: o.gate, unit: 'W', display: si(o.gate, 'W', 3), group: g2 });
  const rSum = ic ? s.rHs + s.rLs : 2 * s.rds;
  const rHot = rSum * (1 + (s.alphaPct / 100) * (o.tj - 25));
  res.push({ key: 'rHot', label: 'R_HS + R_LS at T_J', symbol: 'R_on(T_J)', value: rHot, unit: 'Ω', display: si(rHot, 'Ω', 3), group: g2, note: 'one conducting path' });
  res.push({ key: 'pOther', label: `With ${other} decay`, value: Number.isFinite(eo.o.total) ? eo.o.total : null, unit: 'W', display: Number.isFinite(eo.o.total) ? `${si(eo.o.total, 'W', 3)}, T_J ${fT(eo.o.tj)}` : 'thermal runaway', group: g2 });

  // thermal runaway is an answer, not an error: show it, never write ∞ back
  for (const x of res) if (typeof x.value === 'number' && !Number.isFinite(x.value)) { x.value = null; x.display = 'runaway'; }

  // ── tables
  const tables: TableSpec[] = [
    {
      id: 'switches',
      title: ic ? 'Loss per switch' : 'Loss and temperature per MOSFET',
      columns: [{ key: 'name', label: 'Switch', align: 'left' }, { key: 'share', label: 'Conducts' }, { key: 'cond', label: 'Conduction', unit: 'W' }, { key: 'sw', label: 'Switching', unit: 'W' }, { key: 'dt', label: 'Dead time', unit: 'W' }, { key: 'total', label: 'Total', unit: 'W' }, ...(ic ? [] : [{ key: 'tj', label: 'T_J', unit: '°C' }])],
      rows: o.sw.map((w) => ({ name: w.name, share: w.share, cond: w.cond, sw: w.sw, dt: w.dt, total: w.total, tj: w.tj })),
      display: o.sw.map((w) => ({ name: w.name, share: `${(w.share * 100).toFixed(1)} %`, cond: fW(w.cond), sw: fW(w.sw), dt: fW(w.dt), total: fW(w.total), tj: fT(w.tj) })),
      note: `${s.decay === 'slow' ? 'Slow decay: HS-A switches, LS-A recirculates, LS-B stays on.' : 'Fast decay: HS-A and LS-B switch; LS-A and HS-B carry the off-time current.'}${ic ? ` Quiescent ${si(o.q, 'W', 3)} is not in the per-switch rows.` : ''}`,
    },
    {
      id: 'decay',
      title: 'Slow against fast decay',
      columns: [{ key: 'mode', label: 'Decay', align: 'left' }, { key: 'd', label: 'Duty' }, { key: 'dI', label: 'Ripple', unit: 'A' }, { key: 'cond', label: 'Conduction', unit: 'W' }, { key: 'sw', label: 'Sw + dead', unit: 'W' }, { key: 'total', label: 'Total', unit: 'W' }, { key: 'tj', label: 'T_J', unit: '°C' }],
      rows: [e, eo].map((x, j) => ({ mode: j === 0 ? s.decay : other, d: x.d, dI: x.dI, cond: Number.isFinite(x.o.cond) ? x.o.cond : null, sw: x.o.swLoss + x.o.dt, total: Number.isFinite(x.o.total) ? x.o.total : null, tj: Number.isFinite(x.o.tj) ? x.o.tj : null })),
      display: [e, eo].map((x, j) => ({ mode: `${j === 0 ? s.decay : other}${j === 0 ? ' (selected)' : ''}`, d: `${(x.d * 100).toFixed(1)} %`, dI: si(x.dI, 'A', 3), cond: Number.isFinite(x.o.cond) ? si(x.o.cond, 'W', 3) : '—', sw: si(x.o.swLoss + x.o.dt, 'W', 3), total: Number.isFinite(x.o.total) ? si(x.o.total, 'W', 3) : '—', tj: fT(x.o.tj) })),
      note: 'Same motor voltage and mean current in both modes.',
    },
  ];

  // ── graphs: losses and T_J against the motor current
  const xMax = Math.max(Number.isFinite(lim.i) ? lim.i * 1.25 : 0, s.iM * 1.5, d?.iPeak ?? 0, 1e-3);
  const xs = Array.from({ length: 81 }, (_, j) => (xMax * j) / 80);
  const ev = xs.map((i) => evalAt(s, i).o);
  // keep the finite start of a curve (it ends where the bridge runs away or passes 400 °C)
  const cut = (ys: number[]) => {
    const n = ys.findIndex((y) => !Number.isFinite(y) || y > 400);
    return n < 0 ? ys.length : n;
  };
  const tjs = ev.map((x) => x.tj);
  let n = cut(tjs);
  if (n < 2) {
    // hot everywhere (e.g. a large supply current): show the finite part without the 400 °C cap
    const k = tjs.findIndex((y) => !Number.isFinite(y));
    n = k < 0 ? tjs.length : k;
  }
  const evO = xs.map((i) => evalAt(s, i, other).o.tj);
  const nO = cut(evO);
  const gLoss: GraphSpec = {
    id: 'loss',
    title: 'Loss breakdown vs motor current',
    x: { label: 'Motor current', unit: 'A' },
    y: [{ id: 'p', label: 'Power', unit: 'W' }],
    series: [
      { label: 'Total', x: xs.slice(0, n), y: ev.slice(0, n).map((x) => x.total), axis: 'p', width: 2.4 },
      { label: 'Conduction', x: xs.slice(0, n), y: ev.slice(0, n).map((x) => x.cond), axis: 'p', width: 1.4 },
      { label: 'Switching + dead time', x: xs.slice(0, n), y: ev.slice(0, n).map((x) => x.swLoss + x.dt), axis: 'p', width: 1.4 },
      { label: ic ? 'Quiescent' : 'Gate drive', x: xs.slice(0, n), y: ev.slice(0, n).map((x) => x.q + x.gate), axis: 'p', width: 1.2, dash: [4, 3] },
    ],
    vlines: [{ value: s.iM, label: `I_M ${si(s.iM, 'A', 3)}` }, ...(Number.isFinite(lim.i) && sv !== 'iM' ? [{ value: lim.i, label: 'T_J limit', color: '#8b1e1e', dash: [5, 4] }] : [])],
    markers: Number.isFinite(sumP) ? [{ x: s.iM, y: sumP, axis: 'p', label: si(sumP, 'W', 3) }] : [],
  };
  const gTj: GraphSpec = {
    id: 'tj',
    title: 'Junction temperature vs motor current',
    x: { label: 'Motor current', unit: 'A' },
    y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
    series: [
      { label: `${s.decay} decay`, x: xs.slice(0, n), y: tjs.slice(0, n), axis: 't', width: 2.4 },
      ...(nO >= 2 ? [{ label: `${other} decay`, x: xs.slice(0, nO), y: evO.slice(0, nO), axis: 't', width: 1.3, dash: [5, 4] }] : []),
    ],
    hlines: [{ value: s.tjMax, label: `limit ${s.tjMax} °C`, axis: 't', color: '#8b1e1e', dash: [5, 4] }],
    markers: Number.isFinite(o.tj) ? [{ x: s.iM, y: o.tj, axis: 't', label: fT(o.tj) }] : [],
  };

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: res,
    graphs: [gLoss, gTj],
    tables,
    warnings,
    notes,
    status: o.runaway ? { text: 'THERMAL RUNAWAY', tone: 'fail' } : o.tj > s.tjMax + 1e-9 ? { text: 'OVER T_J LIMIT', tone: 'fail' } : undefined,
    summary: `${ic ? (d?.label ?? 'Custom driver') : `Discrete bridge, ${s.part === 'custom' ? 'custom MOSFET' : s.part.split(' · ')[0]}`} · ${si(s.vs, 'V', 3)}, ${si(s.iM, 'A', 3)}, ${s.decay} decay at ${si(s.f, 'Hz', 3)}`,
    details: { o, d: e.d, dI: e.dI, iM: s.iM, thJA: s.thJA, iMax: lim.i, eff, other: eo.o.total },
  };
}

const ex = (p: Partial<MdpState>, drv?: string, part?: string): MdpState => {
  const s: MdpState = { ...defaults(), ...p };
  if (drv) applyDriver(s, drv);
  if (part) applyPart(s, part);
  return { ...s, ...p };
};

export const def: CalcDef<MdpState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Sign-magnitude PWM H-bridge: duty from the mean motor voltage (slow decay D = V_mot/V_M, fast decay D = (1 + V_mot/V_M)/2), small-signal ripple (V_M − V_mot)·D/(L·f) (Mohan, Undeland & Robbins ch. 7); per-switch conduction s·I_rms²·R_DS(on)(T_J), switching ½·V·I·(t_r + t_f)·f on the hard-switched devices, dead-time body-diode loss and quiescent V_M·I_VM (TI SLVA504A tables 2-1/2-2; DRV8874 data sheet SLVSF66A eq. 8–22), gate-charge switching for discrete MOSFETs (TI SLUA618A); T_J = T_A + θ_JA·P solved in closed form; maximum current and θ_JA by Brent root finding.',
  fields,
  defaults,
  solve: {
    default: 'tj',
    analysis: 'tj',
    options: [
      { key: 'tj', label: 'Junction temperature at this operating point (analysis)' },
      { key: 'iM', label: 'Largest motor current at the T_J limit' },
      { key: 'thJA', label: 'Largest θ_JA (board) for the T_J limit' },
    ],
  },
  compute,
  sync: (s) => syncBridge(s),
  examples: [
    { id: 'default', label: 'DRV8874, 24 V, 1.5 A at half speed: slow decay', state: defaults() },
    { id: 'drv8874-ds', label: 'DRV8874 data-sheet example: 24 V, 0.5 A, 85 °C ambient', state: ex({ iM: 0.5, vMot: 12, l: 0, iq: 4e-3, thJA: 35, ta: 85 }, 'drv8874') },
    { id: 'slva504a', label: 'TI SLVA504A example: 13.5 V, 1 A, 100 mΩ per FET (its 0.0425 W LDO load not modelled)', state: ex({ drv: 'custom', vs: 13.5, iM: 1, vMot: 6.75, l: 0, rHs: 0.1, rLs: 0.1, alphaPct: 0, tr: 1e-6, tf: 1e-6, tdt: 100e-9, vf: 1, iq: 10e-3, thJA: 36, ta: 25 }) },
    { id: 'fast', label: 'Same as default in fast decay: more ripple and switching', state: ex({ decay: 'fast' }) },
    { id: 'imax-8871', label: 'DRV8871 at 50 °C ambient: largest current for 150 °C', state: ex({ solveFor: 'iM', drv: 'drv8871', vs: 24, vMot: 18, l: 0.5e-3, ta: 50 }, 'drv8871') },
    { id: 'discrete-th', label: 'Discrete 60 V bridge, 24 V 10 A: θ_JA per FET for 125 °C', state: ex({ solveFor: 'thJA', build: 'discrete', tjMax: 125, vs: 24, iM: 10, vMot: 16, l: 200e-6, f: 20e3, ta: 50, tdt: 200e-9 }, undefined, 'CSD18540Q5B · 60 V · V_GS 10 V') },
  ],
};
