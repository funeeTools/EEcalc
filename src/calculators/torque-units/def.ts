/**
 * Torque unit converter — calculator definition. DOM-free.
 *
 * Every row is an exact multiple of the newton metre, built from the defined force and length units:
 *   kgf = 9.806 65 N (standard gravity g_n, exact); lbf = 0.453 592 37 kg × g_n = 4.448 221 615 260 5 N (exact);
 *   ozf = lbf / 16 (exact); gf = kgf / 1000; dyn = 10⁻⁵ N; in = 0.0254 m and ft = 0.3048 m (exact).
 * Sources:
 *   NIST SP 811 (2008), Appendix B.8/B.9 “Moment of force or torque, bending moment”: dyn·cm = 1.0 E−07 N·m,
 *     kgf·m = 9.806 65 E+00 N·m, ozf·in = 7.061 552 E−03 N·m, lbf·in = 1.129 848 E−01 N·m, lbf·ft = 1.355 818 E+00 N·m;
 *     footnotes 22 (lb = 0.453 592 37 kg exact) and 23 (lbf = 4.448 221 615 260 5 N exact, kgf = 9.806 65 N exact).
 *   BIPM SI Brochure, 9th ed. 2019: newton metre (Table 4 note: N·m, not J, for torque), SI prefixes (Table 7).
 */

import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText } from '../resistance-units/kit';

export const ID = 'unit-conversion/torque-units';

/** Defined force units in newtons (exact by definition, NIST SP 811 footnotes 22–23). */
export const GN = 9.80665;
export const LBF = 0.45359237 * GN; // 4.448 221 615 260 5 N
export const OZF = LBF / 16;
export const IN = 0.0254;
export const FT = 0.3048;

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact ratios to the newton metre from the defined force units (kgf = 9.806 65 N, lbf = 0.453 592 37 kg × g_n, ozf = lbf/16, dyn = 10⁻⁵ N) and lengths (in = 25.4 mm, ft = 0.3048 m), checked against NIST SP 811 (2008) Appendix B.8/B.9; SI prefixes from the BIPM SI Brochure 9th ed. Table 7.',
  quantity: 'Torque',
  symbol: 'T',
  base: 'N·m',
  units: [
    { key: 'uNm', sym: 'µN·m', name: 'Micronewton metres', m: 1, e: -6, help: '1 µN·m = 10⁻⁶ N·m. Watch movements, galvanometers, small vibration motors.' },
    { key: 'mNm', sym: 'mN·m', name: 'Millinewton metres', m: 1, e: -3, help: '1 mN·m = 10⁻³ N·m. The usual unit on small DC, coreless and stepper motor data sheets.' },
    { key: 'Nm', sym: 'N·m', name: 'Newton metres', m: 1, help: 'The SI unit of torque: a force of 1 N acting at 1 m from the axis (BIPM SI Brochure). Written N·m, not J, although the dimensions match.' },
    { key: 'kNm', sym: 'kN·m', name: 'Kilonewton metres', m: 1, e: 3, help: '1 kN·m = 10³ N·m. Traction motors, wind turbine shafts, engine crankshafts.' },
    { key: 'Ncm', sym: 'N·cm', name: 'Newton centimetres', m: 1, e: -2, help: '1 N·cm = 0.01 N·m. Common on stepper motor holding-torque specs (e.g. 40 N·cm for a NEMA 17).' },
    { key: 'ozin', sym: 'ozf·in', name: 'Ounce-force inches', m: OZF * IN, help: 'Ounce-force × inch, written oz·in on US motor data sheets: 1 ozf·in = 7.061 551 8 mN·m exactly from ozf = lbf/16 (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'lbin', sym: 'lbf·in', name: 'Pound-force inches', m: LBF * IN, help: '1 lbf·in = 0.112 984 829 N·m exactly (NIST SP 811, App. B.9). Fastener and small gearbox torques.', note: 'exact' },
    { key: 'lbft', sym: 'lbf·ft', name: 'Pound-force feet', m: LBF * FT, help: '1 lbf·ft = 1.355 817 948 N·m exactly (NIST SP 811, App. B.9). Engine, wheel nut and large motor torques; often written ft·lb.', note: 'exact' },
    { key: 'gfcm', sym: 'gf·cm', name: 'Gram-force centimetres', m: GN, e: -5, help: '1 gf·cm = 9.806 65 × 10⁻⁵ N·m exactly (gf = g_n × 1 g). Small DC and vibration motor data sheets.', note: 'exact' },
    { key: 'kgfcm', sym: 'kgf·cm', name: 'Kilogram-force cm', m: GN, e: -2, help: '1 kgf·cm = 0.098 066 5 N·m exactly. Written kg·cm on hobby servo and stepper data sheets (e.g. “stall torque 9.4 kg·cm”).', note: 'exact' },
    { key: 'kgfm', sym: 'kgf·m', name: 'Kilogram-force metres', m: GN, help: '1 kgf·m = 9.806 65 N·m exactly (NIST SP 811, App. B.9; kgf defined with g_n = 9.806 65 m/s²).', note: 'exact' },
    { key: 'dyncm', sym: 'dyn·cm', name: 'Dyne centimetres', m: 1, e: -7, help: 'CGS unit: 1 dyn·cm = 10⁻⁷ N·m exactly (NIST SP 811, App. B.9). Seen in old physics texts and some instrument specs.', note: 'exact' },
  ],
  sections: [
    { title: 'SI units', units: ['uNm', 'mNm', 'Ncm', 'Nm', 'kNm'] },
    { title: 'US customary units', units: ['ozin', 'lbin', 'lbft'] },
    { title: 'Gravitational metric and CGS', units: ['gfcm', 'kgfcm', 'kgfm', 'dyncm'] },
  ],
  range: { hi: 1e9 },
  limitNote:
    'Torque is converted as a magnitude from 0 up to 10⁹ N·m (the direction of rotation does not change the unit). Anything larger is almost always a typing slip.',
  defaults: { given: 'kgfcm', value: 9.4 },
  examples: [
    { id: 'default', label: 'Hobby servo 9.4 kg·cm (kgf·cm in)', given: 'kgfcm', value: 9.4 },
    { id: 'nema17', label: 'NEMA 17 stepper 40 N·cm holding (N·cm in)', given: 'Ncm', value: 40 },
    { id: 'ozin', label: 'Stepper rated 125 oz·in (ozf·in in)', given: 'ozin', value: 125 },
    { id: 'coreless', label: 'Coreless DC motor 2.5 mN·m (mN·m in)', given: 'mNm', value: 2.5 },
    { id: 'wheelnut', label: 'Wheel nut 100 lbf·ft (lbf·ft in)', given: 'lbft', value: 100 },
  ],
  primary: ['ozin', 'kgfcm'],
  handover: ['Nm', 'mNm'],
  summary: ['Nm', 'ozin', 'kgfcm', 'lbin'],
  ticks: [
    [1e-6, 'µN·m'],
    [1e-3, 'mN·m'],
    [1, 'N·m'],
    [1e3, 'kN·m'],
  ],
  scale: [-6, 4],
  part: 'none',
  readout: ['Nm', 'mNm', 'ozin', 'kgfcm', 'lbin', 'lbft'],
  extra: (T) => {
    const t = T ?? 0;
    const w = (rpm: number) => (2 * Math.PI * rpm) / 60;
    return {
      results: [
        {
          key: 'force1cm',
          label: 'Force at 1 cm radius',
          symbol: 'F',
          value: t / 0.01,
          unit: 'N',
          display: `${siText(t / 0.01, 'N', 6)} = ${fmtNum(t / 0.01 / GN, 6)} kgf`,
          group: 'At the shaft',
          note: 'F = T / r',
        },
        {
          key: 'power1000',
          label: 'Shaft power at 1000 rpm',
          symbol: 'P',
          value: t * w(1000),
          unit: 'W',
          display: siText(t * w(1000), 'W', 6),
          group: 'At the shaft',
          note: 'P = T·ω',
        },
      ],
      graphs: t <= 0 ? [] : [
        logGraph({
          id: 'power',
          title: 'Shaft power P = T·ω at this torque',
          x: { label: 'Speed', unit: 'rpm', from: 1, to: 1e5 },
          y: { label: 'Shaft power P', unit: 'W' },
          curves: [{ label: `P at T = ${siText(t, 'N·m', 4)}`, f: (n) => t * w(n) }],
          point: { x: 1000, y: t * w(1000), label: `1000 rpm: ${siText(t * w(1000), 'W', 3)}` },
        }),
        logGraph({
          id: 'force',
          title: 'Force at a radius F = T / r',
          x: { label: 'Radius r (pulley, arm, wheel)', unit: 'm', from: 1e-3, to: 1 },
          y: { label: 'Force F', unit: 'N' },
          curves: [{ label: `F at T = ${siText(t, 'N·m', 4)}`, f: (r) => t / r }],
          point: { x: 0.01, y: t / 0.01, label: `1 cm: ${siText(t / 0.01, 'N', 3)}` },
        }),
      ],
      notes: t > 0 ? [] : ['A torque of 0 has no power or force to plot; the graphs return with any non-zero value.'],
    };
  },
};

export type TorqueState = ConvState;
export const def = makeConverterDef(spec);
