/** Charge Pump Voltage — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { invert } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { combine, counts, openCircuit, pump, rFSL, rSSL, type PumpParams, type Topology } from './model';

export const ID = 'power/charge-pump-voltage';

export type CpSolve = 'vout' | 'cfly' | 'cout' | 'iout' | 'f';

export interface CpState {
  solveFor: CpSolve;
  topo: Topology;
  /** flying caps (series-parallel) or stages (Dickson) */
  n: number;
  sw: 'switch' | 'diode';
  vin: number;
  vout: number;
  iout: number;
  ioutUnit: string;
  f: number;
  fUnit: string;
  cfly: number;
  cflyUnit: string;
  cout: number;
  coutUnit: string;
  ripple: number;
  rippleUnit: string;
  rsw: number;
  rswUnit: string;
  esrFly: number;
  esrFlyUnit: string;
  esrOut: number;
  esrOutUnit: string;
  cs: number;
  csUnit: string;
  vd: number;
  iq: number;
  iqUnit: string;
}

export const defaults = (): CpState => ({
  solveFor: 'vout',
  topo: 'inv',
  n: 1,
  sw: 'switch',
  vin: 5,
  vout: -4.8468,
  iout: 20e-3,
  ioutUnit: 'mA',
  f: 100e3,
  fUnit: 'kHz',
  cfly: 10e-6,
  cflyUnit: 'µF',
  cout: 10e-6,
  coutUnit: 'µF',
  ripple: 10.4e-3,
  rippleUnit: 'mV',
  rsw: 0.8,
  rswUnit: 'Ω',
  esrFly: 10e-3,
  esrFlyUnit: 'mΩ',
  esrOut: 10e-3,
  esrOutUnit: 'mΩ',
  cs: 0,
  csUnit: 'pF',
  vd: 0.3,
  iq: 0,
  iqUnit: 'µA',
});

const U_A: Record<string, number> = { mA: 1e-3, 'µA': 1e-6, A: 1, nA: 1e-9 };
const U_F: Record<string, number> = { kHz: 1e3, MHz: 1e6, Hz: 1, GHz: 1e9 };
const U_C: Record<string, number> = { 'µF': 1e-6, nF: 1e-9, pF: 1e-12, mF: 1e-3, F: 1, fF: 1e-15 };
const U_V: Record<string, number> = { mV: 1e-3, V: 1, 'µV': 1e-6, nV: 1e-9, pV: 1e-12, fV: 1e-15, kV: 1e3, MV: 1e6, GV: 1e9 };
const U_R: Record<string, number> = { 'Ω': 1, 'mΩ': 1e-3, 'kΩ': 1e3, 'µΩ': 1e-6 };

const LIM = { c: [1e-15, 1] as const, f: [1, 1e9] as const, i: [0, 100] as const };
const TOPO: Record<Topology, string> = { inv: 'Inverter (−1)', sp: 'Series-parallel (× n + 1)', dickson: 'Dickson (× N + 1)' };
const toAnalysis = (_v: unknown, _s: unknown, root: Record<string, any>) => (root.solveFor = 'vout');

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Topology',
    fields: [
      {
        kind: 'select', key: 'topo', label: 'Charge pump',
        options: Object.entries(TOPO).map(([value, label]) => ({ value, label })),
        apply: (v, _s, root) => {
          root.solveFor = 'vout';
          if (v === 'sp' && !(root.n >= 1 && root.n <= 6)) root.n = 1;
        },
        help: 'Inverter: one flying cap, −V_in (ICL7660, LM2662 class). Series-parallel: n flying caps charged in parallel, stacked in series on V_in: n = 1 is the voltage doubler, n = 2 the tripler. Dickson: N stages of cap + switch/diode driven by two antiphase clocks, ×(N + 1).',
      },
      { kind: 'number', key: 'n', symbol: 'n', label: 'Flying caps / stages', integer: true, visible: (s) => s.topo !== 'inv', min: 1, max: 12, limitNote: 'A pump needs at least one flying capacitor; this page draws and models up to 12.', help: 'Series-parallel: number of flying caps n (output × n + 1). Dickson: number of stages N (output × N + 1).' },
      { kind: 'select', key: 'sw', label: 'Dickson switches', visible: (s) => s.topo === 'dickson', options: [{ value: 'switch', label: 'MOSFET switches' }, { value: 'diode', label: 'Diodes' }], apply: toAnalysis },
      { kind: 'number', key: 'vd', symbol: 'V_d', label: 'Diode drop', unit: 'V', visible: (s) => s.topo === 'dickson' && s.sw === 'diode', min: 0, max: 5, limitNote: 'A diode’s forward drop is between 0 and a few volts.', help: 'Forward voltage of each diode at the load current (Schottky ≈ 0.2–0.4 V, silicon ≈ 0.6–0.8 V). N + 1 diodes are in the path.' },
    ],
  },
  {
    kind: 'section',
    title: 'Operating point',
    note: 'Click ◎ to choose the unknown.',
    fields: [
      { kind: 'number', key: 'vin', symbol: 'V_in', label: 'Input voltage', unit: 'V', min: 1e-3, max: 1e4, limitNote: 'The input voltage must be more than 0; this page goes up to 10 kV.' },
      {
        kind: 'number', key: 'vout', symbol: 'V_out', label: 'Output voltage', unit: 'V', solvable: true, min: -1e6, max: 1e6, digits: 6,
        solvedWhen: (_s, root) => root.solveFor === 'vout' || root.solveFor === 'cout',
        onSolve: (_s, root) => (root.solveFor = 'vout'),
        onUnsolve: (_s, root) => (root.solveFor = 'cfly'),
        limitNote: 'This page covers outputs up to ±1 MV.',
        help: 'Loaded output (negative for the inverter). Click ◎ on it to make it a target: the flying capacitance is then solved (or ◎ I_out / f for those).',
      },
      { kind: 'number', key: 'iout', symbol: 'I_out', label: 'Load current', units: U_A, unitKey: 'ioutUnit', solvable: true, min: LIM.i[0], max: LIM.i[1], onUnsolve: (_s, root) => (root.solveFor = 'vout'), limitNote: 'A load current cannot be negative; this page goes up to 100 A.', help: 'DC load current. ◎ solves the largest load current that keeps the output at the target.' },
      { kind: 'number', key: 'f', symbol: 'f_sw', label: 'Switching frequency', units: U_F, unitKey: 'fUnit', unitFamily: 'none', solvable: true, min: LIM.f[0], max: LIM.f[1], onUnsolve: (_s, root) => (root.solveFor = 'vout'), limitNote: 'The pump frequency must be between 1 Hz and 1 GHz.', help: 'One full charge + transfer cycle (50 % duty). Some datasheets quote an oscillator at twice the pump frequency (ICL7660: f_pump = f_osc/2).' },
    ],
  },
  {
    kind: 'section',
    title: 'Capacitors',
    fields: [
      { kind: 'number', key: 'cfly', symbol: 'C_fly', label: 'Flying capacitor', units: U_C, unitKey: 'cflyUnit', solvable: true, min: LIM.c[0], max: LIM.c[1], onUnsolve: (_s, root) => (root.solveFor = 'vout'), limitNote: 'The flying capacitor must be more than 0; this page goes up to 1 F.', help: 'Each flying (pump) capacitor. Use its value at the working voltage: X5R/X7R ceramics lose much of their capacitance under DC bias.' },
      { kind: 'number', key: 'cout', symbol: 'C_out', label: 'Output capacitor', units: U_C, unitKey: 'coutUnit', solvable: true, min: LIM.c[0], max: LIM.c[1], onUnsolve: (_s, root) => (root.solveFor = 'vout'), limitNote: 'The output capacitor must be more than 0; this page goes up to 1 F.' },
      {
        kind: 'number', key: 'ripple', symbol: 'ΔV_pp', label: 'Output ripple', units: U_V, unitKey: 'rippleUnit', solvable: true, min: 0, max: 1e15,
        solvedWhen: (_s, root) => root.solveFor !== 'cout',
        onSolve: (_s, root) => (root.solveFor = 'vout'),
        onUnsolve: (_s, root) => (root.solveFor = 'cout'),
        limitNote: 'Ripple is a peak-to-peak voltage, so it cannot be negative.',
        help: 'Peak-to-peak output ripple. Click ◎ to make it a target and solve the output capacitor.',
      },
      { kind: 'number', key: 'cs', symbol: 'C_s', label: 'Stray per node', units: U_C, unitKey: 'csUnit', visible: (s) => s.topo === 'dickson', min: 0, max: 1, limitNote: 'Stray capacitance cannot be negative.', help: 'Dickson only: parasitic capacitance from each pump node to ground (bottom-plate and diode/switch capacitance). 0 for discrete parts; often 5–20 % of C on a chip.' },
    ],
  },
  {
    kind: 'section',
    title: 'Losses',
    fields: [
      { kind: 'number', key: 'rsw', symbol: 'R_on', label: 'Switch resistance', units: U_R, unitKey: 'rswUnit', min: 0, max: 1e5, limitNote: 'A resistance cannot be negative.', help: 'On-resistance of each switch (or the dynamic resistance of each diode). An IC datasheet often gives the total output resistance instead: choose R_on so R_FSL matches it at high frequency.' },
      { kind: 'number', key: 'esrFly', symbol: 'ESR_fly', label: 'Flying cap ESR', units: U_R, unitKey: 'esrFlyUnit', min: 0, max: 100, limitNote: 'A resistance cannot be negative.' },
      { kind: 'number', key: 'esrOut', symbol: 'ESR_out', label: 'Output cap ESR', units: U_R, unitKey: 'esrOutUnit', min: 0, max: 100, limitNote: 'A resistance cannot be negative.' },
      { kind: 'number', key: 'iq', symbol: 'I_q', label: 'Quiescent current', units: U_A, unitKey: 'iqUnit', min: 0, max: 1, limitNote: 'A current cannot be negative.', help: 'Supply current of the oscillator and drivers with no load (datasheet).' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fR = (v: number, d = 4) => si(v, 'Ω', d);
const pc = (x: number, d = 2) => `${(x * 100).toFixed(d)} %`;

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 5, 10µ or 100k.`]);
  return v;
}

export function compute(st: CpState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: CpState): CalcReport {
  const s: CpState = { ...st };
  const sol = s.solveFor;
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: sol });
  const n = s.topo === 'inv' ? 1 : num('Flying caps / stages', s.n);
  if (!(Number.isInteger(n) && n >= 1)) throw new InputError('Flying caps / stages must be a whole number of at least 1.', ['A charge pump needs at least one flying capacitor to move charge.', 'Enter 1 for a doubler, 2 for a tripler, or the number of Dickson stages.']);
  const p: PumpParams = {
    topo: s.topo,
    n,
    vin: num('Input voltage', s.vin),
    iout: sol === 'iout' ? 0 : num('Load current', s.iout),
    f: sol === 'f' ? 1 : num('Switching frequency', s.f),
    cfly: sol === 'cfly' ? 1 : num('Flying capacitor', s.cfly),
    cout: sol === 'cout' ? 1 : num('Output capacitor', s.cout),
    rsw: num('Switch resistance', s.rsw),
    esrFly: num('Flying cap ESR', s.esrFly),
    esrOut: num('Output cap ESR', s.esrOut),
    cs: s.topo === 'dickson' ? num('Stray per node', s.cs) : 0,
    vd: s.topo === 'dickson' && s.sw === 'diode' ? num('Diode drop', s.vd) : 0,
    iq: num('Quiescent current', s.iq),
  };
  if (!(p.vin > 0)) throw new InputError('Input voltage must be more than 0.', ['A charge pump moves charge from the input supply; with no input there is no output.', 'Enter the supply voltage.']);
  for (const [k, name] of [['f', 'Switching frequency'], ['cfly', 'Flying capacitor'], ['cout', 'Output capacitor']] as const)
    if (!(p[k] > 0)) throw new InputError(`${name} must be more than 0.`, [`The ${name.toLowerCase()} sets how much charge moves each cycle; zero would mean no output at all.`, 'Enter the value from the design or the datasheet.']);
  if (p.iout < 0 || p.rsw < 0 || p.esrFly < 0 || p.esrOut < 0 || p.cs < 0 || p.vd < 0 || p.iq < 0) throw new InputError('Currents, resistances and stray capacitance cannot be negative.', ['Load current, switch and capacitor resistances, stray capacitance, diode drop and quiescent current are all magnitudes of real losses or loads.', 'Enter 0 or a positive value.']);
  const cnt = counts(p.topo, n);
  const voc = openCircuit(p);
  const vocMag = Math.abs(voc);
  if (p.topo === 'dickson' && voc <= 0)
    return fail(`The diode drops (${fV(p.vd)} each) are larger than the voltage each stage adds (${fV((p.vin * p.cfly) / (p.cfly + p.cs), 3)}).`, [
      'Each Dickson stage lifts the voltage by the clock amplitude (reduced by the stray capacitance) minus one diode drop, and the input diode costs one more drop:',
      { eq: 'V_oc = V_in − V_d + N × (V_in × C/(C + C_s) − V_d)' },
      'With these values the open-circuit output is not even positive. Use Schottky diodes or MOSFET switches, a higher input voltage, or reduce the stray capacitance.',
    ]);

  // ── solves
  const sgn = Math.sign(voc) || 1;
  const target = () => {
    const t = num('Output voltage', s.vout);
    if (s.topo === 'inv' && t >= 0)
      throw new InputError(`An inverting charge pump gives a negative output; the target (${fV(t)}) is not.`, ['The inverter flips its flying capacitor across the output, so the output is below ground: about −V_in with no load.', `Enter the target as a negative voltage, for example ${fV(-0.95 * p.vin, 3)}.`]);
    if (s.topo !== 'inv' && t <= 0) throw new InputError(`This pump gives a positive output; the target (${fV(t)}) is not.`, ['Series-parallel and Dickson pumps stack the flying capacitors on top of the input, so the output is above the input.', 'Enter a positive target, or choose the inverter for a negative rail.']);
    // A target equal to V_oc is a real answer when solving the load current (I_out = 0), not an error.
    const atVoc = sol === 'iout' && Math.abs(Math.abs(t) - vocMag) <= 1e-12 * vocMag;
    if (Math.abs(t) >= vocMag * (1 - 1e-12) && !atVoc)
      throw new InputError(`The output target (${fV(t)}) is at or beyond the open-circuit output (${fV(voc)}).`, [
        `${s.topo === 'inv' ? 'An inverter gives at most −1 ×' : `This pump gives at most ${cnt.m} ×`} the input voltage with no load${p.vd > 0 || p.cs > 0 ? ', less the diode drops and stray losses' : ''}; under load the output only falls from there:`,
        { eq: 'V_out = V_oc − I_out × R_out' },
        `So no capacitor, frequency or load current gets past ${fV(voc)}. Ask for less or raise the input voltage${s.topo === 'inv' ? '.' : `, or add ${s.topo === 'sp' ? 'a flying capacitor' : 'a stage'}.`}`,
      ], 'NO SOLUTION');
    if (atVoc) return vocMag;
    return Math.abs(t);
  };
  const fsl = rFSL(p).total;
  if (sol === 'cfly' || sol === 'f') {
    const vt = target();
    if (!(p.iout > 0))
      return fail(`With no load current the output stays at ${fV(voc)}, so no ${sol === 'cfly' ? 'capacitor' : 'frequency'} is needed for the target.`, ['The drop below the open-circuit voltage is the load current times the output resistance, so with no load there is no drop to design for.', 'Enter the load current the pump must supply.']);
    const rNeed = (vocMag - vt) / p.iout;
    if (rNeed <= fsl * (1 + 1e-12))
      return fail(`The switch and capacitor resistance alone (${fR(fsl, 3)}) is more than the ${fR(rNeed, 3)} output resistance this target allows at ${si(p.iout, 'A', 3)}.`, [
        'The output resistance has two parts: charge sharing, which falls as the capacitance and frequency rise, and the conduction loss of the switches and ESR (the fast-switching limit), which does not:',
        { eq: `R_out = √(R_SSL² + R_FSL²) > R_FSL = 2·${cnt.nS}·R_on + 4·${cnt.nC}·ESR = ${fR(fsl, 3)}` },
        `The target needs R_out ≤ ${fR(rNeed, 3)}, below that floor. Use switches with lower on-resistance (or a pump IC with lower output resistance), parallel two pumps, lower the load current below ${si((vocMag - vt) / fsl, 'A', 3)}, or accept a lower output.`,
      ]);
    const sslNeed = Math.sqrt(rNeed * rNeed - fsl * fsl);
    if (sol === 'f') {
      p.f = cnt.nC / ((p.cfly + p.cs) * sslNeed);
    } else {
      // C/(C + C_s) also sets V_oc for a Dickson pump with strays: invert the full model.
      const g = (c: number) => sgn * pump({ ...p, cfly: c }).vout;
      const inv = invert(g, vt, { lo: LIM.c[0], hi: LIM.c[1], log: true, samples: 300, rtol: 1e-13 });
      if (!inv.ok) {
        const vBest = g(LIM.c[1]);
        return fail(`Even a ${si(LIM.c[1], 'F', 3)} flying capacitor gives only ${fV(sgn * vBest)}, short of the target.`, ['The stray capacitance and diode drops limit the output however large the flying capacitor is.', 'Lower the target, use switches instead of diodes, or add a stage.']);
      }
      p.cfly = inv.roots[inv.roots.length - 1];
    }
  } else if (sol === 'iout') {
    const vt = target();
    const rout = combine(rSSL(p), fsl);
    p.iout = Math.max(0, (vocMag - vt) / rout);
  } else if (sol === 'cout') {
    const dv = num('Output ripple', s.ripple);
    if (!(dv > 0)) throw new InputError('Target ripple must be more than 0.', ['Some ripple is always left: the output capacitor alone feeds the load for half of each period.', 'Enter the largest ripple you can accept.']);
    if (!(p.iout > 0)) return fail('With no load current there is no ripple, so any output capacitor meets the target.', ['The ripple comes from the load discharging the output capacitor between transfers, so with no load there is none.', 'Enter the load current the pump must supply.']);
    const esrPart = 2 * p.iout * p.esrOut;
    if (esrPart >= dv)
      return fail(`The output capacitor’s ESR alone (${fR(p.esrOut, 3)}) gives more ripple (${si(esrPart, 'V', 3)}) than the target (${si(dv, 'V', 3)}).`, [
        'The output capacitor current steps between charging and discharging each half period, so its ESR adds a step of about twice the load current times the ESR, whatever the capacitance:',
        { eq: 'ΔV_pp ≈ I_out/(2 f C_out) + 2 × I_out × ESR_out' },
        `Use a capacitor with ESR below ${fR(dv / (2 * p.iout), 3)} (ceramic, or several in parallel), or accept more ripple.`,
      ]);
    p.cout = p.iout / (2 * p.f * (dv - esrPart));
  }
  const pm = pump(p);

  // ── report
  const report: CalcReport = { ...emptyReport(ID), solveFor: sol };
  const { warnings, notes } = report;
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (sol === 'cfly') primary.push(it('cfly', 'Flying capacitor', p.cfly, 'F', si(p.cfly, 'F', 4), { symbol: 'C_fly', solved: true, primary: true, note: `for ${fV(pm.vout)} at ${si(p.iout, 'A', 3)}` }));
  if (sol === 'f') primary.push(it('f', 'Switching frequency', p.f, 'Hz', si(p.f, 'Hz', 4), { symbol: 'f_sw', solved: true, primary: true, note: 'minimum for the target' }));
  if (sol === 'iout') primary.push(it('iout', 'Maximum load current', p.iout, 'A', si(p.iout, 'A', 4), { symbol: 'I_out', solved: true, primary: true, note: `keeps ${fV(pm.vout)}` }));
  if (sol === 'cout') primary.push(it('cout', 'Output capacitor', p.cout, 'F', si(p.cout, 'F', 4), { symbol: 'C_out', solved: true, primary: true, note: `for ${si(pm.ripple, 'V', 3)} p-p` }));
  primary.push(it('vout', 'Output voltage', pm.vout, 'V', fV(pm.vout, 5), { symbol: 'V_out', solved: sol === 'vout' || sol === 'cout', primary: true, note: `${fV(voc, 4)} open circuit` }));
  primary.push(it('rout', 'Output resistance', pm.rout, 'Ω', fR(pm.rout), { symbol: 'R_out', primary: true, note: pm.rssl > 2 * pm.rfsl ? 'charge-sharing limited' : pm.rfsl > 2 * pm.rssl ? 'switch-resistance limited' : 'near the corner' }));
  primary.push(it('ripple', 'Output ripple', pm.ripple, 'V', `${si(pm.ripple, 'V', 4)} p-p`, { symbol: 'ΔV_pp', solved: sol !== 'cout', primary: true }));
  primary.push(it('eff', 'Efficiency', pm.eff, '', pm.eff == null ? '—' : pc(pm.eff), { symbol: 'η', primary: true, note: `${si(pm.pout, 'W', 3)} out` }));

  const rest: ResultItem[] = [
    it('voc', 'Open-circuit output', voc, 'V', fV(voc, 5), { symbol: 'V_oc', group: 'Output', note: cnt.m === -1 ? '−V_in' : `${cnt.m} × V_in${p.vd > 0 || p.cs > 0 ? ' less drops' : ''}` }),
    it('drop', 'Drop under load', vocMag - Math.abs(pm.vout), 'V', fV(vocMag - Math.abs(pm.vout), 4), { symbol: 'I·R_out', group: 'Output' }),
    it('rssl', 'Charge-sharing R (SSL)', pm.rssl, 'Ω', fR(pm.rssl), { symbol: 'R_SSL', group: 'Output resistance', note: `${cnt.nC}/(C·f)` }),
    it('rfsl', 'Conduction R (FSL)', pm.rfsl, 'Ω', fR(pm.rfsl), { symbol: 'R_FSL', group: 'Output resistance', note: `2·${cnt.nS}·R_on + 4·${cnt.nC}·ESR` }),
    it('rsum', 'Datasheet sum', pm.rssl + pm.rfsl, 'Ω', fR(pm.rssl + pm.rfsl), { symbol: 'R_SSL + R_FSL', group: 'Output resistance', note: 'conservative upper bound' }),
    it('fCorner', 'Corner frequency', cnt.nC / ((p.cfly + p.cs) * Math.max(pm.rfsl, 1e-300)), 'Hz', pm.rfsl > 0 ? si(cnt.nC / ((p.cfly + p.cs) * pm.rfsl), 'Hz', 3) : '— (no resistance)', { symbol: 'f_c', group: 'Output resistance', note: 'R_SSL = R_FSL; little gain above it' }),
    it('iin', 'Input current', pm.iin, 'A', si(pm.iin, 'A', 4), { symbol: 'I_in', group: 'Power', note: `${Math.abs(cnt.m)} × I_out + I_q` }),
    it('pin', 'Input power', pm.pin, 'W', si(pm.pin, 'W', 4), { symbol: 'P_in', group: 'Power' }),
    it('pRout', 'Loss in R_out', pm.pRout, 'W', si(pm.pRout, 'W', 3), { symbol: 'I²R_out', group: 'Power', note: 'charge sharing + switches + ESR' }),
  ];
  if (pm.pDiode > 0) rest.push(it('pDiode', 'Diode loss', pm.pDiode, 'W', si(pm.pDiode, 'W', 3), { symbol: 'P_D', group: 'Power', note: `${n + 1} × V_d × I_out` }));
  if (pm.pStray > 0) rest.push(it('pStray', 'Stray drive loss', pm.pStray, 'W', si(pm.pStray, 'W', 3), { symbol: 'P_Cs', group: 'Power', note: 'N·C_s·V_in²·f' }));
  if (pm.pQ > 0) rest.push(it('pQ', 'Quiescent loss', pm.pQ, 'W', si(pm.pQ, 'W', 3), { symbol: 'V_in·I_q', group: 'Power' }));
  const vFly = s.topo === 'dickson' ? n * p.vin : p.vin;
  rest.push(
    it('vcfly', 'Flying cap voltage', vFly, 'V', fV(vFly, 3), { symbol: 'V_C,fly', group: 'Ratings', note: s.topo === 'dickson' ? `stage k sees ≈ k·V_in; last ${fV(vFly, 3)}` : 'each' }),
    it('vcout', 'Output cap voltage', Math.abs(voc), 'V', fV(Math.abs(voc), 3), { symbol: 'V_C,out', group: 'Ratings', note: 'open circuit' }),
    it('isw', 'Switch RMS current', Math.SQRT2 * p.iout, 'A', si(Math.SQRT2 * p.iout, 'A', 3), { symbol: 'I_sw,rms', group: 'Ratings', note: '≈ √2·I_out (2·I_out for half a period)' }),
    it('counts', 'Parts', `${cnt.nC} C_fly, ${cnt.nS} ${s.topo === 'dickson' && s.sw === 'diode' ? 'diodes' : 'switches'}`, '', `${cnt.nC} flying, ${cnt.nS} ${s.topo === 'dickson' && s.sw === 'diode' ? 'diodes' : 'switches'}`, { group: 'Ratings' }),
  );
  if (sol !== 'cfly') rest.push(it('cflyOut', 'Flying capacitor', p.cfly, 'F', si(p.cfly, 'F', 4), { symbol: 'C_fly', group: 'Parts' }));
  if (sol !== 'cout') rest.push(it('coutOut', 'Output capacitor', p.cout, 'F', si(p.cout, 'F', 4), { symbol: 'C_out', group: 'Parts' }));

  // warnings
  const relDrop = vocMag > 0 ? (vocMag - Math.abs(pm.vout)) / vocMag : 0;
  if (pm.vout * sgn <= 0)
    return fail(`The load current (${si(p.iout, 'A', 3)}) is more than this pump can deliver: the output resistance (${fR(pm.rout, 3)}) drops the whole open-circuit voltage.`, [
      'Under load a charge pump behaves like its open-circuit voltage behind an output resistance:',
      { eq: `V_out = V_oc − I_out × R_out = ${fV(voc, 3)} − ${si(p.iout, 'A', 3)} × ${fR(pm.rout, 3)}` },
      `That leaves nothing at the output. The pump can deliver at most about ${si(vocMag / pm.rout, 'A', 3)} into a short; lower the load, raise C_fly or the frequency (if charge-sharing limited), or use lower-resistance switches.`,
    ]);
  if (relDrop > 0.2) warnings.push(`The output sags ${pc(relDrop, 1)} below the open-circuit value. ${pm.rssl > pm.rfsl ? 'R_SSL dominates: raise the flying capacitance or the switching frequency.' : 'R_FSL dominates: more capacitance or frequency barely helps; use lower-resistance switches or parallel pumps.'}`);
  if (pm.rfsl > 0 && pm.rssl < 0.2 * pm.rfsl) notes.push(`Deep in the fast-switching limit: f_sw is ${(p.f / (cnt.nC / ((p.cfly + p.cs) * pm.rfsl))).toPrecision(3)}× the corner. A lower frequency would save switching (gate-drive) loss with little change in R_out.`);
  if (pm.ripple > Math.abs(pm.vout)) warnings.push(`The ripple formula gives more than the whole output voltage: C_out is far too small for this load and the linear ripple estimate no longer applies. Raise C_out.`);
  else if (pm.ripple > 0.05 * Math.abs(pm.vout)) warnings.push(`Ripple is ${pc(pm.ripple / Math.abs(pm.vout), 1)} of the output. Raise C_out (ripple ∝ 1/C_out) or follow the pump with an LC or LDO stage.`);
  if (s.topo === 'dickson' && vocMag < p.vin) warnings.push(`The open-circuit output (${fV(voc, 3)}) is below the input (${fV(p.vin, 3)}): the diode drops and strays eat more than the stages add. Use Schottky diodes or MOSFET switches, fewer stages with less stray, or a higher clock amplitude.`);
  if (pm.pStray > pm.pout) notes.push(`Charging the node strays costs ${si(pm.pStray, 'W', 3)}, more than the output power: typical of on-chip pumps. Fewer stages, a lower frequency or less stray capacitance raise the efficiency.`);
  if (s.topo === 'dickson' && p.cs > 0.3 * p.cfly) warnings.push('The stray capacitance is a large share of the flying capacitance: each stage gains noticeably less than V_in and the clock drivers waste power charging the strays.');
  notes.push('Seeman–Sanders output-impedance model with R_out = √(R_SSL² + R_FSL²): exact at both limits, about 8 % high at the corner for a single flying cap. Ideal 50 % clocks, no dead time, no gate-drive loss; capacitors at their working (DC-biased) value.');

  report.results = [...primary, ...rest];
  report.summary = `${TOPO[s.topo]}${s.topo !== 'inv' ? `, ${s.topo === 'sp' ? 'n' : 'N'} = ${n}` : ''} · ${fV(p.vin, 3)} → ${fV(pm.vout, 4)} at ${si(p.iout, 'A', 3)} · R_out ${fR(pm.rout, 3)}`;
  report.details = { p, pm, voc };
  report.graphs = graphs(s, p, pm);
  return report;
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));

function graphs(s: CpState, p: PumpParams, pm: ReturnType<typeof pump>): GraphSpec[] {
  const out: GraphSpec[] = [];
  const voc = pm.voc;
  // 1 — output vs load current
  const iMax = Math.min(Math.abs(voc) / pm.rout, Math.max(2 * p.iout, 1e-6));
  const is = Array.from({ length: 101 }, (_, i) => (iMax * i) / 100);
  const solvingV = s.solveFor === 'cfly' || s.solveFor === 'f' || s.solveFor === 'iout';
  out.push({
    id: 'vout-vs-iout',
    title: 'V_out vs load',
    x: { label: 'Load current I_out', unit: 'A' },
    y: [{ id: 'v', label: 'Output voltage', unit: 'V' }, { id: 'e', label: 'Efficiency', unit: '%', side: 'right', min: 0, max: 100 }],
    series: [
      { label: 'V_out', x: is, y: is.map((i) => pump({ ...p, iout: i }).vout), axis: 'v', width: 2.2 },
      { label: 'Efficiency', x: is.slice(1), y: is.slice(1).map((i) => (pump({ ...p, iout: i }).eff ?? 0) * 100), axis: 'e', color: '#c47b17', width: 1.5, dash: [5, 3] },
    ],
    hlines: [{ value: voc, label: `V_oc ${fV(voc, 4)}`, axis: 'v', color: '#9a8f7a', dash: [3, 3] }, ...(solvingV ? [{ value: s.vout, label: `target ${fV(s.vout, 4)}`, axis: 'v', color: '#8b1e1e', dash: [4, 4], width: 1 }] : [])],
    markers: [{ x: p.iout, y: pm.vout, axis: 'v', label: fV(pm.vout, 4) }],
  });
  // 2 — R_out vs frequency: SSL and FSL asymptotes
  const fs = logspace(p.f / 1000, p.f * 1000, 161);
  const r = (f: number) => {
    const q = { ...p, f };
    return { ssl: rSSL(q), fsl: rFSL(q).total };
  };
  out.push({
    id: 'rout-vs-f',
    title: 'R_out vs f_sw',
    subtitle: 'Charge sharing (SSL) falls as 1/f; conduction (FSL) sets the floor',
    x: { label: 'Switching frequency', unit: 'Hz', log: true },
    y: [{ id: 'r', label: 'Output resistance', unit: 'Ω', log: true }],
    series: [
      { label: 'R_out', x: fs, y: fs.map((f) => combine(r(f).ssl, r(f).fsl)), axis: 'r', width: 2.2 },
      { label: 'R_SSL', x: fs, y: fs.map((f) => r(f).ssl), axis: 'r', color: '#4f8a8b', width: 1.2, dash: [5, 3] },
      ...(pm.rfsl > 0 ? [{ label: 'R_FSL', x: [fs[0], fs[fs.length - 1]], y: [pm.rfsl, pm.rfsl], axis: 'r', color: '#c47b17', width: 1.2, dash: [5, 3] }] : []),
    ],
    vlines: [{ value: p.f, label: `f = ${si(p.f, 'Hz', 3)}`, color: '#9a8f7a' }],
    markers: [{ x: p.f, y: pm.rout, axis: 'r', label: fR(pm.rout, 3) }],
  });
  // 3 — output ripple waveform over three periods (output cap fed for half of each period)
  if (p.iout > 0) {
    const T = 1 / p.f;
    const slope = p.iout / p.cout;
    const step = p.iout * p.esrOut;
    const v0 = pm.vout;
    const sg = Math.sign(voc) || 1;
    const xs: number[] = [];
    const ys: number[] = [];
    // capacitor voltage ramps down by I·T/(2C) while the load alone draws on it, then back up; ESR adds ±I·ESR
    const half = (p.iout * T) / (2 * p.cout);
    for (let k = 0; k < 3; k++) {
      const t0 = k * T;
      xs.push(t0, t0 + T / 2, t0 + T / 2, t0 + T);
      ys.push(v0 + sg * (half / 2 - step), v0 + sg * (-half / 2 - step), v0 + sg * (-half / 2 + step), v0 + sg * (half / 2 + step));
      if (k < 2) {
        xs.push(t0 + T);
        ys.push(v0 + sg * (half / 2 - step));
      }
    }
    const sc = T < 1e-6 ? { k: 1e9, u: 'ns' } : T < 1e-3 ? { k: 1e6, u: 'µs' } : T < 1 ? { k: 1e3, u: 'ms' } : { k: 1, u: 's' };
    out.push({
      id: 'ripple',
      title: 'Output ripple',
      subtitle: `Three periods: load discharges C_out, then the pump recharges it (slope ${si(slope, 'V/s', 3)}, ESR steps ${si(2 * step, 'V', 3)})`,
      x: { label: 'Time', unit: sc.u },
      y: [{ id: 'v', label: 'Output voltage', unit: 'V', zeroLine: false }],
      series: [{ label: 'V_out', x: xs.map((t) => t * sc.k), y: ys, axis: 'v', width: 2 }],
      hlines: [{ value: v0, label: `mean ${fV(v0, 4)}`, axis: 'v', color: '#c47b17', dash: [5, 3] }],
      legend: 'below',
    });
  }
  return out;
}

export const def: CalcDef<CpState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Seeman–Sanders switched-capacitor model (IEEE TPEL 23(2), 2008): ideal ratio M with R_out = √(R_SSL² + R_FSL²), R_SSL = n_C/(C f), R_FSL = 2·n_S·R_on + 4·n_C·ESR for the inverter, series-parallel ×(n+1) and Dickson ×(N+1) pumps; Dickson stray and diode terms (Dickson, IEEE JSSC SC-11, 1976); ripple I/(2 f C_out) + 2 I·ESR (ICL7660S datasheet); C_fly by Brent inversion, f, I_out and C_out in closed form.',
  fields,
  defaults,
  solve: {
    default: 'vout',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Output voltage and ripple (analysis)' },
      { key: 'cfly', label: 'Flying capacitor for a target output' },
      { key: 'f', label: 'Switching frequency for a target output' },
      { key: 'iout', label: 'Maximum load current for a target output' },
      { key: 'cout', label: 'Output capacitor for a target ripple' },
    ],
  },
  compute,
  examples: [
    { id: 'inv-5v', label: 'Inverter: −5 V rail from +5 V at 20 mA, 100 kHz, 10 µF', state: defaults() },
    {
      id: 'doubler-cfly', label: 'Doubler 3.3 V → 6 V at 50 mA: flying cap for the target (solve C_fly)',
      state: { ...defaults(), solveFor: 'cfly', topo: 'sp', n: 1, vin: 3.3, vout: 6, iout: 50e-3, ioutUnit: 'mA', f: 500e3, fUnit: 'kHz', cout: 4.7e-6, coutUnit: 'µF', rsw: 0.5, rswUnit: 'Ω', esrFly: 5e-3, esrOut: 5e-3, iq: 0 },
    },
    {
      id: 'tripler', label: 'Series-parallel tripler 5 V → 15 V at 10 mA (fast-switching check)',
      state: { ...defaults(), vout: 14.7, solveFor: 'vout', topo: 'sp', n: 2, vin: 5, iout: 10e-3, ioutUnit: 'mA', f: 200e3, fUnit: 'kHz', cfly: 1e-6, cflyUnit: 'µF', cout: 10e-6, coutUnit: 'µF', rsw: 2, rswUnit: 'Ω', esrFly: 10e-3, esrOut: 10e-3, iq: 0 },
    },
    {
      id: 'dickson-diode', label: 'Dickson 4 stages with Schottky diodes, 3.3 V at 1 MHz, 1 mA',
      state: { ...defaults(), vout: 14.9, solveFor: 'vout', topo: 'dickson', n: 4, sw: 'diode', vd: 0.3, vin: 3.3, iout: 1e-3, ioutUnit: 'mA', f: 1e6, fUnit: 'MHz', cfly: 100e-9, cflyUnit: 'nF', cout: 1e-6, coutUnit: 'µF', rsw: 5, rswUnit: 'Ω', esrFly: 10e-3, esrOut: 10e-3, cs: 0, iq: 0 },
    },
    {
      id: 'dickson-onchip', label: 'On-chip Dickson: 8 stages, 10 pF + 1 pF stray, 50 MHz, 10 µA',
      state: { ...defaults(), vout: 14.6, solveFor: 'vout', topo: 'dickson', n: 8, sw: 'switch', vin: 1.8, iout: 10e-6, ioutUnit: 'µA', f: 50e6, fUnit: 'MHz', cfly: 10e-12, cflyUnit: 'pF', cout: 1e-9, coutUnit: 'nF', rsw: 1e3, rswUnit: 'kΩ', esrFly: 0, esrOut: 0, cs: 1e-12, csUnit: 'pF', iq: 0 },
    },
    {
      id: 'ripple-cout', label: 'Inverter ripple: output cap for 5 mV p-p at 50 mA (solve C_out)',
      state: { ...defaults(), vout: -4.67, solveFor: 'cout', topo: 'inv', vin: 5, iout: 50e-3, ioutUnit: 'mA', f: 100e3, fUnit: 'kHz', cfly: 10e-6, ripple: 5e-3, rippleUnit: 'mV', esrOut: 10e-3, esrOutUnit: 'mΩ' },
    },
  ],
};
