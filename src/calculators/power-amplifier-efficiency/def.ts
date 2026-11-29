/** Power amplifier efficiency — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { type PaClass, classAngle, classMaxEff, conduction, dbmToW, etaABackoff, etaBBackoff, rayleighAvgEff, stage, wToDbm } from './model';

export const ID = 'rf/power-amplifier-efficiency';

export type SolveKey = 'pae' | 'idc' | 'pout' | 'gain';

export interface PaState {
  solveFor: SolveKey;
  cls: PaClass;
  /** conduction angle, degrees (class AB and C) */
  theta: number;
  /** output power, dBm */
  pout: number;
  /** power gain, dB */
  gain: number;
  vdc: number;
  idc: number;
  /** power-added efficiency, % (result, or the target when solving) */
  pae: number;
  driver: boolean;
  /** driver gain, dB */
  gd: number;
  /** driver DC power, W */
  pdcd: number;
  /** output back-off, dB */
  obo: number;
  /** signal peak-to-average power ratio, dB */
  papr: number;
}

/** A 10 W class-AB GaN stage on 28 V: 40 dBm out, 15 dB gain, 0.75 A. */
export const defaults = (): PaState => ({
  solveFor: 'pae',
  cls: 'AB',
  theta: 240,
  pout: 40,
  gain: 15,
  vdc: 28,
  idc: 0.75,
  pae: 46.11,
  driver: false,
  gd: 20,
  pdcd: 1.5,
  obo: 6,
  papr: 8,
});

const CLASSES: { value: PaClass; label: string }[] = [
  { value: 'A', label: 'A (360°)' },
  { value: 'AB', label: 'AB (180–360°)' },
  { value: 'B', label: 'B (180°)' },
  { value: 'C', label: 'C (below 180°)' },
  { value: 'F3', label: 'F, 3rd harmonic only' },
  { value: 'F', label: 'F, all harmonics (ideal)' },
  { value: 'E', label: 'E (ideal switch)' },
];
const CLASS_NAME: Record<PaClass, string> = { A: 'class A', AB: 'class AB', B: 'class B', C: 'class C', E: 'ideal class E', F: 'ideal class F', F3: 'class F (3rd harmonic)' };

const fW = (w: number, d = 4) => si(w, 'W', d);
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)} %`;
const fDbm = (p: number) => `${p.toFixed(2)} dBm`;
/** A typed or solved PAE for text: 4 significant digits (49.77 %, not 49.77245330810547 %). */
const fPae = (p: number) => `${+p.toPrecision(4)} %`;

/** A class switch keeps the angle inside the class's range (AB 180…360°, C below 180°). */
function setClass(v: PaClass, s: any): void {
  if (v === 'AB' && !(s.theta >= 180 && s.theta <= 360)) s.theta = 240;
  if (v === 'C' && !(s.theta <= 180)) s.theta = 150;
}

/**
 * Switching the driver on: if its DC power could not supply this PA's drive (P_in ≤ P_DC,drv + P_in/G_drv),
 * give it the DC power of a 30 % efficient driver instead of a red error.
 */
function addDriver(on: boolean, s: any): void {
  if (!on) return;
  const pin = dbmToW(s.pout - s.gain);
  if (Number.isFinite(pin) && !(s.pdcd >= pin * (1 - 10 ** (-s.gd / 10)))) s.pdcd = +(pin / 0.3).toPrecision(3);
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Amplifier',
    fields: [
      { kind: 'select', key: 'cls', label: 'Class', options: CLASSES, apply: setClass, help: 'Sets the theoretical maximum efficiency the measured figures are compared with. A, AB, B and C differ by the conduction angle (the part of each cycle the transistor conducts); E and F are switching or harmonic-tuned classes.' },
      { kind: 'number', key: 'theta', symbol: 'θ_c', label: 'Conduction angle', suffix: '°', min: 1, max: 360, visible: (s) => s.cls === 'AB' || s.cls === 'C', limitNote: 'The conduction angle is the part of each 360° RF cycle during which the transistor conducts: 360° is class A, 180° class B.', help: 'Part of each RF cycle the drain current flows: class AB between 180° and 360°, class C below 180°. Set by the gate bias relative to the threshold and by the drive level.' },
      { kind: 'number', key: 'pout', symbol: 'P_out', label: 'Output power', suffix: 'dBm', min: -30, max: 90, solvable: true, help: 'RF power delivered to the load at the fundamental (average power for a modulated signal). 30 dBm = 1 W, 40 dBm = 10 W, 50 dBm = 100 W. When solved: the output that reaches the target PAE at this DC power and gain.' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Power gain', suffix: 'dB', min: -30, max: 60, solvable: true, help: 'Output power over input (drive) power, P_out − P_in in dB, at this operating point (compressed gain near saturation). When solved: the gain that reaches the target PAE.' },
      { kind: 'number', key: 'vdc', symbol: 'V_DC', label: 'Supply voltage', unit: 'V', min: 0.01, max: 1e4, limitNote: 'The amplifier needs a positive drain or collector supply to deliver power.', help: 'Drain (collector) supply voltage: 3.4–5 V for handset PAs, 28–50 V for GaN and LDMOS.' },
      { kind: 'number', key: 'idc', symbol: 'I_DC', label: 'Supply current', unit: 'A', min: 1e-6, max: 1e4, solvable: true, limitNote: 'An amplifier delivering RF power always draws some current from its supply.', help: 'Average DC current drawn from V_DC at this output (bias plus the drive-dependent part). When solved: the current that gives the target PAE.' },
      { kind: 'number', key: 'pae', symbol: 'PAE', label: 'Power-added eff.', suffix: '%', min: -1e6, max: 100, solvable: true, help: '(P_out − P_in) / P_DC. Solved by default; type a target here and click ◎ on the current, output power or gain to solve for it.' },
    ],
  },
  {
    kind: 'section',
    title: 'Driver stage',
    fields: [
      { kind: 'toggle', key: 'driver', label: 'Include a driver', on: 'Yes', off: 'No', apply: addDriver, help: 'Adds the stage that drives this PA, for the overall line-up efficiency and the total heat.' },
      { kind: 'number', key: 'gd', symbol: 'G_drv', label: 'Driver gain', suffix: 'dB', min: 0, max: 60, visible: (s) => s.driver, help: 'Gain of the driver: its input is P_in − G_drv.' },
      { kind: 'number', key: 'pdcd', symbol: 'P_DC,drv', label: 'Driver DC power', unit: 'W', min: 0, max: 1e5, visible: (s) => s.driver, help: 'DC power the driver draws (supply voltage × current).' },
    ],
  },
  {
    kind: 'section',
    title: 'Back-off (ideal A and B)',
    fields: [
      { kind: 'number', key: 'obo', symbol: 'OBO', label: 'Output back-off', suffix: 'dB', min: 0, max: 40, help: 'How far below its maximum (saturated) output power an ideal class A or B stage runs, for its efficiency there.' },
      { kind: 'number', key: 'papr', symbol: 'PAPR', label: 'Signal PAPR', suffix: 'dB', min: 0, max: 20, help: 'Peak-to-average power ratio of the signal (OFDM: about 8–10 dB after crest-factor reduction). The average efficiency assumes a Rayleigh envelope (many carriers) with the peak at saturation.' },
    ],
  },
];

function finite(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

const EFF_EQ = { eq: 'PAE = (P_out − P_in) / P_DC' };
const PAE_WHY = 'Power-added efficiency counts only the RF power the amplifier adds: the output minus the drive, divided by the DC power it draws:';

export function compute(st: PaState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: PaState): CalcReport {
  const s: PaState = { ...st };
  const solving = s.solveFor;
  if (!['pae', 'idc', 'pout', 'gain'].includes(solving)) throw new InputError(`Unknown solve-for choice "${String(solving)}".`, ['Click ◎ beside the PAE, the supply current, the output power or the gain.']);
  if (!CLASSES.some((c) => c.value === s.cls)) throw new InputError(`Unknown amplifier class "${String(s.cls)}".`, ['Choose one of the classes in the list.']);
  for (const [k, n] of [['vdc', 'Supply voltage'], ['obo', 'Output back-off'], ['papr', 'Signal PAPR'], ['theta', 'Conduction angle']] as const) finite(n, s[k]);
  if (solving !== 'pout') finite('Output power', s.pout);
  if (solving !== 'gain') finite('Power gain', s.gain);
  if (solving !== 'idc') finite('Supply current', s.idc);
  if (solving !== 'pae') finite('Power-added efficiency', s.pae);
  if (!(s.vdc > 0)) throw new InputError('Supply voltage must be more than 0.', ['The amplifier turns DC power from its supply into RF power, so it needs a positive supply voltage.']);
  if (s.cls === 'AB' && !(s.theta >= 180 && s.theta <= 360))
    throw new InputError(`A class AB conduction angle must be between 180° and 360° (not ${s.theta}°).`, ['Class AB sits between class B, where the transistor conducts for exactly half the cycle (180°), and class A, where it conducts all the time (360°).', 'To fix it, enter an angle between 180° and 360°, or choose class A, B or C.']);
  if (s.cls === 'C' && !(s.theta > 0 && s.theta <= 180))
    throw new InputError(`A class C conduction angle must be 180° or less (not ${s.theta}°).`, ['In class C the transistor is biased below its threshold, so it conducts for less than half of each cycle.', 'To fix it, enter an angle below 180°, or choose class AB or A.']);
  if (s.driver) {
    finite('Driver gain', s.gd);
    finite('Driver DC power', s.pdcd);
    if (!(s.pdcd >= 0)) throw new InputError('Driver DC power cannot be negative.', ['The driver draws DC power from its supply; enter 0 to leave it out.']);
  }
  const noSol = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: solving });

  // ── solve
  const vdc = s.vdc;
  if (solving === 'idc' || solving === 'pout' || solving === 'gain') {
    if (!(s.pae > 0)) throw new InputError('The target power-added efficiency must be more than 0 %.', [PAE_WHY, EFF_EQ, 'A target of 0 % or less means the amplifier adds no power, so there is nothing to solve. Enter the PAE you want, such as 50 %.']);
  }
  const paeT = s.pae / 100;
  if (solving === 'idc') {
    if (!(s.gain > 0)) return noSol(`With a gain of ${s.gain} dB the amplifier adds no power, so no supply current gives a positive PAE.`, [PAE_WHY, EFF_EQ, 'At 0 dB gain or less the output is not larger than the drive, so P_out − P_in is zero or negative. To fix it, enter the gain the stage really has (more than 0 dB).']);
    const pout = dbmToW(s.pout);
    const pin = pout / 10 ** (s.gain / 10);
    s.idc = (pout - pin) / (paeT * vdc);
  } else if (solving === 'pout') {
    if (!(s.gain > 0)) return noSol(`With a gain of ${s.gain} dB the amplifier adds no power, so no output power gives a positive PAE.`, [PAE_WHY, EFF_EQ, 'To fix it, enter the gain the stage really has (more than 0 dB).']);
    const pdc = vdc * s.idc;
    const pout = (paeT * pdc) / (1 - 10 ** (-s.gain / 10));
    s.pout = wToDbm(pout);
  } else if (solving === 'gain') {
    const pout = dbmToW(s.pout);
    const pdc = vdc * s.idc;
    const added = paeT * pdc;
    if (!(added < pout))
      return noSol(`The target PAE (${fPae(s.pae)}) is at or above the drain efficiency (${pct(pout / pdc)}), which no finite gain can reach.`, [
        PAE_WHY,
        EFF_EQ,
        `Even with infinite gain (no drive power) the PAE only reaches the drain efficiency P_out / P_DC = ${fW(pout)} / ${fW(pdc)} = ${pct(pout / pdc)}.`,
        'To fix it, lower the target PAE below the drain efficiency, raise the output power or lower the supply current.',
      ]);
    s.gain = 10 * Math.log10(pout / (pout - added));
  }

  const pout = dbmToW(s.pout);
  const pin = pout / 10 ** (s.gain / 10);
  const pinDbm = s.pout - s.gain;
  const pdc = vdc * s.idc;
  const m = stage({ pout, pin, pdc });
  if (solving === 'pae') s.pae = m.pae * 100;
  if (m.pdiss < -1e-9 * pdc)
    return noSol(`The output power (${fW(pout)}) is more than the DC power (${fW(pdc)}) plus the drive power (${fW(pin)}) put together.`, [
      'An amplifier cannot create energy: everything it delivers to the load comes from its supply and from the drive signal, and the rest becomes heat.',
      { eq: `P_out ≤ P_DC + P_in = ${fW(pdc)} + ${fW(pin)} = ${fW(pdc + pin)}` },
      `To fix it, check the output power, the gain and the supply current for a slip: at ${si(vdc, 'V', 3)} the stage must draw at least ${si((pout - pin) / vdc, 'A', 3)}.`,
    ]);
  const pdiss = Math.max(m.pdiss, 0);
  // driver
  const pinDrv = s.driver ? pin / 10 ** (s.gd / 10) : pin;
  const pdcDrv = s.driver ? s.pdcd : 0;
  const pdissDrv = s.driver ? pdcDrv + pinDrv - pin : 0;
  if (s.driver && pdissDrv < -1e-9 * Math.max(pin, 1e-30))
    return noSol(`The driver would have to deliver ${fW(pin)} from only ${fW(pdcDrv)} of DC power and ${fW(pinDrv)} of drive.`, [
      'The driver feeds this amplifier, so its output is the PA’s drive power. Like any amplifier, it cannot deliver more than its own DC power plus its input.',
      { eq: `P_in ≤ P_DC,drv + P_in / G_drv` },
      `To fix it, raise the driver DC power to at least ${fW(pin - pinDrv)} or check the PA gain.`,
    ]);
  const etaAll = pout / (pdc + pdcDrv + pinDrv);
  const theta = classAngle(s.cls, (s.theta * Math.PI) / 180);
  const etaMax = classMaxEff(s.cls, (s.theta * Math.PI) / 180);
  const cond = conduction(theta);
  const boA = etaABackoff(s.obo);
  const boB = etaBBackoff(s.obo);
  const avg = rayleighAvgEff(s.papr);

  // ── results
  const report: CalcReport = { ...emptyReport(ID), solveFor: solving };
  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const solvedItems: Record<SolveKey, ResultItem> = {
    pae: item('pae', 'Power-added efficiency', s.pae, '%', `${s.pae.toFixed(2)} %`, { symbol: 'PAE', note: '(P_out − P_in) / P_DC' }),
    idc: item('idc', 'Supply current', s.idc, 'A', si(s.idc, 'A', 4), { symbol: 'I_DC', note: `for PAE ${fPae(s.pae)} · P_DC = ${fW(pdc)}` }),
    pout: item('pout', 'Output power', s.pout, 'dBm', fDbm(s.pout), { symbol: 'P_out', note: `${fW(pout)} for PAE ${fPae(s.pae)}` }),
    gain: item('gain', 'Power gain', s.gain, 'dB', `${s.gain.toFixed(2)} dB`, { symbol: 'G', note: `drive ${fDbm(pinDbm)} for PAE ${fPae(s.pae)}` }),
  };
  const over = m.etaD > etaMax * (1 + 1e-9);
  const R: ResultItem[] = [{ ...solvedItems[solving], solved: true, primary: true }];
  R.push(item('etaD', 'Drain efficiency', m.etaD * 100, '%', pct(m.etaD, 2), { symbol: 'η_D', primary: true, tone: over ? 'warn' : '', note: `P_out / P_DC · ${CLASS_NAME[s.cls]} max ${pct(etaMax)}` }));
  R.push(item('pdc', 'DC power', pdc, 'W', fW(pdc), { symbol: 'P_DC', primary: true, note: `${si(vdc, 'V', 3)} × ${si(s.idc, 'A', 3)}` }));
  R.push(item('pdiss', 'Dissipated (heat)', pdiss, 'W', fW(pdiss), { symbol: 'P_diss', primary: true, note: 'P_DC + P_in − P_out' }));
  if (solving !== 'pae') R.push(item('paeAt', 'Power-added efficiency', m.pae * 100, '%', pct(m.pae, 2), { symbol: 'PAE', group: 'Efficiency' }));
  R.push(
    item('etaTot', 'Total efficiency', m.etaTot * 100, '%', pct(m.etaTot, 2), { symbol: 'η_tot', group: 'Efficiency', note: 'P_out / (P_DC + P_in)' }),
    item('etaMax', 'Class maximum (ideal)', etaMax * 100, '%', pct(etaMax, 2), { symbol: 'η_max', group: 'Efficiency', note: s.cls === 'AB' || s.cls === 'C' ? `θ_c = ${s.theta}°` : CLASS_NAME[s.cls] }),
    item('ofMax', 'Share of class maximum', m.etaD / etaMax * 100, '%', pct(m.etaD / etaMax), { group: 'Efficiency', tone: over ? 'warn' : '', note: 'η_D / η_max' }),
  );
  if (s.driver) R.push(item('etaAll', 'Line-up efficiency', etaAll * 100, '%', pct(etaAll, 2), { symbol: 'η_all', group: 'Efficiency', note: 'P_out / (P_DC + P_DC,drv + P_in,drv)' }));
  R.push(
    item('poutW', 'Output power', pout, 'W', fW(pout), { symbol: 'P_out', group: 'Power' }),
    item('pin', 'Drive power', pin, 'W', `${fW(pin)} (${fDbm(pinDbm)})`, { symbol: 'P_in', group: 'Power' }),
    item('padded', 'Added RF power', pout - pin, 'W', fW(pout - pin), { symbol: 'P_out − P_in', group: 'Power' }),
  );
  if (s.driver) {
    R.push(
      item('pinDrv', 'Driver input', pinDrv, 'W', `${fW(pinDrv)} (${wToDbm(pinDrv).toFixed(2)} dBm)`, { symbol: 'P_in,drv', group: 'Power' }),
      item('pdissDrv', 'Driver dissipation', pdissDrv, 'W', fW(Math.max(pdissDrv, 0)), { symbol: 'P_diss,drv', group: 'Power' }),
      item('heat', 'Total heat to remove', pdiss + Math.max(pdissDrv, 0), 'W', fW(pdiss + Math.max(pdissDrv, 0)), { group: 'Power', note: 'PA + driver' }),
    );
  }
  R.push(
    item('i1', 'Fundamental current / I_max', cond.i1, '', cond.i1.toFixed(4), { symbol: 'I_1/I_max', group: 'Conduction angle (ideal)', note: s.cls === 'E' || s.cls === 'F' || s.cls === 'F3' ? 'half-sine current' : 'truncated cosine' }),
    item('idcN', 'DC current / I_max', cond.idc, '', cond.idc.toFixed(4), { symbol: 'I_DC/I_max', group: 'Conduction angle (ideal)' }),
    item('prel', 'Output vs class A', 10 * Math.log10(2 * cond.i1), 'dB', `${(10 * Math.log10(2 * cond.i1)).toFixed(2)} dB`, { group: 'Conduction angle (ideal)', note: 'same I_max and V_DC' }),
    item('etaAbo', 'Class A at back-off', boA * 100, '%', pct(boA), { symbol: 'η_A', group: 'Back-off (ideal)', note: `${s.obo} dB below saturation` }),
    item('etaBbo', 'Class B at back-off', boB * 100, '%', pct(boB), { symbol: 'η_B', group: 'Back-off (ideal)', note: `${s.obo} dB below saturation` }),
    item('etaAavg', 'Class A average, PAPR', avg.a * 100, '%', pct(avg.a), { symbol: 'η̄_A', group: 'Back-off (ideal)', note: `Rayleigh envelope, ${s.papr} dB PAPR` }),
    item('etaBavg', 'Class B average, PAPR', avg.b * 100, '%', pct(avg.b), { symbol: 'η̄_B', group: 'Back-off (ideal)', note: `vs ${pct(etaBBackoff(s.papr))} at a constant ${s.papr} dB back-off` }),
  );
  report.results = R;

  // ── warnings and notes
  const W = report.warnings;
  if (over) W.push(`The drain efficiency (${pct(m.etaD)}) is above the ideal maximum of ${CLASS_NAME[s.cls]} (${pct(etaMax)}). Check the measured power and current, or the class: harmonic power counted as output, an uncalibrated power meter or a missing bias current inflate it.`);
  if (m.etaD > 1) W.push(`P_out exceeds P_DC: the drain efficiency is over 100 % because the drive power passes through to the output (${s.gain.toFixed(1)} dB gain). Use the PAE or the total efficiency for such low-gain stages.`);
  if (s.gain <= 0) W.push(`The gain is ${s.gain} dB: the stage adds no power, so the PAE is zero or negative. Check the gain, or treat the stage as a lossy element.`);
  else if (s.gain < 6) W.push(`Gain below 6 dB: the drive power is a large share of the output, so the PAE is well below the drain efficiency. A driver with more gain or a higher-gain device recovers it.`);
  const clip = Math.exp(-(10 ** (s.papr / 10)));
  if (clip > 0.01) W.push(`With ${s.papr} dB PAPR a Rayleigh envelope exceeds the peak ${(clip * 100).toFixed(1)} % of the time, so the average efficiency describes a heavily clipped signal. Use the PAPR of the real (crest-factor-reduced) signal, 7–10 dB for OFDM.`);
  if (s.cls !== 'A') report.notes.push('Back-off figures are for ideal class A and B with a fixed supply; AB, C, E and F stages lose efficiency in back-off in a similar way, unless the supply tracks the envelope or a Doherty or outphasing architecture is used.');
  report.notes.push('Dissipation assumes all RF power that does not reach the load (including harmonics absorbed in the device) becomes heat in the transistor and its matching networks.');
  report.notes.push('The class maximum assumes an ideal device: zero knee voltage, an ideal fundamental load and shorted (or ideally tuned) harmonics. Real devices reach 70–90 % of it.');

  report.summary = `${CLASS_NAME[s.cls]} · ${fW(pout)} out from ${fW(pdc)} DC · η_D ${pct(m.etaD)}, PAE ${pct(m.pae)} · ${fW(pdiss)} heat`;
  report.details = { pout, pin, pdc, etaD: m.etaD, pae: m.pae, etaTot: m.etaTot, pdiss, etaMax, theta, etaAll, avg, boA, boB };
  report.graphs = graphs(s, m.etaD, etaMax, theta);
  return report;
}

function graphs(s: PaState, etaD: number, etaMax: number, theta: number): GraphSpec[] {
  const deg = Array.from({ length: 360 }, (_, i) => i + 1);
  const eff = deg.map((d) => conduction((d * Math.PI) / 180).eta * 100);
  const prel = deg.map((d) => 10 * Math.log10(2 * conduction((d * Math.PI) / 180).i1));
  const thDeg = (theta * 180) / Math.PI;
  const tuned = s.cls === 'E' || s.cls === 'F' || s.cls === 'F3';
  const g1: GraphSpec = {
    id: 'conduction',
    title: 'Efficiency vs conduction angle',
    subtitle: 'Ideal reduced-conduction-angle amplifier (Cripps ch. 3)',
    x: { label: 'Conduction angle θ_c', unit: '°' },
    y: [
      { id: 'eta', label: 'Maximum drain efficiency', unit: '%', min: 0, max: 105 },
      { id: 'p', label: 'Output vs class A', unit: 'dB', side: 'right', min: -12, max: 2 },
    ],
    series: [
      { label: 'η_max', x: deg, y: eff, axis: 'eta', width: 2.2, color: '#1f4e5f' },
      { label: 'P_1 vs class A', x: deg, y: prel.map((v) => Math.max(v, -12)), axis: 'p', width: 1.4, color: '#c47b17', dash: [5, 3] },
    ],
    vlines: [{ value: 180, label: 'B', color: '#9a8f7a', dash: [2, 3] }, ...(tuned ? [] : [{ value: thDeg, label: `θ_c = ${thDeg.toFixed(0)}°`, color: '#4f8a8b' }])],
    hlines: [{ value: etaD * 100, label: `measured η_D ${(etaD * 100).toFixed(1)} %`, axis: 'eta', color: etaD > etaMax * (1 + 1e-9) ? '#8b1e1e' : '#2f7d4f', dash: [6, 4] }, ...(tuned ? [{ value: etaMax * 100, label: `${CLASS_NAME[s.cls]} ${(etaMax * 100).toFixed(1)} %`, axis: 'eta', color: '#6b5b95', dash: [3, 3] }] : [])],
    markers: tuned ? [] : [{ x: thDeg, y: etaMax * 100, axis: 'eta', label: `${(etaMax * 100).toFixed(1)} %` }],
    legend: 'below',
  };
  const xmax = Math.max(20, Math.ceil(s.obo + 5), Math.ceil(s.papr + 5));
  const bo = Array.from({ length: 201 }, (_, i) => (xmax * i) / 200);
  const avg = rayleighAvgEff(s.papr);
  const g2: GraphSpec = {
    id: 'backoff',
    title: 'Efficiency vs back-off',
    subtitle: 'Ideal class A and B, fixed supply; dots: average for a Rayleigh envelope at the PAPR',
    x: { label: 'Output back-off from saturation', unit: 'dB' },
    y: [{ id: 'eta', label: 'Drain efficiency', unit: '%', min: 0, max: 85 }],
    series: [
      { label: 'Class B', x: bo, y: bo.map((b) => etaBBackoff(b) * 100), axis: 'eta', width: 2.2, color: '#1f4e5f' },
      { label: 'Class A', x: bo, y: bo.map((b) => etaABackoff(b) * 100), axis: 'eta', width: 2.2, color: '#c47b17' },
    ],
    vlines: [{ value: s.obo, label: `OBO ${s.obo} dB`, color: '#4f8a8b' }, ...(s.papr !== s.obo ? [{ value: s.papr, label: `PAPR ${s.papr} dB`, color: '#9a8f7a', dash: [3, 3] }] : [])],
    markers: [
      { x: s.obo, y: etaBBackoff(s.obo) * 100, axis: 'eta', label: `B ${(etaBBackoff(s.obo) * 100).toFixed(1)} %` },
      { x: s.obo, y: etaABackoff(s.obo) * 100, axis: 'eta', label: `A ${(etaABackoff(s.obo) * 100).toFixed(1)} %` },
      { x: s.papr, y: avg.b * 100, axis: 'eta', label: `B avg ${(avg.b * 100).toFixed(1)} %`, color: '#6b5b95' },
    ],
  };
  return [g1, g2];
}

export const def: CalcDef<PaState> = {
  id: ID,
  version: '0.1.0',
  method: 'η_D = P_out/P_DC, PAE = (P_out − P_in)/P_DC, η_tot = P_out/(P_DC + P_in), P_diss = P_DC + P_in − P_out (Raab et al., IEEE T-MTT 2002); ideal maximum efficiency of a truncated-cosine current of conduction angle α, η = (α − sin α)/(2(2 sin(α/2) − α cos(α/2))) (Cripps, RF Power Amplifiers for Wireless Communications, 2006, ch. 3); class F with 3rd-harmonic peaking (π/4)(2/√3); ideal A/B back-off and Rayleigh-envelope average efficiency (Raab 1986).',
  fields,
  defaults,
  solve: {
    options: [
      { key: 'pae', label: 'Power-added efficiency' },
      { key: 'idc', label: 'Supply current' },
      { key: 'pout', label: 'Output power' },
      { key: 'gain', label: 'Power gain' },
    ],
    default: 'pae',
    analysis: 'pae',
  },
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as PaState;
    if (!['pae', 'idc', 'pout', 'gain'].includes(s.solveFor)) s.solveFor = 'pae';
    if (!CLASSES.some((c) => c.value === s.cls)) s.cls = d.cls;
    s.driver = !!s.driver;
    for (const k of Object.keys(d) as (keyof PaState)[]) if (typeof d[k] === 'number' && (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number))) (s as any)[k] = d[k];
    return s;
  },
  compute,
  examples: [
    { id: 'default', label: '10 W class-AB GaN on 28 V: 40 dBm, 15 dB, 0.75 A', state: defaults() },
    { id: 'handset', label: 'Handset PA, 3.4 V: 28 dBm out, 27 dB gain, 400 mA, with driver', state: { ...defaults(), solveFor: 'pae', cls: 'AB', theta: 220, pout: 28, gain: 27, vdc: 3.4, idc: 0.4, driver: true, gd: 15, pdcd: 0.08, obo: 7, papr: 7 } },
    { id: 'class-c', label: 'Class C FM transmitter, 150°: current for 70 % PAE at 50 W', state: { ...defaults(), solveFor: 'idc', cls: 'C', theta: 150, pout: 47, gain: 12, vdc: 28, pae: 70, driver: false, obo: 3, papr: 8 } },
    { id: 'ofdm-backoff', label: 'OFDM at 8 dB back-off: ideal class B average vs constant back-off', state: { ...defaults(), solveFor: 'pae', cls: 'B', pout: 37, gain: 14, vdc: 28, idc: 0.35, driver: false, obo: 8, papr: 8 } },
    { id: 'gain-needed', label: 'Gain needed for 60 % PAE from a 65 % drain-efficiency class-E stage', state: { ...defaults(), solveFor: 'gain', cls: 'E', pout: 44.15, vdc: 48, idc: 0.832, pae: 60, driver: false, obo: 6, papr: 8 } },
  ],
};
