/** BLDC motor winding temperature — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { windingResistance } from '../dc-motor-speed/model';
import { copperLoss, currentFor, eig, periodic, segment, steady, system, timeTo, type ThermalParams, type Vec } from './model';

export interface ThermalState {
  solveFor: 'tw' | 'iOn' | 'ta';
  conv: 'block' | 'sine';
  r25: number;
  rth1: number;
  rth2: number;
  tauW: number;
  tauS: number;
  tauWUnit: string;
  tauSUnit: string;
  tOnUnit: string;
  tOffUnit: string;
  po: number;
  ta: number;
  tMax: number;
  profile: 'cont' | 'duty';
  iOn: number;
  tOn: number;
  iOff: number;
  tOff: number;
  /** winding temperature: the result (analysis) or the target (solve current / ambient), °C */
  tw: number;
}

const ID = 'motor/bldc-thermal';
const U_TIME: Record<string, number> = { s: 1, ms: 1e-3, min: 60, h: 3600 };

/** maxon EC 45 flat 70 W, 24 V (651614, catalogue page EN 21-299): thermal data and nominal current. */
export const defaults = (): ThermalState => ({
  solveFor: 'tw',
  conv: 'block',
  r25: 0.573,
  rth1: 6.64,
  rth2: 2.55,
  tauW: 43.1,
  tauS: 127,
  tauWUnit: 's',
  tauSUnit: 's',
  tOnUnit: 's',
  tOffUnit: 's',
  po: 5.43,
  ta: 25,
  tMax: 125,
  profile: 'cont',
  iOn: 3.29,
  tOn: 10,
  iOff: 0,
  tOff: 30,
  tw: 100,
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Motor (datasheet)',
    fields: [
      { kind: 'number', key: 'r25', symbol: 'R_LL', label: 'Resistance at 25 °C', unit: 'Ω', min: 1e-5, max: 1e5, limitNote: 'Every winding has some resistance; it is what turns current into heat.', help: 'Terminal resistance phase to phase at 25 °C. It rises 0.39 %/K with the winding temperature (copper, IEC 60028).' },
      { kind: 'number', key: 'rth1', symbol: 'R_th1', label: 'Winding–housing', unit: 'K/W', min: 1e-4, max: 1e4, limitNote: 'Heat always meets some resistance on its way out of the winding.', help: 'Thermal resistance winding to housing (data sheet).' },
      { kind: 'number', key: 'rth2', symbol: 'R_th2', label: 'Housing–ambient', unit: 'K/W', min: 1e-4, max: 1e4, limitNote: 'Heat always meets some resistance on its way into the air.', help: 'Thermal resistance housing to ambient. Data sheets quote it for the motor alone in free air; mounted on a metal plate or with a fan it is lower.' },
      { kind: 'number', key: 'tauW', symbol: 'τ_w', label: 'Winding time const.', units: U_TIME, unitKey: 'tauWUnit', min: 1e-3, max: 1e6, limitNote: 'Every winding has some heat capacity, so it takes time to warm up.', help: 'Thermal time constant of the winding (data sheet), = C_w·R_th1.' },
      { kind: 'number', key: 'tauS', symbol: 'τ_s', label: 'Motor time const.', units: U_TIME, unitKey: 'tauSUnit', min: 1e-3, max: 1e7, limitNote: 'The housing and stator have heat capacity, so they take time to warm up.', help: 'Thermal time constant of the motor (stator and housing), = C_s·R_th2.' },
      { kind: 'number', key: 'po', symbol: 'P_o', label: 'Other losses', unit: 'W', min: 0, max: 1e6, help: 'Iron and friction loss heating the stator (no-load power K·I₀·ω at the running speed). 0 = copper loss only, as data-sheet continuous currents mostly assume.' },
    ],
  },
  {
    kind: 'section',
    title: 'Load',
    fields: [
      { kind: 'select', key: 'conv', label: 'Current is', options: [{ value: 'block', label: 'DC / block (I²·R_LL)' }, { value: 'sine', label: 'Phase rms, sinusoidal (1.5·I²·R_LL)' }], help: 'Block commutation and DC-equivalent data-sheet currents heat two phases: P = I²·R_LL. A sinusoidal phase current (rms) heats three: P = 3·I²·R_LL/2.' },
      { kind: 'select', key: 'profile', label: 'Profile', options: [{ value: 'cont', label: 'Continuous' }, { value: 'duty', label: 'On/off duty cycle' }], help: 'An on/off cycle repeats I_on for t_on, then I_off for t_off.' },
      { kind: 'number', key: 'iOn', symbol: 'I', label: 'Current', unit: 'A', min: 0, max: 1e4, solvable: true, help: 'Winding current (on-time current in a duty cycle). Solve it for the current that just reaches the winding temperature.' },
      { kind: 'number', key: 'tOn', symbol: 't_on', label: 'On time', units: U_TIME, unitKey: 'tOnUnit', min: 1e-3, max: 1e6, visible: (_s, r) => r.profile === 'duty', limitNote: 'A duty cycle needs an on time.' },
      { kind: 'number', key: 'iOff', symbol: 'I_off', label: 'Off current', unit: 'A', min: 0, max: 1e4, visible: (_s, r) => r.profile === 'duty', help: 'Current in the rest of the cycle (0 = switched off, or a holding current).' },
      { kind: 'number', key: 'tOff', symbol: 't_off', label: 'Off time', units: U_TIME, unitKey: 'tOffUnit', min: 0, max: 1e6, visible: (_s, r) => r.profile === 'duty' },
    ],
  },
  {
    kind: 'section',
    title: 'Temperatures',
    fields: [
      { kind: 'number', key: 'ta', symbol: 'T_A', label: 'Ambient', suffix: '°C', min: -60, max: 200, solvable: true, help: 'Air around the motor. Solve it for the hottest ambient at which the winding stays at its temperature.' },
      { kind: 'number', key: 'tw', symbol: 'ϑ_W', label: 'Winding temp.', suffix: '°C', min: -60, max: 1e5, solvable: true, help: 'Result: steady winding temperature (cycle peak for a duty cycle). The target when solving the current or the ambient.' },
      { kind: 'number', key: 'tMax', symbol: 'ϑ_max', label: 'Max winding temp.', suffix: '°C', min: 0, max: 400, help: 'Data-sheet limit (insulation class: B 130 °C, F 155 °C, H 180 °C). The continuous current and the time to the limit refer to it.' },
    ],
  },
];

const NAME: Record<string, string> = { r25: 'Resistance', rth1: 'Winding–housing thermal resistance', rth2: 'Housing–ambient thermal resistance', tauW: 'Winding time constant', tauS: 'Motor time constant', po: 'Other losses', ta: 'Ambient', tMax: 'Max winding temperature', iOn: 'Current', tOn: 'On time', iOff: 'Off current', tOff: 'Off time', tw: 'Winding temperature' };
const degC = (t: number) => `${t.toFixed(1)} °C`;
const fmtT = (t: number) => (t >= 120 ? `${(t / 60).toPrecision(3)} min` : si(t, 's', 3));

export function compute(st: ThermalState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: ThermalState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof ThermalState)[]) {
    const v = st[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number for the temperatures to be worked out.`, 'Take the motor values from its data sheet.']);
  }
  for (const k of ['r25', 'rth1', 'rth2', 'tauW', 'tauS'] as const)
    if (!(st[k] > 0)) throw new InputError(`${NAME[k]} must be more than 0.`, [`${NAME[k]} is a physical property of the motor, and every real motor has some.`, 'Take the value from the data sheet.']);
  if (!(st.tOn > 0) && st.profile === 'duty') throw new InputError('On time must be more than 0.', ['A duty cycle alternates an on time and an off time, so the on time must be above 0.', 'For a constant current pick the continuous profile.']);
  if (st.tOff < 0 || st.po < 0 || st.iOn < 0 || st.iOff < 0) throw new InputError(`${st.tOff < 0 ? 'Off time' : st.po < 0 ? 'Other losses' : st.iOn < 0 ? 'Current' : 'Off current'} cannot be negative.`, ['Times, losses and current magnitudes are 0 or more; heating does not depend on the direction of the current.', 'Enter the magnitude.']);

  const s: ThermalState = { ...st };
  const duty = s.profile === 'duty' && s.tOff > 0;
  const kc = s.conv === 'sine' ? 1.5 : 1;
  const mk = (ta: number): ThermalParams => ({ r25: s.r25, kc, rth1: s.rth1, rth2: s.rth2, tauW: s.tauW, tauS: s.tauS, ta, po: s.po });
  /** winding temperature the page reports: steady value, or the cycle peak; null = runaway */
  const twOf = (m: ThermalParams, i: number): number | null => (duty ? (periodic(m, i, s.tOn, s.iOff, s.tOff)?.peak ?? null) : (steady(m, i)?.tw ?? null));
  /** which current makes the winding run away: the off-time current alone, or the (on-time) current */
  const offCause = (m: ThermalParams) => duty && s.iOff > 0 && steady(m, s.iOff) == null;
  const runawayMsg = (m: ThermalParams, tail: string) =>
    offCause(m) ? `The off-time current (${si(s.iOff, 'A', 3)}) makes the winding run away thermally${tail}.` : `The winding runs away thermally at ${si(s.iOn, 'A', 3)}${tail}.`;
  const RUNAWAY = (i: number, kind: 'cont' | 'on' | 'off' = duty ? 'on' : 'cont') => [
    'Copper resistance rises with temperature, so a hotter winding makes more heat at the same current. Normally the extra heat is small and the winding settles where the heat flow out through the thermal resistances matches the copper loss:',
    { eq: 'T_W = T_A + (R_th1 + R_th2) × k × I² × R(T_W)' },
    `At ${si(i, 'A', 3)} each kelvin of winding temperature adds more copper loss (dP/dT, in W/K) than the motor sheds per kelvin (1/R_th, in W/K), so the temperature has no steady value: it climbs until the insulation fails.`,
    kind === 'off' ? 'Lower the off-time (holding) current or cool the housing (lower R_th2); a shorter on time does not help.' : kind === 'on' ? 'Lower the on-time current, shorten the on time, or cool the housing (lower R_th2).' : 'Lower the current or cool the housing (lower R_th2).',
  ];

  // ── solve-for
  if (s.solveFor === 'iOn') {
    const m = mk(s.ta);
    const t0 = twOf(m, 0);
    if (t0 == null) return failReport(ID, `The off-time current (${si(s.iOff, 'A', 3)}) alone makes the winding run away thermally.`, RUNAWAY(s.iOff, 'off'), { solveFor: s.solveFor });
    if (!(s.tw > t0 + 1e-9))
      return failReport(ID, `The winding temperature target (${degC(s.tw)}) is not above the temperature with no ${duty ? 'on-time ' : ''}current (${degC(t0 ?? s.ta)}).`, [
        'With no current the winding sits at the ambient temperature, plus what the other losses and any off-time current add. Current only heats it further.',
        'Raise the target winding temperature, or lower the ambient or the other losses.',
      ], { solveFor: s.solveFor });
    if (duty) {
      let hi = currentFor(m, s.tw) ?? 1;
      let tHi = twOf(m, hi);
      for (let k = 0; k < 200 && tHi != null && tHi < s.tw; k++) tHi = twOf(m, (hi *= 1.5));
      // the peak rises monotonically with the on-current; bracket below runaway
      let lo = 0;
      if (tHi == null) {
        let a = 0;
        let b = hi;
        for (let k = 0; k < 100; k++) {
          const c = (a + b) / 2;
          const tc = twOf(m, c);
          if (tc == null || tc > s.tw) b = c;
          else a = c;
        }
        hi = b;
        lo = a;
      }
      s.iOn = brent((i) => (twOf(m, i) ?? 1e9) - s.tw, lo, hi, 1e-13);
    } else s.iOn = currentFor(m, s.tw)!;
  }
  if (s.solveFor === 'ta') {
    // T_W is affine in T_A for a fixed current (the network is linear), so two evaluations give the exact answer
    const t1 = twOf(mk(0), s.iOn);
    const t2 = twOf(mk(100), s.iOn);
    if (t1 == null || t2 == null) return failReport(ID, runawayMsg(mk(0), ' at any ambient temperature'), offCause(mk(0)) ? RUNAWAY(s.iOff, 'off') : RUNAWAY(s.iOn), { solveFor: s.solveFor });
    s.ta = (s.tw - t1) / ((t2 - t1) / 100);
    if (s.ta < -273.15)
      return failReport(ID, `Even at absolute zero ambient the winding would be above ${degC(s.tw)} at ${si(s.iOn, 'A', 3)}.`, ['The copper loss alone heats the winding by more than the gap between the target and absolute zero.', 'Lower the current or raise the target winding temperature.'], { solveFor: s.solveFor });
  }

  const m = mk(s.ta);
  const warnings: string[] = [];
  const notes: string[] = [];
  const st0 = steady(m, s.iOn);
  const per = duty ? periodic(m, s.iOn, s.tOn, s.iOff, s.tOff) : null;
  const runaway = (!duty && !st0) || (duty && !per);
  // Runaway has no steady temperature, but the heating from cold still has an answer (the time to the limit), and a
  // profile switch (pulses → continuous) can land here from a working page: report it as a result, not an error.
  if (runaway && s.solveFor !== 'tw') return failReport(ID, runawayMsg(m, ': it never reaches a steady temperature'), offCause(m) ? RUNAWAY(s.iOff, 'off') : RUNAWAY(s.iOn), { solveFor: s.solveFor });
  if (runaway) return runawayReport(s, m, duty);
  const twRes = duty ? per!.peak : st0!.tw;
  if (s.solveFor === 'tw') s.tw = twRes;
  const cold: Vec = [s.ta, s.ta];
  const iCont = currentFor(m, s.tMax);
  // at or below the limit in steady state the winding never crosses it (approaches asymptotically)
  const tLim = st0 && st0.tw <= s.tMax + 1e-9 ? null : timeTo(m, s.iOn, cold, s.tMax);
  const over = twRes > s.tMax + 1e-9;
  const dutyRatio = duty ? s.tOn / (s.tOn + s.tOff) : 1;
  const iRms = duty ? Math.sqrt(dutyRatio * s.iOn ** 2 + (1 - dutyRatio) * s.iOff ** 2) : s.iOn;
  const stRms = duty ? steady(m, iRms) : st0;
  const { A } = system(m, s.iOn);
  const [l1, l2] = eig(A);

  if (over) warnings.push(`The winding reaches ${degC(twRes)}, above its ${degC(s.tMax)} limit. ${iCont != null ? `Continuous current at ${degC(s.ta)} ambient: ${si(iCont, 'A', 3)}.` : ''} Lower the current${duty ? ' or the on time' : ''}, or cool the housing.`.replace('  ', ' '));
  if (twRes > 400) warnings.push(`${degC(twRes)} is far beyond any insulation class: close to thermal runaway the copper loss rises almost as fast with temperature as the motor can shed it.`);
  if (!over && twRes > s.tMax - 10) warnings.push(`The winding is within 10 K of its ${degC(s.tMax)} limit: little margin for a hotter day or a dirty heatsink.`);
  if (duty && s.tOn + s.tOff > 0.5 * s.tauW) notes.push(`The cycle (${fmtT(s.tOn + s.tOff)}) is not short against the winding time constant (${fmtT(s.tauW)}), so the winding swings ${(per!.peak - per!.trough).toFixed(1)} K each cycle; an rms-current estimate would read ${degC(stRms?.tw ?? NaN)} and miss the peak.`.replace('NaN °C', 'runaway'));
  if (iCont == null) warnings.push(`Ambient plus the other losses already reach ${degC(s.tMax)} with no current: the motor cannot run continuously here.`);
  if (s.ta > s.tMax) warnings.push('The ambient is above the winding limit.');

  const item = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const pCu = copperLoss(m, s.iOn, duty ? per!.x1[0] : st0!.tw);
  const rHot = windingResistance(s.r25, twRes);
  const primary: ResultItem[] = [];
  if (s.solveFor === 'iOn') primary.push(item('iOn', duty ? 'On-time current' : 'Continuous current', s.iOn, 'A', si(s.iOn, 'A', 4), { symbol: 'I', solved: true, primary: true, note: `for ${degC(s.tw)} at ${degC(s.ta)}` }));
  if (s.solveFor === 'ta') primary.push(item('ta', 'Max ambient', s.ta, '°C', degC(s.ta), { symbol: 'T_A', solved: true, primary: true, note: `for ${degC(s.tw)} at ${si(s.iOn, 'A', 3)}` }));
  primary.push(item('tw', duty ? 'Peak winding temp.' : 'Winding temperature', s.tw, '°C', degC(twRes), { symbol: 'ϑ_W', solved: s.solveFor === 'tw', primary: true, tone: over ? 'fail' : '', note: `${twRes <= s.tMax ? `${(s.tMax - twRes).toFixed(1)} K below` : `${(twRes - s.tMax).toFixed(1)} K above`} ${degC(s.tMax)}` }));
  primary.push(item('iCont', 'Continuous current', iCont, 'A', iCont == null ? '—' : si(iCont, 'A', 4), { symbol: 'I_cont', primary: true, note: `for ${degC(s.tMax)} at ${degC(s.ta)}` }));
  primary.push(item('tLimit', 'Time to limit', tLim, 's', tLim == null ? 'never' : fmtT(tLim), { symbol: 't_lim', primary: true, tone: tLim != null && tLim < 60 ? 'warn' : '', note: `at ${si(s.iOn, 'A', 3)} constant, from cold` }));

  const gS = duty ? 'Cycle (periodic state)' : 'Steady state';
  const rest: ResultItem[] = [
    item('pCu', duty ? 'Copper loss, end of on' : 'Copper loss', pCu, 'W', si(pCu, 'W', 4), { symbol: 'P_Cu', group: gS, note: s.conv === 'sine' ? '1.5·I²·R(ϑ)' : 'I²·R(ϑ)' }),
    item('rHot', 'Hot resistance', rHot, 'Ω', si(rHot, 'Ω', 4), { symbol: 'R(ϑ_W)', group: gS, note: `+${((rHot / s.r25 - 1) * 100).toFixed(1)} % vs 25 °C` }),
    item('ts', duty ? 'Housing, end of on' : 'Housing temperature', duty ? per!.x1[1] : st0!.ts, '°C', degC(duty ? per!.x1[1] : st0!.ts), { symbol: 'T_H', group: gS }),
    item('rise', 'Rise over ambient', twRes - s.ta, 'K', `${(twRes - s.ta).toFixed(1)} K`, { symbol: 'ΔT', group: gS }),
    item('rth', 'Total thermal resistance', s.rth1 + s.rth2, 'K/W', `${(s.rth1 + s.rth2).toPrecision(4)} K/W`, { symbol: 'R_th', group: gS }),
  ];
  if (duty)
    rest.push(
      item('trough', 'Lowest winding temp.', per!.trough, '°C', degC(per!.trough), { group: gS }),
      item('mean', 'Mean winding temp.', per!.mean, '°C', degC(per!.mean), { group: gS }),
      item('duty', 'Duty', dutyRatio, '', `${(dutyRatio * 100).toFixed(1)} %`, { group: gS }),
      item('iRms', 'RMS current', iRms, 'A', si(iRms, 'A', 4), { symbol: 'I_rms', group: gS, note: stRms ? `steady at I_rms: ${degC(stRms.tw)}` : 'runaway at I_rms' }),
    );
  const cw = s.tauW / s.rth1;
  const cs = s.tauS / s.rth2;
  rest.push(
    item('cw', 'Winding heat capacity', cw, 'J/K', `${cw.toPrecision(4)} J/K`, { symbol: 'C_w', group: 'Network', note: 'τ_w / R_th1' }),
    item('cs', 'Motor heat capacity', cs, 'J/K', `${cs.toPrecision(4)} J/K`, { symbol: 'C_s', group: 'Network', note: 'τ_s / R_th2' }),
    item('tau1', 'Fast time constant', -1 / l2, 's', fmtT(-1 / l2), { group: 'Network', note: 'coupled network, at I' }),
    item('tau2', 'Slow time constant', l1 < 0 ? -1 / l1 : null, 's', l1 < 0 ? fmtT(-1 / l1) : '—', { group: 'Network' }),
  );

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status: { text: over ? 'TOO HOT' : 'OK', tone: over ? 'fail' : 'pass' },
    results: [...primary, ...rest],
    graphs: graphs(s, m, duty, cold, iCont),
    tables: [],
    warnings,
    notes,
    summary: `${duty ? `${si(s.iOn, 'A', 3)} for ${fmtT(s.tOn)}, ${si(s.iOff, 'A', 3)} for ${fmtT(s.tOff)}` : si(s.iOn, 'A', 3)} at ${degC(s.ta)} → ϑ_W ${degC(twRes)} (limit ${degC(s.tMax)}) · I_cont ${iCont == null ? '—' : si(iCont, 'A', 3)}`,
    details: { twRes, iCont, tLim, pCu, rHot, periodic: per, steady: st0, cw, cs },
  };
  notes.push('Two-body network (winding, stator/housing) from the data-sheet R_th1, R_th2, τ_w, τ_s. Copper resistance follows the winding temperature; magnet and iron losses are lumped into P_o at the housing.');
  return report;
}

function runawayReport(s: ThermalState, m: ThermalParams, duty: boolean): CalcReport {
  const cold: Vec = [s.ta, s.ta];
  const iCont = currentFor(m, s.tMax);
  const tLim = timeTo(m, s.iOn, cold, s.tMax);
  const it = (key: string, label: string, value: number | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status: { text: 'RUNAWAY', tone: 'fail' },
    results: [
      it('tw', duty ? 'Peak winding temp.' : 'Winding temperature', null, '°C', '—', { symbol: 'ϑ_W', solved: true, primary: true, tone: 'fail', note: 'no steady value: thermal runaway' }),
      it('iCont', 'Continuous current', iCont, 'A', iCont == null ? '—' : si(iCont, 'A', 4), { symbol: 'I_cont', primary: true, note: `for ${degC(s.tMax)} at ${degC(s.ta)}` }),
      it('tLimit', 'Time to limit', tLim, 's', tLim == null ? '—' : fmtT(tLim), { symbol: 't_lim', primary: true, tone: 'warn', note: `at ${si(s.iOn, 'A', 3)} constant, from cold` }),
    ],
    graphs: graphs(s, m, duty, cold, iCont),
    tables: [],
    warnings: [`${duty && s.iOff > 0 && steady(m, s.iOff) == null ? `The off-time current (${si(s.iOff, 'A', 3)}) makes the winding run away thermally` : `The winding runs away thermally at ${si(s.iOn, 'A', 3)}${duty ? ' in this cycle' : ''}`}: the copper loss rises faster with temperature than the motor can shed it, so there is no steady temperature. ${iCont != null ? `Continuous current for ${degC(s.tMax)}: ${si(iCont, 'A', 3)}.` : ''}`.trim()],
    notes: [],
    summary: `${si(s.iOn, 'A', 3)} at ${degC(s.ta)} → thermal runaway · I_cont ${iCont == null ? '—' : si(iCont, 'A', 3)}`,
    details: { twRes: null, iCont, tLim, pCu: null, rHot: null, periodic: null, steady: null },
  };
}

/** Winding and housing temperature from cold, with the limit. */
function graphs(s: ThermalState, m: ThermalParams, duty: boolean, cold: Vec, iCont: number | null): GraphSpec[] {
  const tEnd = 5 * Math.max(s.tauS, s.tauW);
  const ts: number[] = [];
  const tw: number[] = [];
  const th: number[] = [];
  let envelope = false;
  const cap = Math.max(s.tMax + 100, 1.5 * s.tMax);
  if (!duty) {
    const seg = segment(m, s.iOn)!;
    for (let k = 0; k <= 300; k++) {
      const t = (tEnd * k) / 300;
      const x = seg.at(cold, t);
      ts.push(t);
      tw.push(x[0]);
      th.push(x[1]);
      if (x[0] > cap) break; // runaway: stop the plot past the limit
    }
  } else {
    const on = segment(m, s.iOn)!;
    const off = segment(m, s.iOff)!;
    const period = s.tOn + s.tOff;
    const cycles = Math.max(1, Math.ceil(tEnd / period));
    envelope = cycles > 150;
    const per = envelope ? 1 : Math.max(2, Math.floor(1200 / cycles / 2));
    let x: Vec = cold;
    let t0 = 0;
    for (let c = 0; c < Math.min(cycles, 5000); c++) {
      for (let k = envelope ? 0 : 0; k < per; k++) {
        const t = (s.tOn * k) / per;
        const y = on.at(x, t);
        if (!envelope) {
          ts.push(t0 + t);
          tw.push(y[0]);
          th.push(y[1]);
        }
      }
      const x1 = on.at(x, s.tOn);
      ts.push(t0 + s.tOn);
      tw.push(x1[0]);
      th.push(x1[1]);
      if (!envelope)
        for (let k = 1; k < per; k++) {
          const t = (s.tOff * k) / per;
          const y = off.at(x1, t);
          ts.push(t0 + s.tOn + t);
          tw.push(y[0]);
          th.push(y[1]);
        }
      x = off.at(x1, s.tOff);
      t0 += period;
      if (x1[0] > cap) break; // runaway: stop the plot past the limit
      if (!envelope) {
        ts.push(t0);
        tw.push(x[0]);
        th.push(x[1]);
      }
    }
  }
  // a runaway can overflow between two samples: keep the finite part
  const bad = tw.findIndex((v, k) => !Number.isFinite(v) || !Number.isFinite(th[k]));
  if (bad >= 0) [ts, tw, th].forEach((arr) => arr.splice(bad));
  const unit = tEnd > 600 ? 60 : 1;
  const g: GraphSpec = {
    id: 'temperature-time',
    title: 'Temperature vs time (from cold)',
    subtitle: envelope ? 'cycle peaks only (many short cycles)' : undefined,
    x: { label: 'Time', unit: unit === 60 ? 'min' : 's' },
    y: [{ id: 't', label: 'Temperature', unit: '°C', includeZero: false }],
    series: [
      { label: envelope ? 'Winding (cycle peaks)' : 'Winding', x: ts.map((t) => t / unit), y: tw, axis: 't', width: 2 },
      { label: envelope ? 'Housing (end of on)' : 'Housing', x: ts.map((t) => t / unit), y: th, axis: 't', color: '#c47b17', width: 1.6 },
    ],
    hlines: [{ value: s.tMax, axis: 't', label: `ϑ_max ${s.tMax.toFixed(0)} °C`, color: '#8b1e1e', dash: [6, 4] }],
    legend: 'below',
  };
  // steady winding temperature against a constant current, with the operating point
  const iTop = Math.max(s.iOn * 1.5, (iCont ?? s.iOn) * 1.3, 1e-9);
  const is: number[] = [];
  const tws: number[] = [];
  for (let k = 0; k <= 200; k++) {
    const i = (iTop * k) / 200;
    const st = steady(m, i);
    if (!st || st.tw > 3 * s.tMax + 200) break;
    is.push(i);
    tws.push(st.tw);
  }
  const g2: GraphSpec = {
    id: 'steady-current',
    title: 'Steady winding temperature vs current',
    x: { label: 'Constant current', unit: 'A' },
    y: [{ id: 't', label: 'Winding temperature', unit: '°C' }],
    series: [{ label: 'ϑ_W steady', x: is, y: tws, axis: 't', width: 2 }],
    hlines: [{ value: s.tMax, axis: 't', label: `ϑ_max ${s.tMax.toFixed(0)} °C`, color: '#8b1e1e', dash: [6, 4] }],
    vlines: iCont != null ? [{ value: iCont, label: `I_cont ${si(iCont, 'A', 3)}`, color: '#2f7d4f', dash: [2, 3] }] : [],
    markers: !duty && steady(m, s.iOn) ? [{ x: s.iOn, y: steady(m, s.iOn)!.tw, axis: 't', label: `${steady(m, s.iOn)!.tw.toFixed(1)} °C` }] : [],
  };
  return [g, g2];
}

const EC45 = { conv: 'block', r25: 0.573, rth1: 6.64, rth2: 2.55, tauW: 43.1, tauS: 127, tauWUnit: 's', tauSUnit: 's', tOnUnit: 's', tOffUnit: 's', po: 5.43, ta: 25, tMax: 125 } as const;

export const def: CalcDef<ThermalState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Two-body thermal network winding → housing → ambient from data-sheet R_th1, R_th2, τ_w = C_w·R_th1, τ_s = C_s·R_th2 (maxon/Faulhaber thermal data), copper loss k·I²·R(T) with R rising 0.393 %/K from 20 °C (IEC 60028), solved exactly (linear ODE, 2×2 matrix exponential; periodic on/off state in closed form; Incropera lumped capacitance). Continuous current for a temperature limit in closed form; on-time current and max ambient by root finding.',
  fields,
  defaults,
  solve: {
    default: 'tw',
    analysis: 'tw',
    options: [
      { key: 'tw', label: 'Winding temperature for a load' },
      { key: 'iOn', label: 'Current for a winding temperature' },
      { key: 'ta', label: 'Max ambient for a winding temperature' },
    ],
  },
  compute,
  examples: [
    { id: 'ec45-nominal', label: 'maxon EC 45 flat 70 W at 3.29 A nominal, no-load loss 5.43 W at 4750 rpm', state: { ...EC45, solveFor: 'tw', profile: 'cont', iOn: 3.29, tOn: 10, iOff: 0, tOff: 30, tw: 100 } },
    { id: 'ec45-duty', label: 'EC 45 flat: 6 A for 10 s, off 30 s', state: { ...EC45, solveFor: 'tw', profile: 'duty', iOn: 6, tOn: 10, iOff: 0, tOff: 30, tw: 100 } },
    { id: 'ec45-duty-current', label: 'EC 45 flat: on-current for 125 °C peak, 5 s on / 5 s off', state: { ...EC45, solveFor: 'iOn', profile: 'duty', iOn: 4, tOn: 5, iOff: 0, tOff: 5, tw: 125 } },
    { id: 're40-nominal', label: 'maxon RE 40 (148877, 48 V): current for 155 °C with friction loss', state: { conv: 'block', r25: 1.13, rth1: 1.9, rth2: 4.7, tauW: 41.5, tauS: 809, tauWUnit: 's', tauSUnit: 's', tOnUnit: 's', tOffUnit: 's', po: 3.03, ta: 25, tMax: 155, solveFor: 'iOn', profile: 'cont', iOn: 3, tOn: 10, iOff: 0, tOff: 30, tw: 155 } },
    { id: 'ec45-ambient', label: 'EC 45 flat: hottest ambient at 3 A for 110 °C', state: { ...EC45, solveFor: 'ta', profile: 'cont', iOn: 3, tOn: 10, iOff: 0, tOff: 30, tw: 110 } },
    { id: 'ec45-overload', label: 'Edge case: 4.5 A continuously (too hot)', state: { ...EC45, solveFor: 'tw', profile: 'cont', iOn: 4.5, tOn: 10, iOff: 0, tOff: 30, tw: 100 } },
  ],
};
