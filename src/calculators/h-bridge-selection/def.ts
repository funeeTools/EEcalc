/** H-bridge selection — calculator definition (inputs, solve-for, report). DOM-free. */

import { brent } from '@/core/calc/solve';
import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec, Tone } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { U_FREQ } from '@/core/unitsets';
import { si } from '@/core/units';
import { PARTS } from '../mosfet-dissipation/def';
import { type BridgeState, applyDriver, applyPart, bridgeDefaults, bridgeFields, bridgeIn, drvOf, syncBridge } from './bridge-fields';
import { type BridgeOut, DRIVERS, bridge, deadTimeVolts, stallCurrent } from './model';

export type HbSolve = 'tj' | 'iCont';
export type HbPath = 'fwd' | 'rev' | 'brake' | 'coast';

export interface HbState extends BridgeState {
  solveFor: HbSolve;
  vs: number;
  rise: number;
  rM: number;
  iCont: number;
  iLim: number;
  duty: number;
  f: number;
  fUnit: string;
  ta: number;
  derate: number;
  path: HbPath;
  tj: number;
}

export const defaults = (): HbState => ({
  ...bridgeDefaults(),
  solveFor: 'tj',
  vs: 12,
  rise: 20,
  rM: 4,
  iCont: 1,
  iLim: 0,
  duty: 80,
  f: 20e3,
  fUnit: 'kHz',
  ta: 40,
  derate: 80,
  path: 'fwd',
  tj: 25,
});

const WHY = {
  vs: 'The supply voltage is the bridge’s DC bus, from about 1 V for a tiny motor to 1 kV.',
  rM: 'The terminal resistance of the motor (winding plus brushes) sets the stall current V/R; a motor always has some resistance.',
  iCont: 'The continuous current is the rms motor current at the working load: the rated current of the motor, or what your load needs.',
  duty: 'The duty cycle is the share of each PWM period the supply is applied: 0 to 100 %.',
  derate: 'The voltage derating is the share of the MOSFET’s V_DS rating you allow the bus to reach: 100 % means no margin.',
};

const isDisc = (_s: any, r: any) => r.build === 'discrete';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Motor and supply',
    fields: [
      { kind: 'number', key: 'vs', symbol: 'V_M', label: 'Supply voltage', unit: 'V', min: 1, max: 1000, limitNote: WHY.vs, help: 'Nominal bridge supply (the motor’s rated voltage when it runs at full duty).' },
      { kind: 'number', key: 'rise', symbol: 'ΔV_bus', label: 'Bus rise', suffix: '%', min: 0, max: 200, help: 'How far the bus can rise above nominal: supply tolerance, charger voltage, and the motor pumping energy back when it brakes or is back-driven (the supply usually cannot sink current). The required voltage rating is V_M·(1 + ΔV_bus).' },
      { kind: 'number', key: 'rM', symbol: 'R_M', label: 'Motor resistance', unit: 'Ω', min: 1e-3, max: 1e4, limitNote: WHY.rM, help: 'Terminal resistance at 25 °C (data sheet, or measure across the terminals while turning the shaft slowly). At start-up the motor is still, so its back-EMF is zero and it draws the stall current.' },
      { kind: 'number', key: 'iCont', symbol: 'I_cont', label: 'Continuous current', unit: 'A', min: 0, max: 1000, limitNote: WHY.iCont, solvable: true, help: 'RMS motor current at the working load. When solved: the largest continuous current this bridge carries at its T_J limit.' },
      {
        kind: 'number', key: 'tj', symbol: 'T_J', label: 'Junction temperature', suffix: '°C', min: -55, max: 1e4, solvable: true,
        // always computed (the analysis result); its ◎ returns to the analysis from another solve
        solvedWhen: () => true, onSolve: (_s, root) => (root.solveFor = 'tj'),
        help: 'Computed junction temperature of the bridge (the hottest MOSFET for a discrete bridge).',
      },
      { kind: 'number', key: 'iLim', symbol: 'I_lim', label: 'Current limit', unit: 'A', min: 0, max: 1000, zeroHint: 'none', help: 'Current regulation set on the driver (ILIM / ITRIP chopping), or 0 for none. It caps the start-up and stall current the bridge must survive.' },
    ],
  },
  {
    kind: 'section',
    title: 'PWM',
    fields: [
      { kind: 'number', key: 'duty', symbol: 'D', label: 'Duty cycle', suffix: '%', min: 0, max: 100, limitNote: WHY.duty, help: 'Share of the period with the supply across the motor; the mean motor voltage is about D·V_M.' },
      { kind: 'number', key: 'f', symbol: 'f_PWM', label: 'PWM frequency', units: U_FREQ, unitKey: 'fUnit', min: 1, max: 1e6, help: 'Above about 20 kHz the PWM is inaudible; switching loss grows with f.' },
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient', suffix: '°C', min: -55, max: 200 },
      { kind: 'number', key: 'derate', symbol: 'k_V', label: 'V_DS use', suffix: '%', min: 10, max: 100, limitNote: WHY.derate, visible: isDisc, help: 'Share of the MOSFET V_DS rating the highest bus voltage may use; the rest is margin for ringing at the edges.' },
      {
        kind: 'select', key: 'path', label: 'Drawing shows',
        options: [{ value: 'fwd', label: 'Forward (HS-A + LS-B)' }, { value: 'rev', label: 'Reverse (HS-B + LS-A)' }, { value: 'brake', label: 'Brake (both low sides)' }, { value: 'coast', label: 'Coast (all off, diodes)' }],
        help: 'Which current path the drawing highlights. The losses are always for forward PWM with slow (brake) decay.',
      },
    ],
  },
  ...bridgeFields(),
];

const ID = 'motor/h-bridge-selection';
const NAME: Record<string, string> = { vs: 'Supply voltage', rise: 'Bus rise', rM: 'Motor resistance', iCont: 'Continuous current', iLim: 'Current limit', duty: 'Duty cycle', f: 'PWM frequency', ta: 'Ambient', derate: 'V_DS use' };
const fW = (v: number) => (Number.isFinite(v) ? si(v, 'W', 3) : '—');
const fT = (t: number) => (Number.isFinite(t) ? `${t.toFixed(1)} °C` : 'runaway');

export function compute(st: HbState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

interface Row {
  label: string;
  vOk: Tone;
  pkOk: Tone;
  cOk: Tone;
  fOk: Tone;
  tOk: Tone;
  out: BridgeOut | null;
}
const worst = (ts: Tone[]): Tone => (ts.includes('fail') ? 'fail' : ts.includes('warn') ? 'warn' : 'pass');

function run(st: HbState): CalcReport {
  for (const k of Object.keys(NAME)) {
    const v = (st as any)[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number.`]);
  }
  if (!(st.vs > 0)) throw new InputError('Supply voltage must be more than 0.', [WHY.vs]);
  if (!(st.rM > 0)) throw new InputError('Motor resistance must be more than 0.', [WHY.rM]);
  if (!(st.f > 0)) throw new InputError('PWM frequency must be more than 0.', ['The PWM frequency is how often the bridge switches; enter it from your controller, typically 20 kHz.']);
  if (st.duty < 0 || st.duty > 100) throw new InputError(`Duty cycle (${st.duty} %) must be from 0 to 100 %.`, [WHY.duty]);
  if (st.rise < 0 || st.iLim < 0) throw new InputError(`${st.rise < 0 ? 'Bus rise' : 'Current limit'} cannot be negative.`, ['Enter 0 for none.']);
  if (st.solveFor !== 'iCont' && !(st.iCont >= 0)) throw new InputError('Continuous current cannot be negative.', [WHY.iCont]);
  if (!(st.tjMax > st.ta)) return failReport(ID, `The T_J limit (${st.tjMax} °C) must be above the ambient (${st.ta} °C).`, ['Heat flows from the die to the air only when the die is hotter than the air, so the junction always sits above the ambient by θ_JA times the power.', 'To fix it, lower the ambient or enter the data-sheet junction limit (usually 150 °C).'], { solveFor: st.solveFor });

  const s: HbState = { ...st };
  const warnings: string[] = [];
  const notes: string[] = [];
  const d = drvOf(s);
  const ic = s.build === 'ic';
  const vBus = s.vs * (1 + s.rise / 100);
  const bjt = ic && d?.kind === 'bjt';
  const rPath = ic ? s.rHs + s.rLs : 2 * s.rds;
  const v0 = bjt ? s.v0 : 0;
  const iStall = stallCurrent(vBus, s.rM, bjt ? 'bjt' : 'mos', rPath, v0);
  const iStallNom = stallCurrent(s.vs, s.rM, bjt ? 'bjt' : 'mos', rPath, v0);
  const iPkReq = s.iLim > 0 ? Math.min(iStall, s.iLim) : iStall;
  const dd = s.duty / 100;
  const op = (i: number) => ({ vs: s.vs, i, dI: 0, d: dd, f: s.f, decay: 'slow' as const, ta: s.ta });
  if (!(iStallNom > 0)) return failReport(ID, `The supply voltage (${si(s.vs, 'V', 3)}) is below the bridge’s own drop (${si(v0, 'V', 3)}): no current can flow.`, ['A bipolar bridge loses a fixed saturation drop in its two transistors before any current reaches the motor.', 'To fix it, raise the supply or choose a MOSFET bridge, whose drop is only I·R_DS(on).'], { solveFor: s.solveFor });

  // ── solve: largest continuous current at the T_J limit. It is a maximum, not the inverse of the state's own
  // current, so the harness "roundtrip" flag for iCont from a forward state is expected (style guide §12.3).
  const tjAt = (i: number) => bridge(bridgeIn(s, op(i))).tj;
  if (s.solveFor === 'iCont') {
    const t0 = tjAt(0);
    if (!(t0 < s.tjMax))
      return failReport(ID, Number.isFinite(t0) ? `With no motor current the bridge already reaches ${fT(t0)}, above its T_J limit (${s.tjMax} °C).` : `With no motor current the bridge already runs away thermally, past its T_J limit (${s.tjMax} °C).`, ['The supply current of the driver and the switching losses heat the die even before the motor draws current.', 'To fix it, lower the ambient or the PWM frequency, or improve the board’s θ_JA.'], { solveFor: 'iCont' });
    if (tjAt(iStallNom) <= s.tjMax) {
      s.iCont = iStallNom;
      notes.push(`The bridge stays below its T_J limit even at the stall current, so the continuous current is limited by the motor (V/R = ${si(iStallNom, 'A', 3)}), not by temperature.`);
    } else s.iCont = brent((i) => tjAt(i) - s.tjMax, 0, iStallNom, 1e-12);
  } else if (s.iCont > iStallNom * (1 + 1e-9))
    return failReport(ID, `The continuous current (${si(s.iCont, 'A', 3)}) is more than the motor draws at stall (${si(iStallNom, 'A', 3)}).`, [
      'A stalled motor has no back-EMF, so its current is only limited by the resistance of the winding and the two conducting switches:',
      { eq: `I_stall = V_M / (R_M + R_HS+LS) = ${si(iStallNom, 'A', 3)}` },
      'A running motor always draws less. To fix it, check the motor resistance (Ω against mΩ) or enter the current at your working load.',
    ], { solveFor: s.solveFor });

  const bi = bridgeIn(s, op(s.iCont));
  notes.push(...bi.notes);
  const o = bridge(bi);
  if (o.runaway) warnings.push('Thermal runaway: the on-resistance rises with temperature faster than the heat can leave (θ_JA·α·P_cond ≥ 1), so there is no steady junction temperature. Lower the current, improve the board’s θ_JA, or use a bridge with lower on-resistance.');

  // ── checks for the selected bridge
  const vMotor = dd * s.vs;
  const pIn = s.vs * dd * s.iCont + o.q + o.gate;
  const eff = pIn > 0 ? Math.max(pIn - o.total, 0) / pIn : 0;
  const vDt = deadTimeVolts(s.vs, s.tdt, s.f, 'slow');
  // solved for the current, the junction sits at its limit by construction: that is the answer, not a warning
  const tjTone: Tone = s.solveFor === 'iCont' ? 'pass' : !(o.tj <= s.tjMax) ? 'fail' : o.tj > s.tjMax - 20 ? 'warn' : 'pass';
  if (o.tj > s.tjMax && !o.runaway) warnings.push(`Junction ${fT(o.tj)} is above the T_J limit (${s.tjMax} °C). Lower the current or the PWM frequency, add copper (lower θ_JA), or pick a bridge with lower on-resistance.`);
  if (d) {
    if (vBus > d.vmMax) warnings.push(`The bus can reach ${si(vBus, 'V', 3)}, above the ${d.label} operating maximum (${d.vmMax} V; absolute ${d.vAbs} V). Choose a higher-voltage driver or clamp the bus (TVS, brake resistor).`);
    if (s.vs < d.vmMin) warnings.push(`The supply (${si(s.vs, 'V', 3)}) is below the ${d.label} minimum (${d.vmMin} V): it stays in undervoltage lockout.`);
    if (iPkReq > d.iPeak) warnings.push(`Start-up and stall current ${si(iPkReq, 'A', 3)} exceeds the ${d.label} peak rating (${d.iPeak} A). Set a current limit below ${d.iPeak} A, or choose a larger driver.`);
    if (d.iOcp != null && iPkReq > d.iOcp) warnings.push(`Start-up current ${si(iPkReq, 'A', 3)} trips the overcurrent protection (from ${d.iOcp} A): the outputs shut off and retry instead of starting the motor. Set the current regulation below ${d.iOcp} A.`);
    if (d.iCont != null && s.iCont > d.iCont) warnings.push(`Continuous ${si(s.iCont, 'A', 3)} exceeds the ${d.label} rating (${d.iCont} A).`);
    if (d.fMax != null && s.f > d.fMax) warnings.push(`PWM ${si(s.f, 'Hz', 3)} is above the ${d.label} limit (${si(d.fMax, 'Hz', 3)}).`);
    if (d.kind === 'bjt') notes.push('L298: bipolar outputs with no internal diodes; add four fast-recovery (or Schottky) diodes from the outputs to the supply and ground.');
    else notes.push(`${d.label}: the high-side gates are driven from an internal charge pump, so 100 % duty is allowed.`);
  } else if (ic) notes.push('Custom driver: no ratings to check; the junction temperature is checked against the T_J limit.');
  if (!ic) {
    const need = vBus / (s.derate / 100);
    if (need > s.vdsMax) warnings.push(`MOSFET V_DS rating ${s.vdsMax} V is below the ${si(need, 'V', 3)} needed (bus ${si(vBus, 'V', 3)} at ${s.derate} % use). Choose a higher-voltage MOSFET.`);
    notes.push('N-channel high sides need a gate voltage above V_M: a bootstrap supply (refreshed each time the low side conducts, so not 100 % duty) or a charge-pump gate driver.');
    if (s.duty > 98) warnings.push(`Duty ${s.duty} %: a bootstrap high-side supply is not refreshed at (near) 100 % duty. Use a gate driver with a charge pump, or cap the duty.`);
    if (!PARTS[s.part] && s.part !== 'custom') notes.push('Unknown MOSFET preset; values as entered.');
  }
  // no mean motor voltage (0 % duty): nothing for the dead time to eat, and no percentage to show
  if (vMotor > 0 && s.tdt > 0 && vDt / vMotor > 0.05) warnings.push(`The dead time costs ${si(vDt, 'V', 3)} of the mean motor voltage (${((vDt / vMotor) * 100).toFixed(0)} %). Lower the PWM frequency or the dead time.`);
  if (s.duty < 100 && (1 - dd) / s.f < 2 * s.tdt) warnings.push('The off-time is shorter than two dead times: the driver cannot produce this duty. Lower the PWM frequency or the duty.');

  // ── preset comparison table
  const rows: Row[] = Object.entries(DRIVERS).map(([key, dr]) => {
    const ss: HbState = { ...s, build: 'ic', drv: key };
    applyDriver(ss, key);
    const rp = dr.kind === 'bjt' ? stallCurrent(vBus, s.rM, 'bjt', dr.rHs + dr.rLs, dr.v0) : stallCurrent(vBus, s.rM, 'mos', dr.rHs + dr.rLs, 0);
    const pk = s.iLim > 0 ? Math.min(rp, s.iLim) : rp;
    let out: BridgeOut | null = null;
    if (dr.thJA != null) out = bridge(bridgeIn(ss, op(s.iCont)));
    else out = bridge(bridgeIn({ ...ss, thJA: 1 }, op(s.iCont)));
    const tOk: Tone = dr.thJA == null ? 'warn' : !Number.isFinite(out.tj) || out.tj > dr.tjMax ? 'fail' : out.tj > dr.tjMax - 20 ? 'warn' : 'pass';
    return {
      label: dr.label,
      vOk: vBus > dr.vmMax || s.vs < dr.vmMin ? 'fail' : 'pass',
      pkOk: pk > dr.iPeak || (dr.iOcp != null && pk > dr.iOcp) ? 'fail' : pk > 0.8 * dr.iPeak ? 'warn' : 'pass',
      cOk: dr.iCont != null && s.iCont > dr.iCont ? 'fail' : 'pass',
      fOk: dr.fMax != null && s.f > dr.fMax ? 'fail' : 'pass',
      tOk,
      out: dr.thJA != null ? out : { ...out, tj: NaN },
    };
  });
  const keys = Object.keys(DRIVERS);
  const tbl: TableSpec = {
    id: 'drivers',
    title: 'Integrated drivers against this motor',
    columns: [
      { key: 'label', label: 'Driver', align: 'left' },
      { key: 'vm', label: 'V_M range' },
      { key: 'pk', label: 'Peak / OCP' },
      { key: 'cont', label: 'Continuous' },
      { key: 'p', label: 'Loss', unit: 'W' },
      { key: 'tj', label: 'T_J', unit: '°C' },
      { key: 'verdict', label: 'Verdict', align: 'left' },
    ],
    rows: rows.map((r, j) => ({ label: r.label, vm: `${DRIVERS[keys[j]].vmMin}–${DRIVERS[keys[j]].vmMax}`, pk: DRIVERS[keys[j]].iPeak, cont: DRIVERS[keys[j]].iCont, p: r.out && Number.isFinite(r.out.total) ? r.out.total : null, tj: Number.isFinite(r.out?.tj) ? r.out!.tj : null, verdict: worst([r.vOk, r.pkOk, r.cOk, r.fOk, r.tOk]) })),
    display: rows.map((r, j) => {
      const dr = DRIVERS[keys[j]];
      const why = [r.vOk === 'fail' ? 'voltage' : '', r.pkOk === 'fail' ? 'start-up current' : '', r.cOk === 'fail' ? 'continuous current' : '', r.fOk === 'fail' ? 'PWM frequency' : '', r.tOk === 'fail' ? 'too hot' : ''].filter(Boolean);
      const v = worst([r.vOk, r.pkOk, r.cOk, r.fOk, r.tOk]);
      return {
        label: dr.label,
        vm: `${dr.vmMin}–${dr.vmMax} V`,
        pk: `${dr.iPeak} A${dr.iOcp != null ? ` / ${dr.iOcp} A` : ''}`,
        cont: dr.iCont != null ? `${dr.iCont} A` : 'thermal',
        p: r.out && Number.isFinite(r.out.total) ? si(r.out.total, 'W', 3) : '—',
        tj: dr.thJA == null ? 'board' : !r.out || !Number.isFinite(r.out.tj) ? 'runaway' : r.out.tj > 300 ? '> 300 °C' : `${r.out.tj.toFixed(0)} °C`,
        verdict: v === 'fail' ? `fails: ${why.join(', ')}` : v === 'warn' ? (r.tOk === 'warn' && dr.thJA == null ? 'check θ_JA on your board' : 'marginal') : 'passes',
      };
    }),
    rowTones: rows.map((r) => worst([r.vOk, r.pkOk, r.cOk, r.fOk, r.tOk]) as 'pass' | 'warn' | 'fail'),
    note: `Bus ${si(vBus, 'V', 3)}; start-up/stall ${si(iPkReq, 'A', 3)}${s.iLim > 0 ? ' (current-limited)' : ''}; continuous ${si(s.iCont, 'A', 3)} at ${s.duty} % and ${si(s.f, 'Hz', 3)}, ${s.ta} °C ambient. Yellow: within 20 °C of T_J,max or above 80 % of the peak rating. T_J uses the data-sheet θ_JA (JEDEC board).`,
  };
  const tables: TableSpec[] = [tbl];
  if (!ic) {
    const pk = Object.keys(PARTS);
    const outs = pk.map((k) => {
      const ss: HbState = { ...s, part: k };
      applyPart(ss, k);
      return { o: bridge(bridgeIn(ss, op(s.iCont))), p: PARTS[k] };
    });
    const tone = (x: (typeof outs)[number]): Tone => (vBus / (s.derate / 100) > x.p.vdsMax || !(x.o.tj <= x.p.tjMax) ? 'fail' : x.o.tj > x.p.tjMax - 20 ? 'warn' : 'pass');
    tables.push({
      id: 'mosfets',
      title: 'MOSFET presets in this bridge',
      columns: [{ key: 'part', label: 'MOSFET', align: 'left' }, { key: 'vds', label: 'V_DS', unit: 'V' }, { key: 'p', label: 'Hottest FET', unit: 'W' }, { key: 'tj', label: 'T_J', unit: '°C' }],
      rows: outs.map((x, j) => ({ part: pk[j], vds: x.p.vdsMax, p: Number.isFinite(x.o.tj) ? Math.max(...x.o.sw.map((w) => w.total)) : null, tj: Number.isFinite(x.o.tj) ? x.o.tj : null })),
      display: outs.map((x, j) => ({ part: pk[j], vds: `${x.p.vdsMax} V`, p: Number.isFinite(x.o.tj) ? si(Math.max(...x.o.sw.map((w) => w.total)), 'W', 3) : '—', tj: x.o.tj > 300 ? '> 300 °C' : fT(x.o.tj) })),
      rowTones: outs.map((x) => tone(x) as 'pass' | 'warn' | 'fail'),
      note: `Needs V_DS ≥ ${si(vBus / (s.derate / 100), 'V', 3)}; T_J from each part’s data-sheet R_θJA (1 in² pad). Yellow: within 20 °C of T_J,max.`,
    });
  }
  tables.push({
    id: 'switches',
    title: 'Loss per switch (selected bridge)',
    columns: [{ key: 'name', label: 'Switch', align: 'left' }, { key: 'share', label: 'Conducts' }, { key: 'cond', label: 'Conduction', unit: 'W' }, { key: 'sw', label: 'Switching', unit: 'W' }, { key: 'dt', label: 'Dead time', unit: 'W' }, { key: 'total', label: 'Total', unit: 'W' }],
    rows: o.sw.map((w) => ({ name: w.name, share: w.share, cond: w.cond, sw: w.sw, dt: w.dt, total: w.total })),
    display: o.sw.map((w) => ({ name: w.name, share: `${(w.share * 100).toFixed(0)} %`, cond: fW(w.cond), sw: fW(w.sw), dt: fW(w.dt), total: fW(w.total) })),
    note: 'Forward PWM on leg A, slow decay through both low sides (LS-B stays on).',
  });

  // ── results
  const nPass = rows.filter((r) => worst([r.vOk, r.pkOk, r.cOk, r.fOk, r.tOk]) === 'pass').length;
  const res: ResultItem[] = [];
  const ssv = s.solveFor;
  if (ssv === 'iCont') res.push({ key: 'iCont', label: 'Max continuous current', symbol: 'I_cont', value: s.iCont, unit: 'A', display: si(s.iCont, 'A', 4), primary: true, solved: true, note: `at T_J ${s.tjMax} °C` });
  res.push({ key: 'tj', label: 'Junction temperature', symbol: 'T_J', value: o.tj, unit: '°C', display: fT(o.tj), primary: true, solved: true, tone: tjTone, note: `${ic ? d?.label ?? 'custom driver' : `hottest FET ${o.hottest}`} at ${si(s.iCont, 'A', 3)}` });
  res.push({ key: 'iPkReq', label: 'Start-up / stall current', symbol: 'I_pk', value: iPkReq, unit: 'A', display: si(iPkReq, 'A', 3), primary: true, note: s.iLim > 0 && iStall > s.iLim ? `limited from ${si(iStall, 'A', 3)}` : `V_bus/(R_M + R_on) at ${si(vBus, 'V', 3)}` });
  res.push({ key: 'vBus', label: 'Voltage rating needed', symbol: 'V_bus,max', value: vBus, unit: 'V', display: si(vBus, 'V', 3), primary: true, note: ic ? 'driver V_M max ≥ this' : `MOSFET V_DS ≥ ${si(vBus / (s.derate / 100), 'V', 3)}` });
  res.push({ key: 'nPass', label: 'Presets that pass', value: nPass, unit: '', display: `${nPass} of ${rows.length}`, group: 'Requirements' });
  res.push({ key: 'iStall', label: 'Stall current (no limit)', symbol: 'I_stall', value: iStall, unit: 'A', display: si(iStall, 'A', 3), group: 'Requirements' });
  res.push({ key: 'iStallNom', label: 'Stall at nominal supply', value: iStallNom, unit: 'A', display: si(iStallNom, 'A', 3), group: 'Requirements' });
  res.push({ key: 'vMotor', label: 'Mean motor voltage', symbol: 'V_mot', value: vMotor, unit: 'V', display: si(vMotor, 'V', 3), group: 'Requirements', note: 'D·V_M' });
  res.push({ key: 'vDt', label: 'Dead-time voltage loss', symbol: 'ΔV_dt', value: vDt, unit: 'V', display: si(vDt, 'V', 3), group: 'Requirements', note: 'V_M·t_dt·f' });
  if (!ic) res.push({ key: 'vdsNeed', label: 'MOSFET V_DS needed', value: vBus / (s.derate / 100), unit: 'V', display: si(vBus / (s.derate / 100), 'V', 3), group: 'Requirements' });
  res.push({ key: 'pCond', label: 'Conduction', symbol: 'P_cond', value: o.cond, unit: 'W', display: si(o.cond, 'W', 3), group: 'Losses' });
  res.push({ key: 'pSw', label: 'Switching', symbol: 'P_sw', value: o.swLoss, unit: 'W', display: si(o.swLoss, 'W', 3), group: 'Losses' });
  res.push({ key: 'pDt', label: 'Dead-time diode', symbol: 'P_dt', value: o.dt, unit: 'W', display: si(o.dt, 'W', 3), group: 'Losses' });
  if (ic) res.push({ key: 'pQ', label: 'Quiescent', symbol: 'P_q', value: o.q, unit: 'W', display: si(o.q, 'W', 3), group: 'Losses' });
  else res.push({ key: 'pGate', label: 'Gate drive (in driver)', symbol: 'P_G', value: o.gate, unit: 'W', display: si(o.gate, 'W', 3), group: 'Losses' });
  res.push({ key: 'pTot', label: 'Total bridge loss', symbol: 'P_tot', value: o.total, unit: 'W', display: si(o.total, 'W', 3), group: 'Losses' });
  res.push({ key: 'eff', label: 'Bridge efficiency', symbol: 'η', value: eff, unit: '', display: `${(eff * 100).toFixed(1)} %`, group: 'Losses' });
  // thermal runaway is an answer, not an error: show it, never write ∞ back
  for (const x of res) if (typeof x.value === 'number' && !Number.isFinite(x.value)) { x.value = null; x.display = 'runaway'; }
  const verdict = worst([tjTone, ...(d ? [rows[keys.indexOf(s.drv)]].flatMap((r) => [r.vOk, r.pkOk, r.cOk, r.fOk]) : []), ...(!ic && vBus / (s.derate / 100) > s.vdsMax ? (['fail'] as Tone[]) : [])]);

  // ── graph: T_J vs continuous current, every preset with a θ_JA and the selected bridge
  const xMax = Math.max(iStallNom, s.iCont * 1.2, 1e-6);
  const xs = Array.from({ length: 81 }, (_, j) => (xMax * j) / 80);
  const series: GraphSpec['series'] = [];
  const tjSel = xs.map((i) => bridge(bridgeIn(s, op(i))).tj);
  // keep the finite start of a curve (it ends where the bridge runs away or passes 400 °C)
  const clip = (ys: number[]) => {
    const n = ys.findIndex((y) => !Number.isFinite(y) || y > 400);
    return n < 0 ? ys.length : n;
  };
  let nSel = clip(tjSel);
  if (nSel < 2) {
    // hot everywhere (e.g. a very high bus): show the finite part without the 400 °C cap
    const k = tjSel.findIndex((y) => !Number.isFinite(y));
    nSel = k < 0 ? tjSel.length : k;
  }
  if (nSel >= 2) series.push({ label: ic ? (d?.label ?? 'Custom driver') : 'Selected MOSFETs (hottest)', x: xs.slice(0, nSel), y: tjSel.slice(0, nSel), width: 2.4 });
  if (ic)
    for (const [k, dr] of Object.entries(DRIVERS)) {
      if (k === s.drv || dr.thJA == null) continue;
      const ss: HbState = { ...s, build: 'ic', drv: k };
      applyDriver(ss, k);
      const ys = xs.map((i) => bridge(bridgeIn(ss, op(i))).tj);
      const n = Math.min(clip(ys), xs.findIndex((x) => x > dr.iPeak) < 0 ? xs.length : Math.max(xs.findIndex((x) => x > dr.iPeak), 2));
      if (n < 2) continue;
      series.push({ label: dr.label.replace(/ \(per bridge\)/, ''), x: xs.slice(0, n), y: ys.slice(0, n), width: 1.2, dash: [4, 3] });
    }
  const g: GraphSpec = {
    id: 'tj',
    title: 'Junction temperature vs continuous current',
    x: { label: 'Continuous motor current', unit: 'A' },
    y: [{ id: 't', label: 'Junction temperature', unit: '°C' }],
    series,
    hlines: [{ value: s.tjMax, label: `limit ${s.tjMax} °C`, axis: 't', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: iStallNom, label: 'stall', color: '#9a8f7a', dash: [3, 3] }],
    markers: Number.isFinite(o.tj) ? [{ x: s.iCont, y: o.tj, axis: 't', label: fT(o.tj) }] : [],
  };

  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: res,
    graphs: [g],
    tables,
    warnings,
    notes,
    status: verdict === 'fail' ? { text: 'FAILS', tone: 'fail' } : verdict === 'warn' ? { text: 'MARGINAL', tone: 'warn' } : { text: 'PASSES', tone: 'pass' },
    summary: `${ic ? (d?.label ?? 'Custom driver') : `Discrete bridge, ${s.part === 'custom' ? 'custom MOSFET' : s.part.split(' · ')[0]}`} · ${si(s.vs, 'V', 3)} motor, R_M ${si(s.rM, 'Ω', 3)} · ${nPass} of ${rows.length} driver presets pass`,
    details: { o, vBus, iStall, iStallNom, iPkReq, iCont: s.iCont, rPath, eff, vDt, tj: o.tj },
  };
}

export const def: CalcDef<HbState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Stall/start-up current V_bus/(R_M + R_HS+LS); conduction I²·R_DS(on)(T_J) in the two conducting switches with a linear tempco, switching ½·V·I·(t_r + t_f)·f from the output edge times (TI DRV8874 data sheet SLVSF66A §8.2.1.2.2; Mohan, Undeland & Robbins, Power Electronics, eq. 2-6) or from the gate charges for discrete MOSFETs (Balogh, TI SLUA618A, via the MOSFET dissipation model), dead-time body-diode loss, quiescent V_M·I_VM; T_J = T_A + θ_JA·P solved in closed form; pass/fail against data-sheet ratings of TI DRV8833/8871/8874 and ST L298/VNH5019A-E.',
  fields,
  defaults,
  solve: {
    default: 'tj',
    analysis: 'tj',
    options: [
      { key: 'tj', label: 'Check a bridge for this motor (analysis)' },
      { key: 'iCont', label: 'Largest continuous current at the T_J limit' },
    ],
  },
  compute,
  sync: (s) => syncBridge(s),
  examples: [
    { id: 'default', label: '12 V, 4 Ω motor at 1 A on a DRV8874: check', state: defaults() },
    { id: 'l298', label: 'Same motor on an L298: bipolar drop, external diodes', state: (() => { const s = { ...defaults(), drv: 'l298' }; applyDriver(s, 'l298'); return s; })() },
    { id: 'drv8871-limit', label: '24 V, 2 Ω motor on a DRV8871 with a 3 A current limit', state: (() => { const s = { ...defaults(), drv: 'drv8871', vs: 24, rM: 2, iCont: 1.5, iLim: 3, rise: 20 }; applyDriver(s, 'drv8871'); return s; })() },
    { id: 'discrete-24v', label: '24 V robot joint, 0.5 Ω, 6 A: discrete 60 V MOSFETs', state: (() => { const s: HbState = { ...defaults(), build: 'discrete', vs: 24, rM: 0.5, iCont: 6, iLim: 20, rise: 25, f: 25e3, duty: 90 }; applyPart(s, 'CSD18540Q5B · 60 V · V_GS 10 V'); return s; })() },
    { id: 'imax-8874', label: 'DRV8874: largest continuous current at 150 °C', state: { ...defaults(), solveFor: 'iCont', rM: 2, iLim: 5.5, duty: 100 } },
  ],
};
