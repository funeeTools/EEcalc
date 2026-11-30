/** Strain-gauge bridge — TN-507 quarter/half/full arrangements, exact nonlinear output, leads, readout. DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport, failReport } from '@/core/calc/types';
import { brent } from '@/core/calc/solve';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_OHM } from '@/core/unitsets';
import { bridge, hexCode, readout } from '../wheatstone-bridge/model';
import { CONFIGS, type Config, type StrainSetup, armFactors, arms, bridgeVoltage, deltaOut, linearOut, rawOut, strainDomain } from './model';

export const ID = 'sensor/strain-gauge-bridge';

export interface StrainState {
  solveFor: 'vout' | 'strain' | 'gf';
  config: Config;
  rg: number;
  rgUnit: string;
  gf: number;
  nu: number;
  /** Strain (dimensionless, m/m) */
  strain: number;
  strainUnit: string;
  vex: number;
  /** Output change from the unstrained bridge (V) */
  vout: number;
  rLead: number;
  rLeadUnit: string;
  threeWire: boolean;
  sense: boolean;
  readout: boolean;
  gain: number;
  vref: number;
  bits: number;
  adcRange: 'uni' | 'bi';
}

export const defaults = (): StrainState => ({
  solveFor: 'vout',
  config: 'q',
  rg: 350,
  rgUnit: 'Ω',
  gf: 2.0,
  nu: 0.3,
  strain: 1000e-6,
  strainUnit: 'µε',
  vex: 5,
  vout: 0,
  rLead: 0.5,
  rLeadUnit: 'Ω',
  threeWire: true,
  sense: true,
  readout: true,
  gain: 500,
  vref: 2.5,
  bits: 16,
  adcRange: 'bi',
});

const U_STRAIN = { 'µε': 1e-6, 'mε': 1e-3, '%': 1e-2 };
const isQuarter = (s: Record<string, any>) => CONFIGS[s.config as Config]?.leads === 'quarter';
const isFull = (s: Record<string, any>) => CONFIGS[s.config as Config]?.leads === 'full';
const usesNu = (s: Record<string, any>) => ['hPoisson', 'fColumn', 'fBeam'].includes(s.config);
const GF_MIN = 0.1;
const GF_MAX = 300;
const EPS_LIM = 0.2;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Gauges',
    fields: [
      {
        kind: 'select',
        key: 'config',
        label: 'Arrangement',
        options: (Object.keys(CONFIGS) as Config[]).map((k) => ({ value: k, label: CONFIGS[k].tn ? `${CONFIGS[k].label} (TN-507 #${CONFIGS[k].tn})` : CONFIGS[k].label })),
        help: 'Where the active gauges sit in the bridge and what strain each sees (Vishay TN-507 Table 1). The drawing marks each arm. Gauges in one half with opposite strains keep the current constant, so their output is linear.',
      },
      { kind: 'number', key: 'rg', symbol: 'R_g', label: 'Gauge resistance', units: U_OHM, unitKey: 'rgUnit', min: 1, max: 1e5, limitNote: 'Foil gauges are made from about 60 Ω to 5 kΩ; 120 Ω, 350 Ω and 1 kΩ are standard.', help: 'Unstrained resistance of each gauge. Completion resistors and the dummy gauge have the same value.' },
      { kind: 'number', key: 'gf', symbol: 'GF', label: 'Gauge factor', min: GF_MIN, max: GF_MAX, solvable: true, limitNote: 'Metal foil gauges have a gauge factor near 2; semiconductor gauges reach about 150. Below 0.1 a gauge would hardly respond.', help: 'ΔR/R per unit strain, from the gauge package (about 2.0–2.2 for constantan foil). Solve for it from a calibration point.' },
      { kind: 'number', key: 'nu', symbol: 'ν', label: 'Poisson’s ratio', min: 0, max: 0.5, visible: usesNu, limitNote: 'Poisson’s ratio of an isotropic solid lies between 0 and 0.5 (0.5 = incompressible).', help: 'Of the specimen: about 0.30 for steel, 0.33 for aluminium. The Poisson gauge sees −ν·ε.' },
    ],
  },
  {
    kind: 'section',
    title: 'Strain and output',
    fields: [
      { kind: 'number', key: 'strain', symbol: 'ε', label: 'Strain', units: U_STRAIN, unitKey: 'strainUnit', unitFamily: 'none', min: -EPS_LIM, max: EPS_LIM, solvable: true, limitNote: 'Foil gauges are rated to a few percent strain at most; ±20 % is far beyond any bonded gauge.', help: 'Strain under the main active gauge, positive in tension. Elastic strain in steel stays below about 2000 µε.' },
      { kind: 'number', key: 'vex', symbol: 'E', label: 'Excitation voltage', unit: 'V', min: 1e-3, max: 100, limitNote: 'A bridge needs a positive excitation; above a few tens of volts the gauges overheat.', help: 'Constant-voltage excitation at the instrument (TN-507 assumes constant voltage).' },
      { kind: 'number', key: 'vout', symbol: 'ΔV_o', label: 'Output change', unit: 'V', solvable: true, min: -100, max: 100, help: 'Bridge output change from the unstrained state, as read by an instrument zeroed before loading. Type a reading here to get the strain.' },
    ],
  },
  {
    kind: 'section',
    title: 'Lead wires',
    fields: [
      { kind: 'number', key: 'rLead', symbol: 'R_ℓ', label: 'Lead resistance', units: U_OHM, unitKey: 'rLeadUnit', min: 0, max: 1e3, limitNote: 'Lead resistance cannot be negative; 0 ignores the leads.', help: 'Resistance of one lead wire. 26 AWG copper is about 0.13 Ω/m, 22 AWG about 0.053 Ω/m. 0 ignores the leads.' },
      { kind: 'toggle', key: 'threeWire', label: 'Quarter-bridge wiring', on: '3-wire', off: '2-wire', visible: isQuarter, help: '2-wire puts both leads in the gauge arm. 3-wire puts one lead in the gauge arm and one in the adjacent arm, so their effects cancel at balance; the third lead only senses the output.' },
      { kind: 'toggle', key: 'sense', label: 'Remote sense', on: '6-wire', off: '4-wire', visible: isFull, help: 'With remote sense the excitation is regulated at the bridge, so the excitation leads cost nothing. Without it they drop part of the excitation.' },
    ],
  },
  {
    kind: 'section',
    title: 'Readout',
    fields: [
      { kind: 'toggle', key: 'readout', label: 'Amplifier and ADC', on: 'Yes', off: 'No' },
      { kind: 'number', key: 'gain', symbol: 'G', label: 'Amplifier gain', suffix: 'V/V', min: 1e-3, max: 1e6, visible: (s) => s.readout },
      { kind: 'number', key: 'vref', symbol: 'V_ref', label: 'ADC reference', unit: 'V', min: 1e-3, max: 100, visible: (s) => s.readout },
      { kind: 'number', key: 'bits', symbol: 'N', label: 'ADC resolution', suffix: 'bit', integer: true, min: 1, max: 32, visible: (s) => s.readout },
      { kind: 'select', key: 'adcRange', label: 'ADC input range', options: [{ value: 'bi', label: '± V_ref' }, { value: 'uni', label: '0 … V_ref' }], visible: (s) => s.readout, help: 'Bipolar reads tension and compression; codes are two’s complement.' },
    ],
  },
];

const fV = (v: number, d = 4) => si(v, 'V', d);
const fE = (e: number, d = 5) => `${+(e * 1e6).toPrecision(d)} µε`.replace('-', '−');
/** Strain in % (the solve bracket), e.g. −0.6667 %. */
const fPct = (e: number) => `${+(e * 100).toPrecision(4)} %`.replace('-', '−');
const pct = (x: number, d = 3) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)} %`;
const TAG: Record<string, string> = { '1': '+ε', '-1': '−ε', nu: '−νε', pnu: '+νε', d: 'dummy', '0': '' };
export const armTags = (c: Config): string[] => CONFIGS[c].arms.map((a) => TAG[String(a)]);

function num(name: string, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${name} is not a number.`, [`${name} needs a finite number.`]);
  return v;
}

export function compute(st: StrainState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function setup(s: StrainState, gf: number): StrainSetup {
  return { config: s.config, rg: s.rg, gf, nu: usesNu(s) ? s.nu : 0.3, vex: s.vex, rLead: s.rLead, threeWire: !!s.threeWire, sense: !!s.sense };
}

function run(st: StrainState): CalcReport {
  const s: StrainState = { ...st };
  if (!CONFIGS[s.config]) throw new InputError(`Unknown arrangement "${String(s.config)}".`, ['Pick one of the bridge arrangements in the list.']);
  for (const [k, n] of [['rg', 'Gauge resistance'], ['vex', 'Excitation voltage'], ['rLead', 'Lead resistance'], ['nu', 'Poisson’s ratio']] as const) num(n, s[k]);
  if (!(s.rg > 0)) throw new InputError('Gauge resistance must be more than 0.', ['A gauge of 0 Ω is a wire. Enter the gauge’s nominal resistance (120 Ω, 350 Ω, 1 kΩ…).']);
  if (!(s.vex > 0)) throw new InputError('Excitation voltage must be more than 0.', ['Without excitation the bridge gives no output.']);
  if (s.rLead < 0) throw new InputError('Lead resistance cannot be negative.', ['Enter the resistance of one lead wire, or 0 to ignore the leads.']);
  const nu = s.nu;
  const tags = armTags(s.config);

  // ── solve
  if (s.solveFor === 'vout') {
    const gf = num('Gauge factor', s.gf);
    const eps = num('Strain', s.strain);
    const fail = domainCheck(s, gf, eps);
    if (fail) return fail;
    s.vout = deltaOut(setup(s, gf), eps);
  } else if (s.solveFor === 'strain') {
    const gf = num('Gauge factor', s.gf);
    const target = num('Output change', s.vout);
    const p = setup(s, gf);
    const [dLo, dHi] = strainDomain(s.config, gf, nu);
    const lo = Math.max(-EPS_LIM, dLo * (1 - 1e-9));
    const hi = Math.min(EPS_LIM, dHi * (1 - 1e-9));
    const f = (e: number) => deltaOut(p, e) - target;
    const flo = f(lo);
    const fhi = f(hi);
    if (target === 0) s.strain = 0;
    else if (flo * fhi > 0) {
      const vlo = flo + target;
      const vhi = fhi + target;
      return failReport(
        ID,
        `An output change of ${fV(target, 3)} is outside what this bridge can give (${fV(Math.min(vlo, vhi), 3)} to ${fV(Math.max(vlo, vhi), 3)} for strains from ${fPct(lo)} to ${fPct(hi)}).`,
        [
          'The bridge output grows with strain, but each half of the bridge is a voltage divider, so the output can never exceed the excitation, and a gauge cannot be strained beyond the point where its resistance would reach zero.',
          { eq: 'ΔV_o ≈ E × N × GF × ε / 4' },
          `With ${fV(s.vex, 3)} excitation and a gauge factor of ${+gf.toPrecision(4)}, the strains from ${fPct(lo)} to ${fPct(hi)} (where every gauge keeps a positive resistance, within ±${+(EPS_LIM * 100).toPrecision(3)} %) give only the range above. Check the reading’s units (mV, not V), the excitation and the amplifier gain if the reading came after one.`,
        ],
        { solveFor: s.solveFor },
      );
    } else s.strain = brent(f, lo, hi, 1e-15);
  } else if (s.solveFor === 'gf') {
    const eps = num('Strain', s.strain);
    const target = num('Output change', s.vout);
    if (eps === 0)
      return failReport(ID, 'Strain cannot be zero when solving for the gauge factor.', ['With no strain the gauges do not change, so the output change is zero for any gauge factor: there is nothing to calibrate against.', 'Enter the strain of a calibration point (a known load or a shunt-calibration step), and the output change it produced.'], { solveFor: s.solveFor });
    const g = (gf: number) => deltaOut(setup(s, gf), eps);
    const [lo, hi] = gfDomain(s, eps);
    const f = (gf: number) => g(gf) - target;
    if (f(lo) * f(hi) > 0) {
      const lin = (target * 4) / (s.vex * CONFIGS[s.config].n(nu) * eps);
      return failReport(
        ID,
        lin <= 0 ? `The output change (${fV(target, 3)}) has the wrong sign for a strain of ${fE(eps, 4)}.` : `The gauge factor would have to be about ${+lin.toPrecision(3)}, outside ${GF_MIN} to ${GF_MAX}.`,
        [
          'Every gauge factor is positive: tension raises a gauge’s resistance, so a positive strain under the main gauge gives a positive output change in all these arrangements.',
          { eq: 'GF ≈ 4 × ΔV_o / (E × N × ε)' },
          lin <= 0 ? 'Check the sign of the strain or of the reading (swapped output wires reverse it).' : 'Check the units of the reading and of the strain, and the excitation voltage.',
        ],
        { solveFor: s.solveFor },
      );
    }
    s.gf = brent(f, lo, hi, 1e-13);
  } else throw new InputError(`Unknown solve-for choice "${String(s.solveFor)}".`, ['Click ◎ beside the strain, the output change or the gauge factor.']);

  const p = setup(s, s.gf);
  const eps = s.strain;
  const N = CONFIGS[s.config].n(nu);
  const dv = s.vout;
  const dv0 = deltaOut(p, eps, false);
  const lin = linearOut(p, eps);
  const eta = eps === 0 ? 0 : 1 - dv0 / lin;
  const desens = dv0 === 0 || !(s.rLead > 0) ? 1 : dv / dv0;
  const offset = rawOut(p, 0);
  const epsInd = eps === 0 ? 0 : (eps * dv) / lin;
  const a = arms(p, eps);
  const vb = bridgeVoltage(p, eps);
  const b = bridge(a, 'v', vb);
  const slope = (deltaOut(p, eps + 1e-7) - deltaOut(p, eps - 1e-7)) / 2e-7; // V per unit strain
  const factors = armFactors(s.config, nu);
  const iGauge = Math.max(b.iLeft, b.iRight);
  const pGauge = Math.max(b.iLeft ** 2 * a[0], b.iRight ** 2 * a[1]);

  const report: CalcReport = { ...emptyReport(ID), solveFor: s.solveFor };
  const it = (key: string, label: string, value: number | string | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const R: ResultItem[] = [];
  if (s.solveFor === 'vout') R.push(it('vout', 'Output change', dv, 'V', fV(dv, 5), { symbol: 'ΔV_o', solved: true, primary: true, note: `${(dv / s.vex * 1e3).toPrecision(5)} mV/V` }));
  if (s.solveFor === 'strain') R.push(it('strain', 'Strain', eps, '', fE(eps), { symbol: 'ε', solved: true, primary: true, note: 'nonlinearity and leads corrected' }));
  if (s.solveFor === 'gf') R.push(it('gf', 'Gauge factor', s.gf, '', s.gf.toPrecision(5), { symbol: 'GF', solved: true, primary: true }));
  if (s.solveFor !== 'vout') R.push(it('ratio', 'Output per volt', dv / s.vex, 'V/V', `${(dv / s.vex * 1e3).toPrecision(5)} mV/V`, { primary: true, symbol: 'ΔV_o/E' }));
  else R.push(it('epsInd', 'Linear reading', epsInd, '', fE(epsInd), { primary: true, symbol: 'ε_i', note: `what a linear instrument shows (N = ${+N.toPrecision(4)})` }));
  R.push(
    it('eta', 'Bridge nonlinearity', eta, '', pct(eta, 3), { primary: true, symbol: 'η', note: Math.abs(eta) < 1e-12 ? 'linear arrangement' : 'TN-507: output = linear × (1 − η)', tone: Math.abs(eta) > 0.01 ? 'warn' : '' }),
    it('desens', 'Lead-wire loss', desens - 1, '', pct(desens - 1, 3), { primary: true, note: s.rLead > 0 ? leadNote(s) : 'leads ignored', tone: desens < 0.99 ? 'warn' : '' }),
  );
  if (s.solveFor === 'vout') R.push(it('ratio', 'Output per volt', dv / s.vex, 'V/V', `${(dv / s.vex * 1e3).toPrecision(5)} mV/V`, { group: 'Bridge', symbol: 'ΔV_o/E' }));
  else R.push(it('epsInd', 'Linear reading', epsInd, '', fE(epsInd), { group: 'Bridge', symbol: 'ε_i', note: `linear instrument, N = ${+N.toPrecision(4)}` }));
  R.push(
    it('vLin', 'Linear output', lin, 'V', fV(lin, 5), { group: 'Bridge', symbol: 'E·N·GF·ε/4', note: `bridge factor N = ${+N.toPrecision(4)}` }),
    it('dRR', 'Gauge ΔR/R', s.gf * eps, '', pct(s.gf * eps, 4), { group: 'Bridge', symbol: 'GF·ε' }),
    it('offset', 'Unstrained offset', offset, 'V', fV(offset, 4), { group: 'Bridge', note: offset !== 0 ? `${fE((4 * offset) / (s.vex * s.gf * N), 4)} equivalent — zeroed out` : 'balanced', tone: Math.abs(offset) > 0.01 * s.vex * 1e-3 ? 'warn' : '' }),
    it('vBridge', 'Voltage at the bridge', vb, 'V', fV(vb, 5), { group: 'Bridge', symbol: 'E_b', note: vb < s.vex ? 'excitation leads drop the rest' : undefined }),
    it('rOut', 'Output resistance', b.rOut, 'Ω', si(b.rOut, 'Ω', 4), { group: 'Bridge', symbol: 'R_th' }),
    it('sens', 'Sensitivity', slope * 1e-6, 'V', `${si(slope * 1e-6, 'V', 4)} per µε`, { group: 'Bridge', note: `${(slope * 1e-6 / s.vex * 1e6).toPrecision(4)} µV/V per µε` }),
    it('iGauge', 'Gauge current', iGauge, 'A', si(iGauge, 'A', 3), { group: 'Gauges' }),
    it('pGauge', 'Gauge power', pGauge, 'W', si(pGauge, 'W', 3), { group: 'Gauges', note: 'per gauge' }),
    it('rStrained', 'Main gauge', p.rg * (1 + s.gf * eps), 'Ω', si(p.rg * (1 + s.gf * eps), 'Ω', 6), { group: 'Gauges', symbol: 'R₁', note: 'strained, without leads' }),
  );
  if (factors.some((k) => k < 0 && k !== -1)) R.push(it('rPoisson', 'Poisson gauge', p.rg * (1 - s.gf * nu * eps), 'Ω', si(p.rg * (1 - s.gf * nu * eps), 'Ω', 6), { group: 'Gauges', note: `sees −ν·ε = ${fE(-nu * eps, 4)}` }));
  let ro: ReturnType<typeof readout> | null = null;
  if (s.readout) {
    const bits = Math.round(num('ADC resolution', s.bits));
    ro = readout(dv, num('Amplifier gain', s.gain), num('ADC reference', s.vref), bits, s.adcRange === 'uni' ? 'uni' : 'bi');
    const res = Math.abs(ro.lsbIn / slope);
    R.push(
      it('vAmp', 'Amplifier output', ro.vAmp, 'V', fV(ro.vAmp, 4), { group: 'Readout', symbol: 'G·ΔV_o', tone: ro.clipped ? 'fail' : '' }),
      it('code', 'ADC code', ro.code, '', `${ro.code} (${hexCode(ro.code, bits)})`, { group: 'Readout', tone: ro.clipped ? 'fail' : '', note: ro.clipped ? 'clipped' : undefined }),
      it('resolution', 'Resolution', res, '', `${+(res * 1e6).toPrecision(4)} µε per LSB`, { group: 'Readout' }),
      it('fsStrain', 'Strain at full scale', ro.codeMax * res, '', fE(ro.codeMax * res * Math.sign(slope), 4), { group: 'Readout', note: 'linear estimate' }),
    );
  }
  report.results = R;

  const w = report.warnings;
  if (Math.abs(eta) > 0.01) w.push(`Bridge nonlinearity is ${pct(eta, 2)}: a linear instrument reads ${fE(epsInd, 4)} for ${fE(eps, 4)}. Correct with the TN-507 expression (this page does it when you solve for the strain), or use an arrangement whose arms keep the current constant (bending or full-bridge beam).`);
  if (desens < 0.99) w.push(`The lead wires cost ${((1 - desens) * 100).toFixed(1)} % of the signal. ${isQuarter(s) && !s.threeWire ? 'Use a 3-wire connection, ' : isFull(s) && !s.sense ? 'Use remote sense (6-wire), ' : ''}shorter or thicker leads, or a shunt calibration at the gauge to calibrate the loss out.`);
  if (isQuarter(s) && !s.threeWire && s.rLead > 0) w.push(`In a 2-wire quarter bridge the leads also change with temperature: copper’s 0.39 %/°C on ${si(2 * s.rLead, 'Ω', 3)} of lead gives about ${fE((0.0039 * 2 * s.rLead) / (s.rg * s.gf), 3)} of false strain per °C. A 3-wire connection cancels it.`);
  if (pGauge > 0.1) w.push(`Each gauge dissipates ${si(pGauge, 'W', 3)}. Small foil gauges on poor heat sinks (plastics, composites) drift above a few milliwatts; lower the excitation or use higher-resistance gauges.`);
  if (Math.abs(eps) > 0.03) w.push(`A strain of ${fE(eps, 3)} is beyond the strain limit of most bonded foil gauges (a few percent). Check the gauge datasheet; post-yield gauges are made for larger strains.`);
  if (ro?.clipped) w.push(`The amplified output (${fV(ro.vAmp, 3)}) is outside the ADC range, so the code is clipped. Lower the gain or the excitation.`);
  report.notes.push('Constant-voltage excitation, ideal completion resistors equal to the gauge resistance, and an instrument zeroed at zero strain (TN-507 conditions). Transverse sensitivity and gauge temperature effects are not modelled.');

  report.summary = `${CONFIGS[s.config].label} · ${si(s.rg, 'Ω', 3)} gauges, GF ${+s.gf.toPrecision(4)} · ${fE(eps, 4)} → ${fV(dv, 4)} at ${fV(s.vex, 3)}`;
  report.details = { arms: a, tags, N, eta, desens, offset, slope, lin, dv0, readout: ro };
  report.graphs = graphs(s, p);
  return report;
}

function leadNote(s: StrainState): string {
  const l = CONFIGS[s.config].leads;
  if (l === 'quarter') return s.threeWire ? '3-wire: R_ℓ in R₁ and R₄' : s.config === 'qd' ? '2-wire: 2R_ℓ in R₁ and R₄' : '2-wire: 2R_ℓ in R₁';
  if (l === 'half') return '3-wire: R_ℓ in R₁ and R₄';
  if (l === 'opposite') return '2-wire: 2R_ℓ in R₁ and R₃';
  return s.sense ? '6-wire: sensed, no loss' : '4-wire: 2R_ℓ in the excitation';
}

function gfDomain(s: StrainState, eps: number): [number, number] {
  // every gauge resistance stays positive: 1 + GF·k·ε > 0
  let hi = GF_MAX;
  for (const k of armFactors(s.config, s.nu)) if (k * eps < 0) hi = Math.min(hi, (1 - 1e-9) / (-k * eps));
  return [GF_MIN, hi];
}

function domainCheck(s: StrainState, gf: number, eps: number): CalcReport | null {
  const [lo, hi] = strainDomain(s.config, gf, s.nu);
  if (eps > lo && eps < hi) return null;
  return failReport(
    ID,
    `A strain of ${fE(eps, 4)} would take a gauge to zero resistance or below with a gauge factor of ${+gf.toPrecision(4)}.`,
    [
      'A gauge’s resistance changes by GF × ε, so a compressed gauge loses resistance in proportion to the strain:',
      { eq: 'R = R_g × (1 + GF × ε)' },
      `With GF = ${+gf.toPrecision(4)} that reaches zero at ${fE(eps > 0 ? hi : lo, 4)}. Real gauges fail long before. Check the strain units (µε, not %), or the gauge factor.`,
    ],
    { solveFor: s.solveFor },
  );
}

function graphs(s: StrainState, p: StrainSetup): GraphSpec[] {
  const eps = s.strain;
  const [dLo, dHi] = strainDomain(s.config, p.gf, p.nu);
  const m = Math.max(3000e-6, 1.3 * Math.abs(eps));
  const lo = Math.max(-m, dLo * 0.9);
  const hi = Math.min(m, dHi * 0.9);
  const xs = Array.from({ length: 161 }, (_, i) => lo + ((hi - lo) * i) / 160);
  const out: GraphSpec = {
    id: 'output-vs-strain',
    title: 'Output vs strain',
    x: { label: 'Strain ε', unit: 'µε' },
    y: [{ id: 'v', label: 'Output change ΔV_o', unit: 'V' }],
    series: [
      { label: 'Exact (with leads)', x: xs.map((e) => e * 1e6), y: xs.map((e) => deltaOut(p, e)), axis: 'v', width: 2.2 },
      { label: 'Linear E·N·GF·ε/4', x: xs.map((e) => e * 1e6), y: xs.map((e) => linearOut(p, e)), axis: 'v', color: '#c47b17', width: 1.4, dash: [5, 3] },
    ],
    markers: [{ x: eps * 1e6, y: s.vout, axis: 'v', label: si(s.vout, 'V', 3) }],
  };
  // TN-507 Figure 2 style: nonlinearity of the arrangements vs strain (same GF and ν)
  const fams: [string, Config, Config[]][] = [
    ['Quarter, half opposite (#1, #4)', 'q', ['q', 'qd', 'hOpp']],
    ['Poisson half, column (#2, #5)', 'hPoisson', ['hPoisson', 'fColumn']],
    ['Bending, beam (#3, #6, #7)', 'hBend', ['hBend', 'fBeam', 'fBend']],
  ];
  const m2 = Math.max(20000e-6, 1.3 * Math.abs(eps));
  const es = Array.from({ length: 161 }, (_, i) => -m2 + (2 * m2 * i) / 160).filter((e) => e !== 0);
  const colors = ['#1f4e5f', '#c47b17', '#2f7d4f'];
  const nlGraph: GraphSpec = {
    id: 'nonlinearity',
    title: 'Nonlinearity',
    subtitle: `GF ${+p.gf.toPrecision(3)}, ν ${+p.nu.toPrecision(3)}, no leads`,
    x: { label: 'Strain ε', unit: 'µε' },
    y: [{ id: 'e', label: 'Nonlinearity η', unit: '%' }],
    series: fams.map(([label, c, members], i) => {
      const q: StrainSetup = { ...p, config: c, rLead: 0 };
      const [a, b] = strainDomain(c, p.gf, p.nu);
      const ok = es.filter((e) => e > a * 0.98 && e < b * 0.98);
      return { label, x: ok.map((e) => e * 1e6), y: ok.map((e) => (1 - deltaOut(q, e, false) / linearOut(q, e)) * 100), axis: 'e', color: colors[i], width: members.includes(s.config) ? 2.4 : 1.2 };
    }),
    markers: eps !== 0 ? [{ x: eps * 1e6, y: (1 - deltaOut(p, eps, false) / linearOut(p, eps)) * 100, axis: 'e', label: 'now' }] : [],
  };
  // lead-wire loss vs lead resistance for the present arrangement
  const rMax = Math.max(10, 3 * s.rLead, p.rg * 0.02);
  const rs = Array.from({ length: 101 }, (_, i) => (rMax * i) / 100);
  const e0 = eps !== 0 ? eps : 1000e-6;
  const loss = (q: StrainSetup) => rs.map((r) => (deltaOut({ ...q, rLead: r }, e0) / deltaOut({ ...q, rLead: 0 }, e0) - 1) * 100);
  const series = isQuarter(s)
    ? [
        { label: '2-wire', x: rs, y: loss({ ...p, threeWire: false }), axis: 'l', color: '#8b1e1e', width: !s.threeWire ? 2.2 : 1.3 },
        { label: '3-wire', x: rs, y: loss({ ...p, threeWire: true }), axis: 'l', color: '#1f4e5f', width: s.threeWire ? 2.2 : 1.3 },
      ]
    : isFull(s)
      ? [
          { label: '4-wire', x: rs, y: loss({ ...p, sense: false }), axis: 'l', color: '#8b1e1e', width: !s.sense ? 2.2 : 1.3 },
          { label: '6-wire (sensed)', x: rs, y: loss({ ...p, sense: true }), axis: 'l', color: '#1f4e5f', width: s.sense ? 2.2 : 1.3 },
        ]
      : [{ label: leadNote(s), x: rs, y: loss(p), axis: 'l', color: '#1f4e5f', width: 2.2 }];
  const leadGraph: GraphSpec = {
    id: 'lead-loss',
    title: 'Lead-wire loss',
    subtitle: `Signal change vs a bridge without leads, at ${fE(e0, 4)}`,
    x: { label: 'Resistance of one lead R_ℓ', unit: 'Ω' },
    y: [{ id: 'l', label: 'Signal change', unit: '%' }],
    series,
    vlines: s.rLead > 0 ? [{ value: s.rLead, label: `R_ℓ = ${si(s.rLead, 'Ω', 3)}`, color: '#9a8f7a' }] : [],
  };
  return [out, nlGraph, leadGraph];
}

export const def: CalcDef<StrainState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact four-arm bridge with gauge arms R_g(1 + GF·ε_i) for the seven arrangements of Vishay Micro-Measurements TN-507-1 Table 1 (plus a quarter bridge with dummy gauge), lead resistance added to the arms (2-/3-wire) or to the excitation (4-/6-wire), constant-voltage excitation; nonlinearity η = 1 − ΔV_o/(E·N·GF·ε/4); strain and gauge factor found by Brent inversion of the same equation.',
  fields,
  defaults,
  solve: {
    default: 'vout',
    analysis: 'vout',
    options: [
      { key: 'vout', label: 'Output from strain (analysis)' },
      { key: 'strain', label: 'Strain from a measured output' },
      { key: 'gf', label: 'Gauge factor from a calibration point' },
    ],
  },
  compute,
  examples: [
    { id: 'quarter', label: '350 Ω quarter bridge, 3-wire, 1000 µε at 5 V, gain 500 into a 16-bit ADC', state: defaults() },
    { id: 'tn507-ex1', label: 'TN-507 example 1: quarter bridge reads 15 000 µε (GF 2) — actual strain?', state: { ...defaults(), solveFor: 'strain', config: 'q', rg: 120, gf: 2, vex: 5, vout: 0.0375, rLead: 0, readout: false } },
    { id: 'bending', label: 'Cantilever in bending, half bridge ±ε (linear), 2.1 GF', state: { ...defaults(), config: 'hBend', gf: 2.1, strain: 500e-6, readout: false } },
    { id: 'column', label: 'Load column, full Poisson bridge, ν = 0.3, 10 V, 4-wire leads', state: { ...defaults(), config: 'fColumn', strain: 1500e-6, vex: 10, rLead: 2, sense: false, readout: false } },
    { id: 'twowire', label: '2-wire quarter bridge on 20 m of 26 AWG (2.7 Ω per lead)', state: { ...defaults(), config: 'q', rg: 120, threeWire: false, rLead: 2.7, readout: false } },
    { id: 'gf-cal', label: 'Gauge factor from a calibration: 1000 µε gave 2.62 mV at 5 V (quarter)', state: { ...defaults(), solveFor: 'gf', config: 'q', strain: 1000e-6, vout: 2.62e-3, rLead: 0, readout: false } },
  ],
};
