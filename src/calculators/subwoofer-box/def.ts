/** Subwoofer box (sealed / vented) — calculator definition. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import {
  type Box,
  END_CORR,
  type EndKind,
  airDensity,
  align,
  excursionPerK,
  f3,
  largeSignal,
  peakDb,
  portFlowPerK,
  portLeff,
  qtB4,
  qtMaxC4,
  responseDb,
  rippleDb,
  sealedF3Ratio,
  sealedFc,
  sealedQtc,
  sealedVb,
  soundSpeed,
} from './model';

export const ID = 'audio/subwoofer-box';

export interface SubState {
  preset: string;
  fs: number;
  qts: number;
  vas: number;
  vasUnit: string;
  sd: number;
  sdUnit: string;
  xmax: number;
  xmaxUnit: string;
  box: 'sealed' | 'vented';
  /** 'design': box from the alignment (vented) or target Qtc (sealed); 'analysis': from the entered box */
  solveFor: 'design' | 'analysis';
  qtc: number;
  vb: number;
  vbUnit: string;
  fb: number;
  ql: number;
  portD: number;
  portDUnit: string;
  /** computed port length (output row) */
  portLength: number;
  portLengthUnit: string;
  nPorts: number;
  ends: EndKind;
  temp: number;
}

/** Driver presets: Thiele–Small values from the manufacturer's data. */
export const DRIVERS: Record<string, { label: string; fs: number; qts: number; vas: number; sd: number; xmax: number; src: string }> = {
  rss315hf: { label: 'Dayton RSS315HF-4 (12″)', fs: 24.2, qts: 0.39, vas: 84.1e-3, sd: 514.7e-4, xmax: 14.3e-3, src: 'Dayton Audio product page, RSS315HF-4' },
  rss315ho: { label: 'Dayton RSS315HO-4 (12″)', fs: 26.2, qts: 0.31, vas: 53.7e-3, sd: 514.7e-4, xmax: 12.3e-3, src: 'Dayton Audio spec sheet 295-466' },
  rss390hf: { label: 'Dayton RSS390HF-4 (15″)', fs: 19.5, qts: 0.43, vas: 7.49 * 0.028316846592, sd: 829.6e-4, xmax: 14e-3, src: 'Parts Express listing 295-468 (Dayton data)' },
};

/** Vented QB3 box for the Dayton RSS315HF-4 12″, one 160 mm port flush with the baffle (16.8 m/s at Xmax). */
export const defaults = (): SubState => ({
  preset: 'rss315hf',
  fs: 24.2,
  qts: 0.39,
  vas: 84.1e-3,
  vasUnit: 'L',
  sd: 514.7e-4,
  sdUnit: 'cm²',
  xmax: 14.3e-3,
  xmaxUnit: 'mm',
  box: 'vented',
  solveFor: 'design',
  qtc: 0.707,
  vb: 0.06,
  vbUnit: 'L',
  fb: 25,
  ql: 7,
  portD: 0.16,
  portDUnit: 'mm',
  portLength: 1.286,
  portLengthUnit: 'mm',
  nPorts: 1,
  ends: 'flangedFree',
  temp: 20,
});

// cm³ and mL let the core move a solved volume to a readable prefix of m³ or L
const U_VOL: Record<string, number> = { L: 1e-3, 'ft³': 0.028316846592, 'm³': 1, 'in³': 1.6387064e-5, 'cm³': 1e-6, mL: 1e-6 };
const U_AREA: Record<string, number> = { 'cm²': 1e-4, 'in²': 6.4516e-4, 'm²': 1 };
/** Lengths: mm first; no mil (the harness found solved port lengths unreadable in mil). */
const U_MM: Record<string, number> = { mm: 1e-3, cm: 0.01, m: 1, in: 0.0254 };
const isVented = (_s: unknown, root: Record<string, unknown>) => root.box === 'vented';
const isSealed = (_s: unknown, root: Record<string, unknown>) => root.box !== 'vented';

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Driver (Thiele–Small)',
    fields: [
      {
        kind: 'select', key: 'preset', label: 'Driver',
        options: [{ value: 'custom', label: 'Custom' }, ...Object.entries(DRIVERS).map(([k, d]) => ({ value: k, label: d.label }))],
        apply: (v, scope) => {
          const d = DRIVERS[v as string];
          if (d) Object.assign(scope, { fs: d.fs, qts: d.qts, vas: d.vas, sd: d.sd, xmax: d.xmax });
        },
      },
      { kind: 'number', key: 'fs', symbol: 'f_s', label: 'Resonance', unit: 'Hz', min: 5, max: 200, help: 'Free-air resonance frequency from the data sheet.', limitNote: 'Woofer and subwoofer resonances lie between about 5 Hz and 200 Hz.' },
      { kind: 'number', key: 'qts', symbol: 'Q_ts', label: 'Total Q', min: 0.1, max: 1.5, help: 'Total Q at fs (electrical and mechanical together).', limitNote: 'Real drivers have a total Q between about 0.1 (very strong motor) and 1.5 (very weak motor).' },
      { kind: 'number', key: 'vas', symbol: 'V_as', label: 'Compliance volume', units: U_VOL, unitKey: 'vasUnit', min: 1e-4, max: 2, help: 'Volume of air with the same stiffness as the suspension.', limitNote: 'Vas runs from about 0.1 L for small woofers to about 2000 L for the largest subwoofers.' },
      { kind: 'number', key: 'sd', symbol: 'S_d', label: 'Cone area', units: U_AREA, unitKey: 'sdUnit', min: 1e-4, max: 0.5, help: 'Effective radiating area (about the cone plus half the surround).', limitNote: 'Cone areas run from about 1 cm² to 5000 cm² (a 30″ driver).' },
      { kind: 'number', key: 'xmax', symbol: 'X_max', label: 'Linear excursion', units: U_MM, unitKey: 'xmaxUnit', min: 1e-4, max: 0.1, help: 'One-way linear excursion (peak). Sets the output limit and the port velocity check.', limitNote: 'Linear excursion is between about 0.1 mm and 100 mm one way.' },
    ],
  },
  {
    kind: 'section',
    title: 'Box',
    fields: [
      // A box-type switch designs a box for the driver in the new type (§5a: no target carried over;
      // the old type's box would not be a meaningful design in the new one).
      { kind: 'select', key: 'box', label: 'Box type', structural: true, options: [{ value: 'vented', label: 'Vented (bass reflex)' }, { value: 'sealed', label: 'Sealed (closed box)' }], apply: (_v, scope) => {
        scope.solveFor = 'design';
        // a box-Q target left over from before must still be reachable with this driver (Qtc > Qts)
        const qts = Number(scope.qts);
        if (scope.box === 'sealed' && qts > 0 && !(Number(scope.qtc) > qts * 1.0001)) scope.qtc = Math.max(0.707, +(qts * 1.1).toPrecision(3));
      } },
      { kind: 'number', key: 'qtc', symbol: 'Q_tc', label: 'Box Q (sealed)', min: 0.05, max: 10, visible: isSealed, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'analysis', onSolve: (_s, root) => (root.solveFor = 'analysis'), onUnsolve: (_s, root) => (root.solveFor = 'design'), help: 'Q of the driver in the sealed box: 0.5 tight, 0.707 flattest (Butterworth), 1.0 and up peaky. Type a target to size the box.', limitNote: 'Box Q values between 0.05 and 10 cover every real sealed box; useful designs are 0.5–1.1.' },
      { kind: 'number', key: 'vb', symbol: 'V_b', label: 'Net box volume', units: U_VOL, unitKey: 'vbUnit', min: 1e-6, max: 50, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'design', onSolve: (_s, root) => (root.solveFor = 'design'), onUnsolve: (_s, root) => (root.solveFor = 'analysis'), help: 'Net internal air volume (without the driver, bracing and port). Click ◎ to design it from the alignment or the target Q.', limitNote: 'Box volumes from 1 mL to 50 m³ cover every loudspeaker enclosure.' },
      { kind: 'number', key: 'fb', symbol: 'f_b', label: 'Tuning frequency', unit: 'Hz', min: 3, max: 500, visible: isVented, solvable: true, solvedWhen: (_s, root) => root.solveFor === 'design', onSolve: (_s, root) => (root.solveFor = 'design'), onUnsolve: (_s, root) => (root.solveFor = 'analysis'), help: 'Helmholtz resonance of the box and port.', limitNote: 'Port tunings run from a few hertz to a few hundred hertz.' },
      { kind: 'number', key: 'ql', symbol: 'Q_L', label: 'Box losses (leakage Q)', min: 3, max: 100, visible: isVented, help: 'Leakage losses of the box. 7 is typical of a well-built box; higher is tighter. It changes the alignment.', limitNote: 'Measured box QL values lie between about 3 (very leaky) and 100 (almost lossless); 5–10 is usual.' },
    ],
  },
  {
    kind: 'section',
    title: 'Port',
    visible: isVented,
    fields: [
      { kind: 'number', key: 'portD', symbol: 'D_p', label: 'Port diameter', units: U_MM, unitKey: 'portDUnit', min: 0.005, max: 1, help: 'Inside diameter of each round port.', limitNote: 'Round ports from 5 mm to 1 m inside diameter.' },
      // An output row, so the vented analysis mode (box typed in) still shows a computed value in the inputs.
      { kind: 'number', key: 'portLength', symbol: 'L_v', label: 'Port length', units: U_MM, unitKey: 'portLengthUnit', output: true, min: 0, max: 100, help: 'Physical length of each port for the tuning, after the end corrections.' },
      { kind: 'number', key: 'nPorts', symbol: 'n', label: 'Number of ports', integer: true, min: 1, max: 8 },
      { kind: 'select', key: 'ends', label: 'Port ends', options: [{ value: 'flangedFree', label: 'Flush with baffle, free inside (1.46 r)' }, { value: 'bothFlanged', label: 'Flanged both ends (1.70 r)' }, { value: 'bothFree', label: 'Free both ends (1.23 r)' }], help: 'End correction added to the physical length: 0.85 r for an end flush with a wall, 0.61 r for a free end.' },
    ],
  },
  {
    kind: 'section',
    title: 'Air',
    collapsed: true,
    fields: [{ kind: 'number', key: 'temp', symbol: 'T', label: 'Air temperature', suffix: '°C', min: -20, max: 50, help: 'Sets the speed of sound (port length) and air density (output level).', limitNote: 'Loudspeakers are used between about −20 °C and 50 °C.' }],
  },
];

function sync(st: SubState): void {
  const d = DRIVERS[st.preset];
  if (!d) return;
  const near = (a: number, b: number) => Math.abs(a / b - 1) < 1e-9;
  if (!(near(st.fs, d.fs) && near(st.qts, d.qts) && near(st.vas, d.vas) && near(st.sd, d.sd) && near(st.xmax, d.xmax))) st.preset = 'custom';
}

const fHz = (f: number, d = 3) => `${Number(f.toPrecision(d))} Hz`;
/** Volumes below 1 m³ in litres, larger ones in m³ (so a message never mixes 3900000 L with 50 m³). */
const fL = (v: number, d = 3) => (Math.abs(v) >= 1 ? `${Number(v.toPrecision(d))} m³` : `${Number((v * 1e3).toPrecision(d))} L`);
const fRip = (r: number) => (r < 0.1 ? r.toPrecision(2) : r.toFixed(2));
const fLen = (x: number, d = 3) => si(x, 'm', d).replace('-', '−');
const finite = (name: string, v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
};
const SEALED = 'In a sealed box the air behind the cone acts as a second spring. It raises the resonance and the Q of the driver by the same factor:';
const SEALED_EQ = { eq: 'Q_tc = Q_ts √(1 + V_as/V_b),  f_c = f_s √(1 + V_as/V_b)' };
const VENTED = 'A vented box adds a Helmholtz resonator (the air in the port on the spring of the box air). Thiele’s alignments choose the box volume and the tuning from the driver’s Q: QB3 for low Q, B4 at one Q, C4 (with a small ripple) for higher Q.';

export function compute(st: SubState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: SubState): CalcReport {
  const solveFor = st.solveFor === 'analysis' ? 'analysis' : 'design';
  const vented = st.box === 'vented';
  const fs = finite('Resonance', st.fs);
  const qts = finite('Total Q', st.qts);
  const vas = finite('Compliance volume', st.vas);
  const sd = finite('Cone area', st.sd);
  const xmax = finite('Linear excursion', st.xmax);
  const temp = finite('Air temperature', st.temp);
  for (const [n, v] of [['Resonance', fs], ['Total Q', qts], ['Compliance volume', vas], ['Cone area', sd], ['Linear excursion', xmax]] as const)
    if (!(v > 0)) throw new InputError(`${n} must be more than 0.`, ['Every Thiele–Small parameter of a real driver is positive. Copy the values from the driver’s data sheet.']);
  if (temp <= -273.15) throw new InputError(`Air temperature (${temp} °C) is below absolute zero.`, ['The speed of sound depends on the absolute air temperature.']);
  const c = soundSpeed(temp);
  const rho = airDensity(temp);
  const report: CalcReport = { ...emptyReport(ID), solveFor };
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const w = report.warnings;
  const notes = report.notes;

  let box: Box;
  let alignName = '';
  if (!vented) {
    let vb: number;
    let qtc: number;
    if (solveFor === 'design') {
      qtc = finite('Box Q (sealed)', st.qtc);
      if (!(qtc > qts * (1 + 1e-9)))
        return failReport(ID, `The box Q (${+qtc.toPrecision(3)}) must be more than the driver's total Q (${+qts.toPrecision(3)}).`, [
          SEALED, SEALED_EQ,
          `The square root is always more than 1, so a sealed box can only raise the Q: even an infinitely large box leaves it at the driver's ${+qts.toPrecision(3)}.`,
          `To fix it, aim for a box Q above ${+qts.toPrecision(3)} (0.707 is the flattest response when the driver allows it), or use a driver with a lower total Q.`,
        ], { solveFor });
      vb = sealedVb(qts, vas, qtc);
      if (vb > 50)
        return failReport(ID, `A box Q of ${+qtc.toPrecision(3)} needs a box of ${fL(vb)}, more than the 50 m³ this calculator accepts.`, [SEALED, SEALED_EQ, `The target is so close to the driver's own total Q (${+qts.toPrecision(3)}) that the box would have to be almost infinite. Aim for a higher box Q.`], { solveFor });
    } else {
      vb = finite('Net box volume', st.vb);
      if (!(vb > 0)) throw new InputError('Net box volume must be more than 0.', [SEALED, SEALED_EQ]);
      qtc = sealedQtc(qts, vas, vb);
    }
    box = { kind: 'sealed', fs, qts, vas, vb };
    const fc = sealedFc(fs, vas, vb);
    const f3s = fc * sealedF3Ratio(qtc);
    const ls = largeSignal(box, sd, xmax, 0, rho);
    const vbCard = item('vb', 'Net box volume', vb, 'm³', fL(vb, 4), { symbol: 'V_b', solved: solveFor === 'design', primary: true });
    const qCard = item('qtc', 'Box Q', qtc, '', qtc.toFixed(3), { symbol: 'Q_tc', solved: solveFor === 'analysis', primary: true, note: qtc > 0.69 && qtc < 0.72 ? 'Butterworth, flattest' : qtc < 0.6 ? 'overdamped' : qtc > 1 ? 'peaky' : '' });
    report.results = [
      ...(solveFor === 'design' ? [vbCard, qCard] : [qCard, vbCard]),
      item('f3', '−3 dB frequency', f3s, 'Hz', fHz(f3s), { symbol: 'f_3', primary: true }),
      item('fc', 'System resonance', fc, 'Hz', fHz(fc), { symbol: 'f_c', primary: true }),
      item('alpha', 'Compliance ratio', vas / vb, '', (vas / vb).toFixed(3), { symbol: 'α', group: 'Alignment', note: 'Vas / Vb' }),
      item('peak', 'Response peak', peakDb(box), 'dB', `${peakDb(box).toFixed(2)} dB`, { group: 'Alignment' }),
    ];
    alignName = `sealed, Qtc ${qtc.toFixed(3)}`;
    output(ls, false);
    if (qtc > 1.1) w.push(`A box Q of ${qtc.toFixed(2)} gives a ${peakDb(box).toFixed(1)} dB peak near ${fHz(fc)}: the bass sounds boomy. Use a larger box (Q 0.7–1.0).`);
    if (qtc < 0.5) notes.push(`A box Q of ${qtc.toFixed(2)} is overdamped: the response falls early and gently. Room gain often makes this sound right in small rooms.`);
    const a = align(qts, 7);
    if (a) notes.push(`A vented ${a.name} box for this driver (QL 7) would be ${fL(vas / a.alpha)} tuned to ${fHz(a.h * fs)}.`);
    report.graphs = graphs(box, ls, sd, xmax, 0, c, a ? { kind: 'vented', fs, qts, vas, vb: vas / a.alpha, fb: a.h * fs, ql: 7 } : null);
  } else {
    const ql = finite('Box losses (leakage Q)', st.ql);
    if (!(ql > 0)) throw new InputError('Box losses (leakage Q) must be more than 0.', [VENTED]);
    let vb: number;
    let fb: number;
    if (solveFor === 'design') {
      const a = align(qts, ql);
      if (!a) {
        const qmax = qtMaxC4(ql);
        return failReport(ID, qts > qmax ? `The driver's total Q (${+qts.toPrecision(3)}) is too high for a vented box: the C4 alignments end at ${qmax.toFixed(2)} with this box QL.` : `No vented alignment exists for a total Q of ${+qts.toPrecision(3)} with this box QL.`, [
          VENTED,
          `Above a total Q of about ${qmax.toFixed(2)} (box QL ${+ql.toPrecision(3)}) the C4 ripple would exceed 3 dB: the response would peak and the port would ring.`,
          'To fix it, use a sealed box (a high-Q driver suits one), or a driver with a lower total Q. To try a box of your own, click ◎ on the volume and enter the volume and tuning.',
        ], { solveFor });
      }
      vb = vas / a.alpha;
      fb = a.h * fs;
      alignName = a.name === 'C4' ? `C4, ${fRip(rippleDb(a.eps))} dB ripple` : a.name === 'QB3' ? `QB3, B = ${a.b.toFixed(2)}` : 'B4';
      if (a.name === 'C4' && rippleDb(a.eps) > 1) w.push(`The C4 alignment for this driver has ${rippleDb(a.eps).toFixed(1)} dB of ripple: a hump above the tuning. Consider a sealed box, or a driver with a lower total Q.`);
      if (vb > 50) return failReport(ID, `The alignment needs a box of ${fL(vb)}, more than the 50 m³ this calculator accepts.`, [VENTED, 'Check the compliance volume (litres, not cubic metres).'], { solveFor });
    } else {
      vb = finite('Net box volume', st.vb);
      fb = finite('Tuning frequency', st.fb);
      if (!(vb > 0)) throw new InputError('Net box volume must be more than 0.', [VENTED]);
      if (!(fb > 0)) throw new InputError('Tuning frequency must be more than 0.', [VENTED]);
      alignName = 'your box';
    }
    box = { kind: 'vented', fs, qts, vas, vb, fb, ql };
    // port
    const D = finite('Port diameter', st.portD);
    const n = Math.round(finite('Number of ports', st.nPorts));
    if (!(D > 0) || !(n >= 1)) throw new InputError('Port diameter must be more than 0.', ['Each port is a round tube; its inside diameter sets the port area.']);
    const k = END_CORR[st.ends] ?? END_CORR.flangedFree;
    const r = D / 2;
    const ap = n * Math.PI * r * r;
    const leff = portLeff(c, ap, fb, vb);
    const lv = leff - k * r;
    if (lv <= 0) {
      const rMin = (4 * Math.PI * fb * fb * vb * k) / (c * c * n); // where c²·nπr²/(4π² fb² Vb) = k r
      return failReport(ID, `The port is too narrow for this tuning: ${n > 1 ? `${n} ports` : 'a port'} of ${fLen(D)} would need a length of ${fLen(lv)}.`, [
        'The port tunes the box like the neck of a bottle: fb = (c/2π)√(Ap / (Vb Leff)). A narrow port needs only a short neck for a given tuning, and here the air that moves just outside its ends (the end corrections) already adds more than that length.',
        { eq: `L_v = c² A_p / (4π² f_b² V_b) − ${k.toFixed(2)} r` },
        `To fix it, use ${n > 1 ? 'ports' : 'a port'} wider than ${fLen(2 * rMin)}, more ports, or a lower tuning.`,
      ], { solveFor });
    }
    if (lv > 100)
      return failReport(ID, `The port would have to be ${fLen(lv)} long, more than the 100 m this calculator accepts.`, [
        'The port tunes the box like the neck of a bottle: fb = (c/2π)√(Ap / (Vb Leff)). A small box tuned very low needs an extremely long neck.',
        `To fix it, use a narrower port, a larger box or a higher tuning (now ${fHz(fb)} in ${fL(vb)}).`,
      ], { solveFor });
    const f3v = f3(box);
    const pk = peakDb(box);
    const ls = largeSignal(box, sd, xmax, ap, rho);
    const depth = Math.cbrt(vb);
    const vLim = 0.05 * c;
    report.results = [
      ...(solveFor === 'design'
        ? [item('vb', 'Net box volume', vb, 'm³', fL(vb, 4), { symbol: 'V_b', solved: true, primary: true, note: alignName }), item('fb', 'Tuning frequency', fb, 'Hz', fHz(fb, 4), { symbol: 'f_b', solved: true, primary: true, note: `h = fb/fs = ${(fb / fs).toFixed(3)}` })]
        : []),
      item('f3', '−3 dB frequency', f3v, 'Hz', fHz(f3v), { symbol: 'f_3', primary: true }),
      item('portLength', 'Port length', lv, 'm', fLen(lv, 4), { symbol: 'L_v', primary: true, solved: true, tone: lv > depth ? 'warn' : '', note: `${n} × ⌀${fLen(D)}${lv > depth ? ', longer than the box' : ''}` }),
      item('vPort', 'Peak port velocity', ls.vPort, 'm/s', `${ls.vPort.toFixed(1)} m/s`, { symbol: 'v_p', primary: solveFor === 'analysis', group: solveFor === 'analysis' ? undefined : 'Port', tone: ls.vPort > vLim ? 'warn' : '', note: `${((100 * ls.vPort) / c).toFixed(1)} % of c, at Xmax` }),
      ...(solveFor === 'analysis' ? [item('peak', 'Response peak', pk, 'dB', `${pk.toFixed(2)} dB`, { primary: true, tone: pk > 1 ? 'warn' : '' })] : []),
      item('alpha', 'Compliance ratio', vas / vb, '', (vas / vb).toFixed(3), { symbol: 'α', group: 'Alignment', note: 'Vas / Vb' }),
      item('h', 'Tuning ratio', fb / fs, '', (fb / fs).toFixed(3), { symbol: 'h', group: 'Alignment', note: 'fb / fs' }),
      ...(solveFor === 'design' ? [item('peak', 'Response peak', pk, 'dB', `${pk.toFixed(2)} dB`, { group: 'Alignment' })] : []),
      item('qtB4', 'B4 point for this QL', qtB4(ql), '', qtB4(ql).toFixed(3), { group: 'Alignment', note: 'QB3 below, C4 above' }),
      item('leff', 'Effective port length', leff, 'm', fLen(leff, 4), { group: 'Port', note: `+ ${k.toFixed(2)} r end correction` }),
      item('portArea', 'Port area', ap, 'm²', `${Number((ap * 1e4).toPrecision(4))} cm²`, { symbol: 'A_p', group: 'Port' }),
      item('portVolume', 'Port volume', ap * lv, 'm³', fL(ap * lv), { group: 'Port', note: `gross ≥ ${fL(vb + ap * lv)} with Vb` }),
      item('dMin', 'Min. diameter for 5 % c', D * Math.sqrt(ls.vPort / vLim), 'm', fLen(D * Math.sqrt(ls.vPort / vLim)), { group: 'Port', note: `${n} port${n > 1 ? 's' : ''}, at Xmax` }),
    ];
    output(ls, true);
    if (solveFor === 'analysis' && pk > 1) w.push(`The response peaks ${pk.toFixed(1)} dB above the passband: the box is too small or tuned too high for this driver. Click ◎ on the volume to get an alignment.`);
    // A port longer than the box is normal for low tunings (folded or elbow ports): a note, not a warning.
    if (lv > depth) notes.push(`The port (${fLen(lv)}) is longer than the inside of a cube of this volume (${fLen(depth)}): fold it with an elbow, or use a slot port along a wall.`);
    // informational (no threshold of ours decides good or bad): the port's own air must be added to the box
    if (ap * lv > 0.05 * vb) notes.push(`The port takes ${fL(ap * lv)} of air, ${((100 * ap * lv) / vb).toFixed(0)} % of the net volume: build the box that much larger.`);
    if (ls.vPort > vLim) w.push(`Peak port velocity reaches ${ls.vPort.toFixed(1)} m/s at ${fHz(ls.fv)} when the cone is at Xmax, above about 5 % of c (${vLim.toFixed(0)} m/s), where port noise starts (Small 1973, as reported in secondary sources). Use a port area of at least ${fLen(D * Math.sqrt(ls.vPort / vLim))} diameter${n > 1 ? ' each' : ''}, more ports, or flared ends.`);
    if (lv < D) notes.push('The port is shorter than its diameter: the end corrections dominate and the real tuning can differ by several per cent. Measure the impedance curve to check it.');
    const vb707 = qts < 0.707 ? sealedVb(qts, vas, 0.707) : null;
    if (vb707 != null) notes.push(`For comparison, a sealed box with Qtc 0.707 would be ${fL(vb707)} with f3 = ${fHz(sealedFc(fs, vas, vb707) * sealedF3Ratio(0.707))}.`);
    report.graphs = graphs(box, ls, sd, xmax, ap, c, vb707 != null ? { kind: 'sealed', fs, qts, vas, vb: vb707 } : null);
  }

  function output(ls: ReturnType<typeof largeSignal>, isVented: boolean) {
    report.results.push(
      item('splMax', 'Output at Xmax', ls.spl, 'dB', `${ls.spl.toFixed(1)} dB SPL`, { group: 'Output', note: 'passband, 1 m half space' }),
      item('vd', 'Displacement volume', sd * xmax, 'm³', `${Number((sd * xmax * 1e6).toPrecision(4))} cm³`, { symbol: 'V_d', group: 'Output', note: 'Sd · Xmax' }),
      item('fx', 'Excursion limit at', ls.fx, 'Hz', fHz(ls.fx), { group: 'Output', note: isVented ? 'peak above fb' : 'excursion plateau below fc, from fc/10' }),
      item('c', 'Speed of sound', c, 'm/s', `${c.toFixed(1)} m/s`, { group: 'Output', note: `ρ = ${rho.toFixed(3)} kg/m³` }),
    );
  }
  notes.push(
    vented ? 'Small-signal model with box leakage QL; the excursion limit is taken above fb, as with a subsonic filter at the tuning. Thermal power limits are not included.' : 'Small-signal model without box losses; the excursion limit is the lowest-frequency excursion. Thermal power limits are not included.',
    'Volumes are net air: add the driver’s displacement, bracing and the port. Stuffing a sealed box makes it act up to about 15–20 % larger.',
  );
  const f3r = report.results.find((x) => x.key === 'f3')!.value as number;
  report.summary = `${vented ? 'Vented' : 'Sealed'} box ${fL(box.vb)}${vented ? ` tuned to ${fHz(box.fb!)}` : ''} (${alignName}) · f3 ${fHz(f3r)} · driver fs ${fHz(fs)}, Qts ${qts}, Vas ${fL(vas)}`;
  report.details = { box, alignName, c, rho };
  return report;
}

function graphs(box: Box, ls: ReturnType<typeof largeSignal>, sd: number, xmax: number, ap: number, c: number, other: Box | null): GraphSpec[] {
  const lo = Math.max(3, box.fs / 5);
  const hi = Math.max(box.fs * 10, 200);
  const xs = Array.from({ length: 241 }, (_, i) => lo * (hi / lo) ** (i / 240));
  const f3v = f3(box);
  const resp: GraphSpec = {
    id: 'response',
    title: 'Response (normalised)',
    subtitle: other ? `Dashed: ${other.kind === 'sealed' ? 'sealed box, Qtc 0.707' : 'vented alignment (QL 7)'} for comparison` : 'Small-signal SPL relative to the passband',
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'db', label: 'Relative SPL', unit: 'dB', min: -30, max: 6 }],
    series: [
      { label: box.kind === 'sealed' ? 'Sealed' : 'Vented', x: xs, y: xs.map((f) => Math.max(responseDb(box, f), -40)), axis: 'db', width: 2.4 },
      ...(other ? [{ label: other.kind === 'sealed' ? 'Sealed 0.707' : 'Vented', x: xs, y: xs.map((f) => Math.max(responseDb(other, f), -40)), axis: 'db', color: '#9a8f7a', width: 1.4, dash: [5, 3] }] : []),
    ],
    hlines: [{ value: -3, label: '−3 dB', axis: 'db', color: '#8b1e1e', dash: [5, 4] }],
    vlines: [{ value: f3v, label: `f₃ ${Number(f3v.toPrecision(3))} Hz`, color: '#1f4e5f' }, ...(box.kind === 'vented' ? [{ value: box.fb!, label: `fb ${Number(box.fb!.toPrecision(3))} Hz`, color: '#c47b17', dash: [2, 3] }] : [])],
  };
  const xs2 = Array.from({ length: 201 }, (_, i) => lo * (hi / 2 / lo) ** (i / 200));
  const vented = box.kind === 'vented';
  const exc: GraphSpec = {
    id: 'excursion',
    title: vented ? 'Excursion and port velocity' : 'Cone excursion',
    subtitle: `At the drive that just reaches Xmax${vented ? ' above fb' : ''} (${ls.spl.toFixed(0)} dB SPL passband, 1 m)`,
    x: { label: 'Frequency', unit: 'Hz', log: true },
    y: [{ id: 'x', label: 'Cone excursion (peak)', unit: 'm', includeZero: true }, ...(vented ? [{ id: 'v', label: 'Port velocity (peak)', unit: 'm/s', side: 'right' as const, includeZero: true }] : [])],
    series: [
      { label: 'Excursion', x: xs2, y: xs2.map((f) => Math.min(ls.k * excursionPerK(box, sd, f), 20 * xmax)), axis: 'x', width: 2.2 },
      ...(vented ? [{ label: 'Port velocity', x: xs2, y: xs2.map((f) => (ls.k * portFlowPerK(box, f)) / ap), axis: 'v', color: '#c47b17', width: 1.8 }] : []),
    ],
    hlines: [{ value: xmax, label: 'Xmax', axis: 'x', color: '#8b1e1e', dash: [5, 4] }, ...(vented ? [{ value: 0.05 * c, label: '5 % c', axis: 'v', color: '#8b1e1e', dash: [2, 3] }] : [])],
    vlines: vented ? [{ value: box.fb!, label: 'fb', color: '#9a8f7a', dash: [2, 3] }] : [],
  };
  return [resp, exc];
}

export const def: CalcDef<SubState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Sealed: Qtc = Qts√(1+α), fc = fs√(1+α) (Small, JAES 1972); vented: Small’s 4th-order response with leakage QL (JAES 1973) and Thiele’s QB3 (A1 = A2 = 0) / B4 / C4 (Chebyshev) alignments (JAES 1971), checked against Scan-Speak Technical Note 07; port length from the Helmholtz tuning with end corrections 0.85 r (flanged) and 0.61 r (free) (Beranek; Levine & Schwinger); port velocity and Xmax-limited output from the same circuit, judged against Small’s 5 % of c; driver presets from Dayton Audio data.',
  fields,
  defaults,
  sync,
  // Harness “roundtrip” flags from the analysis example (a box typed in) are expected: the design option
  // ignores the typed volume and tuning and returns the alignment, so it cannot reproduce them.
  solve: {
    default: 'design',
    analysis: 'analysis',
    options: [
      { key: 'design', label: 'Box from the alignment / target Q' },
      { key: 'analysis', label: 'Response of a given box' },
    ],
  },
  compute,
  examples: [
    { id: 'rss315hf-vented', label: 'Dayton RSS315HF-4 12″, vented QB3, one 160 mm port', state: defaults() },
    { id: 'rss315hf-sealed', label: 'Same driver sealed for Qtc 0.707', state: { ...defaults(), box: 'sealed', solveFor: 'design', qtc: 0.707 } },
    { id: 'rss315ho-sealed', label: 'Dayton RSS315HO-4 12″ (Qts 0.31): sealed Qtc 0.707 (a QB3 port would not fit)', state: { ...defaults(), preset: 'rss315ho', ...pick('rss315ho'), box: 'sealed', qtc: 0.707 } },
    { id: 'rss390hf-c4', label: 'Dayton RSS390HF-4 15″ (Qts 0.43): C4, 150 mm port', state: { ...defaults(), preset: 'rss390hf', ...pick('rss390hf'), portD: 0.15 } },
    { id: 'scanspeak-tn07', label: 'Scan-Speak TN07 driver (fs 33 Hz, Qts 0.35, Vas 42 L): QB3 23.4 L, 37.6 Hz', state: { ...defaults(), preset: 'custom', fs: 33, qts: 0.35, vas: 0.042, sd: 0.015, xmax: 0.006, portD: 0.06 } },
    { id: 'small-box', label: 'Your own box: 40 L tuned to 35 Hz for the RSS315HF-4 (peaky)', state: { ...defaults(), solveFor: 'analysis', vb: 0.04, fb: 35 } },
  ],
};

function pick(k: string) {
  const d = DRIVERS[k];
  return { fs: d.fs, qts: d.qts, vas: d.vas, sd: d.sd, xmax: d.xmax };
}
