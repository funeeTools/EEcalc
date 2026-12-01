/** Headphone power and level — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM, withDefault } from '@/core/unitsets';
import { type Supply, type Topology, ampLimit, deviationDb, divider, nioshHours, railFor, sensMwFromV, sensVFromMw, splAt, vFor } from './model';

export const ID = 'audio/headphone-power';

// 'vsup' solves the rail that makes the programme peaks just reach clipping (0 dB headroom). From a state with
// headroom the harness's round trip (solve vsup → same rail) is a known false positive: the target (headroom = 0)
// is not an input of the other modes.
type Solve = 'vrms' | 'spl' | 'vsup';
type SensAs = 'mw' | 'v';
type DriveAs = 'v' | 'p';

export interface HpState {
  solveFor: Solve;
  hp: string;
  /** Nominal headphone impedance, Ω */
  z: number;
  zUnit?: string;
  sensAs: SensAs;
  /** Sensitivity, dB SPL for 1 mW */
  sensMw: number;
  /** Sensitivity, dB SPL for 1 V rms */
  sensV: number;
  /** Impedance at the bass-resonance peak, Ω; null = not given */
  zpk: number | null;
  zpkUnit?: string;
  /** Average (rms) listening level, dB SPL */
  spl: number;
  /** Programme crest factor (peak/rms), dB */
  cf: number;
  driveAs: DriveAs;
  /** rms voltage at the headphone at the listening level, V */
  vrms: number;
  /** average power into the headphone at the listening level, W */
  pw: number;
  amp: string;
  supply: Supply;
  topology: Topology;
  /** Loaded rail: ±V for split supplies, Vcc for a single supply, V */
  vsup: number;
  /** Rail minus clip level at the output pin, V */
  vdrop: number;
  /** Output current limit, A; null = none */
  ilim: number | null;
  /** Source impedance seen by the headphone (amplifier + series resistor), Ω */
  rout: number;
  routUnit?: string;
}

/**
 * Headphone presets: nominal impedance and sensitivity as the maker quotes it (form and reference kept).
 * HD 600: Sennheiser product page / spec sheet, 97 dB SPL at 1 V, 300 Ω (checked 2026-11-30).
 * ATH-M50x: Audio-Technica product page, 99 dB, 38 Ω (A-T quotes dB SPL/mW).
 * DT 770 PRO 250 Ω: beyerdynamic product page, nominal SPL 96 dB, 250 Ω (reference 1 mW from the spec sheet, see NOTES).
 */
export const HEADPHONES: Record<string, { label: string; z: number; sensAs: SensAs; sens: number }> = {
  hd600: { label: 'Sennheiser HD 600 (300 Ω, 97 dB/V)', z: 300, sensAs: 'v', sens: 97 },
  m50x: { label: 'Audio-Technica ATH-M50x (38 Ω, 99 dB/mW)', z: 38, sensAs: 'mw', sens: 99 },
  dt770: { label: 'beyerdynamic DT 770 PRO 250 Ω (96 dB/mW)', z: 250, sensAs: 'mw', sens: 96 },
};

/**
 * Amplifier presets from TI data sheets.
 * TPA6120A2 (SLOS431B, 2015): ±5…±15 V; swing at ±15 V into 25 Ω min +11.8/−11.5 V → 3.5 V dropout (worst min);
 *   output current 700 mA typ; the data sheet recommends a 10–100 Ω series output resistor (10 Ω here).
 * OPA1622 (SBOS727B, 2016): ±2…±18 V; swing 900 mV from the rail into 600 Ω (typ; more at heavy loads, Fig. 38);
 *   short-circuit current +145/−130 mA at ±18 V (130 mA used); closed-loop output impedance ≈ 0 (no series R).
 */
export const AMPS: Record<string, { label: string; supply: Supply; topology: Topology; vsup: number; vdrop: number; ilim: number; rout: number }> = {
  tpa6120: { label: 'TI TPA6120A2, ±15 V, 10 Ω series R', supply: 'split', topology: 'se', vsup: 15, vdrop: 3.5, ilim: 0.7, rout: 10 },
  opa1622: { label: 'TI OPA1622, ±15 V', supply: 'split', topology: 'se', vsup: 15, vdrop: 0.9, ilim: 0.13, rout: 0 },
};

/** HD 600 on a TPA6120A2: 85 dB SPL average with 20 dB crest factor (dynamic music, peaks at 105 dB SPL). */
export const defaults = (): HpState => ({
  solveFor: 'vrms',
  hp: 'hd600',
  z: 300,
  sensAs: 'v',
  sensMw: sensMwFromV(97, 300),
  sensV: 97,
  zpk: null,
  spl: 85,
  cf: 20,
  driveAs: 'v',
  vrms: vFor(85, 97),
  pw: vFor(85, 97) ** 2 / 300,
  amp: 'tpa6120',
  supply: 'split',
  topology: 'se',
  vsup: 15,
  vdrop: 3.5,
  ilim: 0.7,
  rout: 10,
});

const driveField = (key: string, form: DriveAs, extra: Omit<NumberField, 'kind' | 'key'>): NumberField => ({
  kind: 'number',
  key,
  solvable: true,
  // the drive is computed in the 'vrms' and 'vsup' solves; in 'spl' the form not typed follows from the other
  solvedWhen: (_s: any, root: any) => root.solveFor !== 'spl' || root.driveAs !== form,
  onSolve: (_s: any, root: any) => {
    root.solveFor = 'vrms';
  },
  onUnsolve: (_s: any, root: any) => {
    root.solveFor = 'spl';
    root.driveAs = form;
  },
  ...extra,
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Headphones',
    fields: [
      {
        kind: 'select', key: 'hp', label: 'Headphones',
        options: [...Object.entries(HEADPHONES).map(([value, h]) => ({ value, label: h.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => {
          const h = HEADPHONES[v];
          if (!h) return;
          r.z = h.z;
          r.sensAs = h.sensAs;
          if (h.sensAs === 'v') r.sensV = h.sens;
          else r.sensMw = h.sens;
          r.zpk = null;
        },
        help: 'Data-sheet impedance and sensitivity of a few common headphones. Editing either switches to Custom.',
      },
      { kind: 'number', key: 'z', symbol: 'Z', label: 'Impedance', units: withDefault(U_OHM, 'Ω'), unitKey: 'zUnit', min: 1, max: 1e5, limitNote: 'Headphones range from about 8 Ω (some in-ear monitors) to 600 Ω (some studio models); below 1 Ω the driver would be a short circuit across the amplifier.', help: 'Nominal impedance from the data sheet (usually at 1 kHz).' },
      { kind: 'select', key: 'sensAs', label: 'Sensitivity given as', options: [{ value: 'mw', label: 'dB SPL per 1 mW' }, { value: 'v', label: 'dB SPL per 1 V rms' }],
        // the same headphone in the other form (clamped to the box’s range, which only extreme impedances reach)
        apply: (v: string, _s, r) => {
          const z = r.z > 0 ? r.z : 32;
          if (v === 'v' && Number.isFinite(r.sensMw)) r.sensV = Math.min(200, Math.max(0, sensVFromMw(r.sensMw, z)));
          if (v === 'mw' && Number.isFinite(r.sensV)) r.sensMw = Math.min(200, Math.max(0, sensMwFromV(r.sensV, z)));
        },
        help: 'Makers quote either form; check the reference in the data sheet (“dB/mW”, “dB SPL/V”, “at 1 Vrms”). The other form follows from the impedance.' },
      { kind: 'number', key: 'sensMw', symbol: 'S_mW', label: 'Sensitivity', suffix: 'dB/mW', min: 0, max: 200, visible: (_s, r) => r.sensAs === 'mw', help: 'SPL at 1 kHz for 1 mW into the headphone. Over-ear models are typically 90–105 dB/mW, in-ear monitors up to about 125 dB/mW.' },
      { kind: 'number', key: 'sensV', symbol: 'S_V', label: 'Sensitivity', suffix: 'dB/V', min: 0, max: 200, visible: (_s, r) => r.sensAs === 'v', help: 'SPL at 1 kHz for 1 V rms across the headphone.' },
      { kind: 'number', key: 'zpk', symbol: 'Z_pk', label: 'Peak impedance', units: withDefault(U_OHM, 'Ω'), unitKey: 'zpkUnit', optional: true, zeroHint: 'not given', min: 1, max: 1e6, help: 'Optional: the impedance at the bass-resonance peak (from a measured impedance curve). Gives the response change the output impedance causes there.' },
    ],
  },
  {
    kind: 'section',
    title: 'Listening level',
    fields: [
      { kind: 'number', key: 'spl', symbol: 'L', label: 'Average level', suffix: 'dB SPL', solvable: true, min: -250, max: 250, onUnsolve: (_s: any, r: any) => { r.solveFor = 'vrms'; }, help: 'rms sound pressure level of the programme at the ear (re 20 µPa). 75–85 dB SPL is loud listening; see the exposure note in the results.' },
      { kind: 'number', key: 'cf', symbol: 'CF', label: 'Crest factor', suffix: 'dB', min: 0, max: 40, limitNote: 'The crest factor is the ratio of a signal’s peak to its rms value; a peak is never below the rms, so it is 0 dB or more.', help: 'Peak-to-rms ratio of the programme: sine 3.01 dB, compressed pop about 8–12 dB, dynamic acoustic or classical music 15–20 dB. The amplifier must swing the peaks without clipping.' },
      driveField('vrms', 'v', { symbol: 'V_HP', label: 'Voltage', unit: 'V', min: 1e-9, max: 1000, help: 'rms voltage across the headphone at the average level.' }),
      driveField('pw', 'p', { symbol: 'P_HP', label: 'Power', unit: 'W', min: 1e-24, max: 1e6, help: 'Average power into the headphone at the average level (V²/Z).' }),
    ],
  },
  {
    kind: 'section',
    title: 'Amplifier',
    fields: [
      {
        kind: 'select', key: 'amp', label: 'Amplifier',
        options: [...Object.entries(AMPS).map(([value, a]) => ({ value, label: a.label })), { value: 'custom', label: 'Custom' }],
        apply: (v: string, _s, r) => {
          const a = AMPS[v];
          if (!a) return;
          Object.assign(r, { supply: a.supply, topology: a.topology, vsup: a.vsup, vdrop: a.vdrop, ilim: a.ilim, rout: a.rout });
          // a new amplifier is a new design: its rail is a data-sheet value, not a target to keep solving for
          if (r.solveFor === 'vsup') r.solveFor = 'vrms';
        },
        help: 'Output limits of headphone-amplifier ICs from their data sheets. Editing a limit switches to Custom.',
      },
      { kind: 'select', key: 'supply', label: 'Supply', options: [{ value: 'split', label: 'Split rails (±V)' }, { value: 'single', label: 'Single supply (+V)' }], help: 'A single-supply single-ended output idles at Vcc/2 behind a coupling capacitor; ground-centred (charge-pump) outputs count as split rails.' },
      { kind: 'select', key: 'topology', label: 'Output', options: [{ value: 'se', label: 'Single-ended' }, { value: 'btl', label: 'Balanced (bridged)' }], help: 'Balanced outputs drive each headphone wire from its own amplifier in antiphase: twice the swing from the same rails.' },
      { kind: 'number', key: 'vsup', symbol: 'V_S', label: 'Supply rail', unit: 'V', solvable: true, min: 1e-6, max: 1e6, onUnsolve: (_s: any, r: any) => { r.solveFor = 'vrms'; }, help: '±V for split rails, Vcc for a single supply, under load.' },
      { kind: 'number', key: 'vdrop', symbol: 'V_od', label: 'Dropout', unit: 'V', min: 0, max: 100, limitNote: 'The dropout is how far the output’s peak stays below the rail, so it is 0 V or more.', help: 'Rail minus the output’s clip level at the load current (data-sheet output swing): about 1 V for rail-to-rail op-amps, 3–4 V for older output stages.' },
      { kind: 'number', key: 'ilim', symbol: 'I_lim', label: 'Current limit', unit: 'A', optional: true, zeroHint: 'none', min: 1e-4, max: 100, help: 'Optional: peak output current (short-circuit or rated output current). Low-impedance headphones often hit it before the voltage swing.' },
      { kind: 'number', key: 'rout', symbol: 'R_out', label: 'Output impedance', units: withDefault(U_OHM, 'Ω'), unitKey: 'routUnit', min: 0, max: 1e5, limitNote: 'An output impedance is a resistance, so it is 0 Ω or more.', help: 'Source impedance seen by the headphone: the amplifier’s own plus any series resistor (both legs added for a balanced output).' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fW = (p: number, d = 4) => si(p, 'W', d);
const fA = (i: number) => si(i, 'A', 3);
const fR = (r: number, d = 3) => si(r, 'Ω', d);
const fDb = (x: number, d = 1, u = 'dB') => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)} ${u}`;
const fTime = (h: number) => (h >= 1 ? `${h < 10 ? h.toFixed(1) : h.toFixed(0)} h` : h * 60 >= 1 ? `${(h * 60).toFixed(h * 60 < 10 ? 1 : 0)} min` : `${(h * 3600).toFixed(h * 3600 < 10 ? 1 : 0)} s`);

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number, such as 300, 97 or 0.25.`]);
  return v;
}

export function compute(st: HpState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

const LEVEL = 'A headphone turns voltage into sound pressure in proportion, so every doubling of the voltage adds 6 dB SPL:';
const LEVEL_EQ = { eq: 'L = S_V + 20·log₁₀(V_HP / 1 V)' };

function run(st: HpState): CalcReport {
  const s: HpState = { ...st };
  if (!['vrms', 'spl', 'vsup'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the voltage, the average level or the supply rail to choose what to solve for.']);
  const z = finite('Impedance', s.z);
  if (!(z > 0)) throw new InputError('Impedance must be more than 0.', ['The impedance is the headphone’s nominal resistance, 16–600 Ω for most models. 0 Ω would be a short circuit across the amplifier.']);
  const cfDb = finite('Crest factor', s.cf);
  if (cfDb < 0) throw new InputError('Crest factor cannot be negative.', ['The crest factor is the ratio of a signal’s peak to its rms value, and a peak is never below the rms, so it is 0 dB or more: 3.01 dB for a sine, 8–20 dB for music.']);
  const vdrop = finite('Dropout', s.vdrop);
  if (vdrop < 0) throw new InputError('Dropout cannot be negative.', ['The dropout is how far the output’s peak swing stays below the supply rail, so it is 0 V or more.']);
  const rout = finite('Output impedance', s.rout);
  if (rout < 0) throw new InputError('Output impedance cannot be negative.', ['The output impedance is the resistance in series with the headphone, so it is 0 Ω or more.']);
  const ilim = s.ilim == null ? null : finite('Current limit', s.ilim);
  if (ilim != null && !(ilim > 0)) throw new InputError('Current limit must be more than 0.', ['The current limit is the most current the output can deliver. Leave the box blank if there is none to consider.']);
  const zpk = s.zpk == null ? null : finite('Peak impedance', s.zpk);
  if (zpk != null && !(zpk > 0)) throw new InputError('Peak impedance must be more than 0.', ['The peak impedance is the headphone’s impedance at its bass resonance, usually 1–3 times the nominal value. Leave the box blank if you do not know it.']);
  const topo: Topology = s.topology === 'btl' ? 'btl' : 'se';
  const sup: Supply = s.supply === 'single' ? 'single' : 'split';

  // ── sensitivity in both forms
  const sensAs: SensAs = s.sensAs === 'mw' ? 'mw' : 'v';
  const sV = sensAs === 'v' ? finite('Sensitivity (dB/V)', s.sensV) : sensVFromMw(finite('Sensitivity (dB/mW)', s.sensMw), z);
  const sMw = sensMwFromV(sV, z);
  s.sensV = sV;
  s.sensMw = sMw;

  // ── solve: closed-form inverses of L = S_V + 20·log₁₀ V (exact round trip)
  let vr: number;
  let L: number;
  if (s.solveFor === 'spl') {
    const driveAs: DriveAs = s.driveAs === 'p' ? 'p' : 'v';
    if (driveAs === 'p') {
      const p = finite('Power', s.pw);
      if (!(p > 0)) throw new InputError('Power must be more than 0.', [LEVEL, LEVEL_EQ, 'With no drive there is no sound. Enter the average power into the headphone.']);
      vr = Math.sqrt(p * z);
    } else {
      vr = finite('Voltage', s.vrms);
      if (!(vr > 0)) throw new InputError('Voltage must be more than 0.', [LEVEL, LEVEL_EQ, 'With no drive there is no sound. Enter the rms voltage across the headphone.']);
    }
    L = splAt(vr, sV);
  } else {
    L = finite('Average level', s.spl);
    vr = vFor(L, sV);
    if (vr > 1000)
      return failReport(ID, `The average level (${fDb(L, 1, 'dB SPL')}) needs ${fV(vr, 3)} at the headphones, more than the 1 kV this calculator accepts.`, [
        LEVEL,
        { eq: `V_HP = 10^((L − S_V)/20) = 10^((${L.toFixed(1)} − ${sV.toFixed(1)})/20) = ${fV(vr, 3)}` },
        `No headphone amplifier comes near this; headphone levels are 70–110 dB SPL and sensitivities 85–125 dB/mW. Check the level, and whether the sensitivity was typed in the right form (dB/mW or dB/V).`,
      ], { solveFor: s.solveFor });
  }
  s.spl = L;
  s.vrms = vr;
  s.pw = (vr * vr) / z;

  const cf = 10 ** (cfDb / 20);
  const vpk = vr * cf;
  const ipk = vpk / z;
  const pavg = (vr * vr) / z;
  const psine = (vpk * vpk) / (2 * z);
  const div = divider(z, rout);
  const vsrcPk = vpk / div;
  const railNeed = railFor(vsrcPk, vdrop, topo, sup);
  const railText = (v: number) => (sup === 'split' ? `±${fV(v, 3)}` : fV(v, 3));

  // A current limit below the peak current is not an error in the rail solve: the rail for the swing still exists,
  // and the clipping warning below says that no rail can lift the current limit.

  const rail = s.solveFor === 'vsup' ? railNeed : finite('Supply rail', s.vsup);
  if (!(rail > 0)) throw new InputError('Supply rail must be more than 0.', ['The supply rail is the voltage the output swings within. With 0 V there is no swing.']);
  s.vsup = rail;
  const lim = ampLimit(rail, vdrop, z, rout, ilim, topo, sup);
  const vmax = lim.vPk;
  const lMaxSine = vmax > 0 ? splAt(vmax / Math.SQRT2, sV) : null;
  const lMaxProg = vmax > 0 ? splAt(vmax / cf, sV) : null;
  const headroom = vmax > 0 ? 20 * Math.log10(vmax / vpk) : null;
  const clips = vmax < vpk * (1 - 1e-9);
  const lossDb = 20 * Math.log10(div);
  const dev = zpk != null ? deviationDb(z, zpk, rout) : null;
  const hours = nioshHours(L);

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const { warnings, notes } = report;
  const item = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const driveAs: DriveAs = s.driveAs === 'p' ? 'p' : 'v';
  const vCard = item('vrms', 'Voltage at the headphone', vr, 'V', `${fV(vr)} rms`, { symbol: 'V_HP', note: `average level; peaks ${fV(vpk, 3)}` });
  const pCard = item('pw', 'Average power', pavg, 'W', fW(pavg), { symbol: 'P_HP', note: `${fDb(10 * Math.log10(pavg / 1e-3), 1, 'dBm')}` });
  const lCard = item('spl', 'Average level', L, 'dB SPL', fDb(L, 1, 'dB SPL'), { symbol: 'L', note: `peaks ${fDb(L + cfDb, 1, 'dB SPL')}` });
  const railCard = item('vsup', `Supply rail${sup === 'split' ? 's' : ''} needed`, rail, 'V', railText(rail), { symbol: 'V_S', note: `${fV(vdrop, 3)} dropout, ${topo === 'btl' ? 'balanced' : 'single-ended'}` });
  const g = (name: string) => ({ group: name });

  const results: ResultItem[] = [];
  if (s.solveFor === 'spl') {
    results.push({ ...lCard, primary: true, solved: true });
    results.push({ ...(driveAs === 'v' ? pCard : vCard), solved: true, ...g('Drive') });
  } else if (s.solveFor === 'vrms') {
    results.push({ ...(driveAs === 'v' ? vCard : pCard), primary: true, solved: true });
    results.push({ ...(driveAs === 'v' ? pCard : vCard), solved: true, ...g('Drive') });
  } else {
    results.push({ ...railCard, primary: true, solved: true });
    results.push({ ...vCard, solved: true, ...g('Drive') }, { ...pCard, solved: true, ...g('Drive') });
  }
  results.push(item('vpk', 'Peak voltage needed', vpk, 'V', fV(vpk), { symbol: 'V_pk', primary: true, note: `${fV(vpk / Math.SQRT2, 3)} rms as a sine` }));
  results.push(item('psine', 'Sine power rating needed', psine, 'W', fW(psine), { symbol: 'P_sine', primary: true, note: `peak current ${fA(ipk)}` }));
  if (s.solveFor !== 'vsup')
    results.push(item('lMaxProg', 'Max average level, this amp', lMaxProg, 'dB SPL', lMaxProg != null ? fDb(lMaxProg, 1, 'dB SPL') : 'none', { symbol: 'L_max', primary: true, tone: clips ? 'fail' : '', note: lMaxProg != null ? `at ${fDb(cfDb, 1)} crest factor · ${lim.limitedBy === 'current' ? 'current-limited' : 'swing-limited'}` : 'dropout ≥ rail' }));
  results.push(
    item('ipk', 'Peak current', ipk, 'A', fA(ipk), { symbol: 'I_pk', ...g('Drive') }),
    item('lpk', 'Peak level', L + cfDb, 'dB SPL', fDb(L + cfDb, 1, 'dB SPL'), { ...g('Drive'), note: 'average + crest factor' }),
    item('vsrc', 'Amplifier output, unloaded', vr / div, 'V', `${fV(vr / div, 4)} rms · ${fV(vsrcPk, 3)} peak`, { symbol: 'V_s', ...g('Drive'), note: 'before the output impedance' }),
    item(sensAs === 'v' ? 'sensMw' : 'sensV', sensAs === 'v' ? 'Sensitivity per mW' : 'Sensitivity per volt', sensAs === 'v' ? sMw : sV, sensAs === 'v' ? 'dB/mW' : 'dB/V', sensAs === 'v' ? fDb(sMw, 2, 'dB SPL/mW') : fDb(sV, 2, 'dB SPL/V'), { ...g('Headphones'), note: `at ${fR(z)}` }),
    item('v1mw', 'Voltage for 1 mW', Math.sqrt(1e-3 * z), 'V', fV(Math.sqrt(1e-3 * z), 4), { ...g('Headphones') }),
  );
  if (s.solveFor !== 'vsup') results.push(item('railNeed', 'Rail needed for the peaks', railNeed, 'V', railText(railNeed), { ...g('Amplifier'), note: `have ${railText(rail)}` }));
  results.push(
    item('vmax', 'Max clean peak at the headphone', vmax, 'V', fV(vmax, 4), { ...g('Amplifier'), note: lim.limitedBy === 'current' ? `current limit ${fA(ilim!)} × ${fR(z)}` : `swing ${fV(Math.max(lim.vsrcPk, 0), 3)} through R_out` }),
    item('lMaxSine', 'Max sine level', lMaxSine, 'dB SPL', lMaxSine != null ? fDb(lMaxSine, 1, 'dB SPL') : 'none', { ...g('Amplifier'), note: lMaxSine != null ? `${fW((vmax * vmax) / (2 * z), 3)} sine into the headphone` : '' }),
    item('headroom', 'Headroom above the peaks', headroom, 'dB', headroom != null ? fDb(headroom, 1) : 'none', { ...g('Amplifier'), tone: clips ? 'fail' : '' }),
    item('lossDb', 'Level lost in R_out', lossDb, 'dB', fDb(lossDb, 2), { ...g('Output impedance'), note: `${fR(rout)} into ${fR(z)}` }),
    item('df', 'Damping factor', rout > 0 ? z / rout : null, '', rout > 0 ? (z / rout).toPrecision(3) : '∞ (R_out = 0)', { symbol: 'DF', ...g('Output impedance'), note: 'Z / R_out' }),
  );
  if (dev != null) results.push(item('dev', 'Response change at Z_pk', dev, 'dB', fDb(dev, 2), { ...g('Output impedance'), note: `${fR(zpk!)} peak vs ${fR(z)} nominal` }));
  results.push(item('niosh', 'NIOSH daily limit at this level', hours, 'h', fTime(hours), { ...g('Exposure'), note: '85 dB(A) for 8 h, halved per +3 dB' }));
  report.results = results;

  // ── warnings (each says what to do) and notes
  if (vmax <= 0) warnings.push(`The dropout (${fV(vdrop, 3)}) uses up the whole ${railText(rail)} rail: the output cannot swing at all. Raise the rail or use an amplifier with less dropout.`);
  else if (clips) warnings.push(`The amplifier clips: the peaks need ${fV(vpk, 3)} at the headphone but it gives ${fV(vmax, 3)} (${lim.limitedBy === 'current' ? `current limit ${fA(ilim!)}` : 'voltage swing'}), ${fDb(-headroom!, 1)} short. ${lim.limitedBy === 'current' ? 'No rail can lift a current limit: use an amplifier with more output current or headphones of higher impedance' : `Raise the rail to ${railText(railNeed)}, use a balanced output`}, or lower the level.`);
  if (s.solveFor === 'vsup' && rail > 40) warnings.push(`A ${railText(rail)} rail is beyond headphone-amplifier ICs (the TPA6120A2 is rated to ±15 V, the OPA1622 to ±18 V): lower the level or the output impedance, or use more sensitive headphones.`);
  if (sMw < 80 || sMw > 130) warnings.push(`A sensitivity of ${fDb(sMw, 1, 'dB SPL/mW')} (${fDb(sV, 1, 'dB SPL/V')}) is outside the usual 80–130 dB/mW: check whether the data sheet quotes it per mW or per volt.`);
  if (L > 85) notes.push(`Exposure: NIOSH recommends at most 85 dB(A) for 8 h a day, halving the time for every 3 dB more; at ${fDb(L, 0, 'dB')} that is ${fTime(hours)}. Headphone SPL here is unweighted and taken at 1 kHz, where A-weighting is 0 dB.`);
  if (cfDb < 3.0103 - 1e-9) notes.push('A crest factor below 3.01 dB (a sine) means a square-like signal: real music is 8–20 dB.');
  if (dev != null && rout === 0) notes.push('With R_out = 0 the impedance peak changes nothing: the amplifier holds the voltage.');
  notes.push('Sensitivity is a single 1 kHz figure: the level at other frequencies follows the headphone’s response, and the impedance is treated as resistive at the nominal value.');

  report.summary = `${fR(z)} · ${fDb(sV, 1, 'dB/V')} (${fDb(sMw, 1, 'dB/mW')}) · ${fDb(L, 1, 'dB SPL')} average, CF ${fDb(cfDb, 1)} · ${fV(vr, 3)} rms, ${fV(vpk, 3)} peak`;
  report.details = { L, cfDb, sV, sMw, vr, vpk, ipk, pavg, psine, div, vsrcPk, railNeed, rail, vmax, vSwing: lim.vSwing, vCurrent: Number.isFinite(lim.vCurrent) ? lim.vCurrent : null, limitedBy: lim.limitedBy, lMaxSine, lMaxProg, headroom, lossDb, dev, hours };
  report.graphs = graphs(z, sV, vr, vpk, vmax, L, cfDb, rout, zpk);
  return report;
}

function logspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
}

function graphs(z: number, sV: number, vr: number, vpk: number, vmax: number, L: number, cfDb: number, rout: number, zpk: number | null): GraphSpec[] {
  // 1 — SPL vs rms voltage at the headphone, with the amplifier's sine and programme limits
  const cf = 10 ** (cfDb / 20);
  const vLimSine = vmax / Math.SQRT2;
  const vLimProg = vmax / cf;
  const lo = Math.min(vr, vLimProg > 0 ? vLimProg : vr) / 100;
  const hi = Math.max(vpk, vLimSine > 0 ? vLimSine : vpk) * 10;
  const xs = logspace(lo, hi, 161);
  const splGraph: GraphSpec = {
    id: 'spl-vs-voltage',
    title: 'Level vs drive voltage',
    subtitle: `${fDb(sV, 1, 'dB SPL/V')} into ${fR(z)}; the amplifier clips beyond its limits`,
    x: { label: 'Voltage at the headphone (rms)', unit: 'V', log: true },
    y: [{ id: 'l', label: 'Sound pressure level', unit: 'dB SPL' }],
    series: [{ label: 'SPL (rms)', x: xs, y: xs.map((v) => splAt(v, sV)), axis: 'l', color: '#1f4e5f', width: 2.2 }],
    hlines: [{ value: 85, label: '85 dB (NIOSH 8 h)', axis: 'l', color: '#9a8f7a', dash: [2, 3] }],
    vlines: [
      ...(vmax > 0 ? [{ value: vLimProg, label: `clip at CF ${cfDb.toFixed(0)} dB`, color: '#8b1e1e', dash: [5, 4] }] : []),
      ...(vmax > 0 && cfDb > 3.02 ? [{ value: vLimSine, label: 'sine clip', color: '#c47b17', dash: [5, 4] }] : []),
    ],
    markers: [{ x: vr, y: L, axis: 'l', label: fDb(L, 1, 'dB') }],
  };

  // 2 — the output impedance: level lost and response change vs R_out
  const rs = logspace(0.01, Math.max(1000, rout * 10, z * 10), 161);
  const zp = zpk ?? null;
  const rGraph: GraphSpec = {
    id: 'rout',
    title: 'Output impedance effect',
    subtitle: zp != null ? `Level lost at ${fR(z)} and ${fR(zp)}, and their difference (the response change)` : `Level lost at ${fR(z)}; enter a peak impedance to see the response change`,
    x: { label: 'Output impedance R_out', unit: 'Ω', log: true },
    y: [{ id: 'd', label: 'Level change', unit: 'dB' }],
    series: [
      { label: `loss at ${fR(z)}`, x: rs, y: rs.map((r) => 20 * Math.log10(divider(z, r))), axis: 'd', color: '#1f4e5f', width: 2 },
      ...(zp != null
        ? [
            { label: `loss at ${fR(zp)}`, x: rs, y: rs.map((r) => 20 * Math.log10(divider(zp, r))), axis: 'd', color: '#4f8a8b', width: 1.5, dash: [4, 3] },
            { label: 'response change', x: rs, y: rs.map((r) => deviationDb(z, zp, r)), axis: 'd', color: '#c47b17', width: 2.2 },
          ]
        : []),
    ],
    vlines: rout > 0 ? [{ value: rout, label: `R_out ${fR(rout)}`, color: '#9a8f7a' }] : [],
    legend: 'below',
  };
  return [splGraph, rGraph];
}

const known = <T extends string>(name: string, ok: readonly T[]) => (raw: unknown): T => {
  const v = String(raw) as T;
  if (!ok.includes(v)) throw new InputError(`${name} must be one of ${ok.map((o) => JSON.stringify(o)).join(', ')}.`, [`${name} chooses how the value is entered; it accepts only ${ok.map((o) => JSON.stringify(o)).join(', ')}.`]);
  return v;
};

/** A preset label stays only while its values are untouched. */
function sync(s: HpState): void {
  const h = HEADPHONES[s.hp];
  if (h) {
    const sens = h.sensAs === 'v' ? s.sensV : s.sensMw;
    if (s.z !== h.z || s.sensAs !== h.sensAs || Math.abs(sens - h.sens) > 1e-9) s.hp = 'custom';
  }
  const a = AMPS[s.amp];
  if (a && (s.supply !== a.supply || s.topology !== a.topology || Math.abs(s.vsup - a.vsup) > 1e-9 || s.vdrop !== a.vdrop || s.ilim !== a.ilim || s.rout !== a.rout)) s.amp = 'custom';
}

export const def: CalcDef<HpState> = {
  id: ID,
  version: '0.1.0',
  method:
    'L = S_V + 20·log₁₀ V = S_mW + 10·log₁₀(P/1 mW), S_V = S_mW + 10·log₁₀(1000 Ω/Z) (TI OPA1622 data sheet SBOS727B §9.2 eq. 6–7); programme peaks V·CF; source divider Z/(Z + R_out) and its change at the impedance peak; amplifier swing from the rails (dropout, SE/bridged, split/single as the power-amplifier page) capped by I_lim·Z; TPA6120A2 (SLOS431B) and OPA1622 limits from their data sheets; exposure per NIOSH 98-126 (85 dB(A), 8 h, 3 dB exchange).',
  fields,
  defaults,
  solve: {
    default: 'vrms',
    analysis: 'spl',
    options: [
      { key: 'vrms', label: 'Voltage and power for a listening level' },
      { key: 'spl', label: 'Level from a drive voltage or power' },
      { key: 'vsup', label: 'Supply rail for the programme peaks' },
    ],
  },
  controls: {
    sensAs: known('sensAs', ['mw', 'v'] as const),
    driveAs: known('driveAs', ['v', 'p'] as const),
  },
  sync,
  compute,
  examples: [
    { id: 'hd600-tpa6120', label: 'HD 600 on a TPA6120A2: drive for 85 dB SPL, 20 dB crest factor', state: defaults() },
    { id: 'opa1622-150mw', label: 'OPA1622 data sheet: 150 mW sine into 32 Ω at 95 dB/mW (level)', state: { solveFor: 'spl', hp: 'custom', z: 32, sensAs: 'mw', sensMw: 95, zpk: null, cf: 3.0103, driveAs: 'p', pw: 0.15, amp: 'opa1622', ...AMPS.opa1622 } },
    { id: 'm50x-current', label: 'ATH-M50x on an OPA1622 at ±15 V: current-limited maximum', state: { solveFor: 'vrms', hp: 'm50x', z: 38, sensAs: 'mw', sensMw: 99, zpk: null, spl: 100, cf: 20, driveAs: 'v', amp: 'opa1622', ...AMPS.opa1622 } },
    { id: 'dt770-rail', label: 'DT 770 PRO 250 Ω: single-supply rail for 115 dB SPL peaks (solve rail)', state: { solveFor: 'vsup', hp: 'dt770', z: 250, sensAs: 'mw', sensMw: 96, zpk: null, spl: 95, cf: 20, driveAs: 'v', amp: 'custom', supply: 'single', topology: 'se', vsup: 5, vdrop: 0.3, ilim: null, rout: 1 } },
    { id: 'rout-120', label: '32 Ω headphone with a 64 Ω resonance on a 120 Ω output (response change)', state: { solveFor: 'vrms', hp: 'custom', z: 32, sensAs: 'mw', sensMw: 100, zpk: 64, spl: 80, cf: 15, driveAs: 'v', amp: 'custom', supply: 'split', topology: 'se', vsup: 15, vdrop: 1.5, ilim: 0.1, rout: 120 } },
  ],
};
