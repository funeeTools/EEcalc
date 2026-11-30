/**
 * Capacitance unit converter — calculator definition. DOM-free. Built on the shared converter kit.
 *
 * Every row is an exact multiple of the farad.
 * Sources:
 *   BIPM, The International System of Units (SI Brochure), 9th ed. 2019: farad (F = C/V, Table 4), SI prefixes
 *     (Table 7), c = 299 792 458 m/s exact (Table 1).
 *   NIST SP 811 (2008), Appendix B.9 “Electricity and magnetism”: abfarad = 1.0 E+09 F (exact),
 *     statfarad = 1.112 650 E−12 F (rounded; = 1/(c² × 10⁻⁹) F with c in cm/s).
 *   The legacy markings “mfd” (µF) and “µµF”/“mmfd” (pF) are from old capacitor labels; from memory (NOTES).
 */

import { type ConverterSpec, type ConvState, C0, logGraph, makeConverterDef, siText } from '../resistance-units/kit';

export const ID = 'unit-conversion/capacitance-units';

const ESU = (C0 / 1e8) ** 2; // statfarad = 1/(ESU × 10¹¹) F

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact SI prefix ratios of the farad (BIPM SI Brochure 9th ed., Tables 4 and 7); abfarad = 10⁹ F and statfarad = 1/(c²·10⁻⁹) F (c in cm/s), checked against NIST SP 811 Appendix B.9; reactance X_C = 1/(2πfC).',
  quantity: 'Capacitance',
  symbol: 'C',
  base: 'F',
  units: [
    { key: 'fF', sym: 'fF', name: 'Femtofarads', m: 1, e: -15, help: '1 fF = 10⁻¹⁵ F. Parasitic and on-chip capacitances.' },
    { key: 'pF', sym: 'pF', name: 'Picofarads (µµF)', m: 1, e: -12, help: '1 pF = 10⁻¹² F. Old parts and schematics write it µµF or mmfd (micro-microfarad).' },
    { key: 'nF', sym: 'nF', name: 'Nanofarads', m: 1, e: -9, help: '1 nF = 10⁻⁹ F = 1000 pF. Rare in older US practice, which wrote 0.001 µF instead.' },
    { key: 'uF', sym: 'µF', name: 'Microfarads (mfd)', m: 1, e: -6, help: '1 µF = 10⁻⁶ F. Old labels write MFD or mfd for microfarad (not millifarad); also seen as uF.' },
    { key: 'mF', sym: 'mF', name: 'Millifarads', m: 1, e: -3, help: '1 mF = 10⁻³ F = 1000 µF. Large electrolytics are usually still marked in µF.' },
    { key: 'F', sym: 'F', name: 'Farads', m: 1, help: 'The SI unit: 1 F = 1 C/V (BIPM SI Brochure, Table 4). Supercapacitors.' },
    { key: 'abfarad', sym: 'abF', name: 'Abfarads (EMU)', m: 1, e: 9, help: 'CGS electromagnetic unit: 1 abF = 10⁹ F exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'statfarad', sym: 'statF', name: 'Statfarads (ESU)', m: 1 / ESU, e: -11, help: 'CGS electrostatic unit: 1 statF = 1/(c²·10⁻⁹) F with c in cm/s ≈ 1.112 650 pF (NIST SP 811, App. B.9). In Gaussian units a capacitance is also given in centimetres: 1 cm = 1 statF.', note: 'from c' },
  ],
  sections: [
    { title: 'Capacitance', units: ['fF', 'pF', 'nF', 'uF', 'mF', 'F'] },
    { title: 'CGS units', units: ['abfarad', 'statfarad'] },
  ],
  range: { hi: 1e12 },
  limitNote: 'Capacitance is taken as a magnitude from 0 up to 10¹² F: a capacitor is never negative, and anything larger is almost always a typing slip.',
  defaults: { given: 'nF', value: 100 },
  examples: [
    { id: 'default', label: '100 nF decoupling cap (nF in)', given: 'nF', value: 100 },
    { id: 'mfd', label: 'Old label .047 MFD = 47 nF (µF in)', given: 'uF', value: 0.047 },
    { id: 'mmfd', label: '220 µµF (mmfd) = 220 pF (pF in)', given: 'pF', value: 220 },
    { id: 'supercap', label: 'Supercapacitor 10 F (F in)', given: 'F', value: 10 },
    { id: 'statfarad', label: '1 statfarad = 1.1127 pF (statF in)', given: 'statfarad', value: 1 },
  ],
  primary: [],
  handover: ['nF', 'uF'],
  ticks: [
    [1e-15, 'fF'],
    [1e-12, 'pF'],
    [1e-9, 'nF'],
    [1e-6, 'µF'],
    [1e-3, 'mF'],
    [1, 'F'],
    [1e3, 'kF'],
  ],
  scale: [-15, 3],
  part: 'capacitor',
  readout: ['pF', 'nF', 'uF', 'F', 'statfarad'],
  extra: (C) => {
    const ok = C !== null && C > 0;
    const xc = (f: number) => 1 / (2 * Math.PI * f * C!);
    // a 6-decade frequency span centred on the frequency where |X_C| = 1 Ω … 1 kΩ is useful for this C
    const f50 = ok ? 1 / (2 * Math.PI * 50 * C!) : 1e6;
    const c0 = Math.round(Math.log10(f50));
    const from = 10 ** Math.max(-3, c0 - 3);
    const to = 10 ** Math.min(15, Math.max(-3, c0 - 3) + 6);
    return {
      results: ok
        ? [
            { key: 'xc1k', label: 'Reactance at 1 kHz', symbol: 'X_C', value: xc(1e3), unit: 'Ω', display: siText(xc(1e3), 'Ω', 4), group: 'Reactance 1/(2πfC)' },
            { key: 'xc1M', label: 'Reactance at 1 MHz', symbol: 'X_C', value: xc(1e6), unit: 'Ω', display: siText(xc(1e6), 'Ω', 4), group: 'Reactance 1/(2πfC)' },
            { key: 'f50', label: '|X_C| = 50 Ω at', symbol: 'f', value: f50, unit: 'Hz', display: siText(f50, 'Hz', 4), group: 'Reactance 1/(2πfC)' },
          ]
        : [],
      graphs: ok
        ? [
            logGraph({
              id: 'reactance',
              title: 'Reactance of this capacitance',
              x: { label: 'Frequency f', unit: 'Hz', from, to },
              y: { label: 'Capacitive reactance', unit: 'Ω' },
              curves: [{ label: `C = ${siText(C!, 'F', 4)}`, f: xc }],
              point: f50 >= from && f50 <= to ? { x: f50, y: 50, label: '50 Ω' } : undefined,
            }),
          ]
        : [],
      notes: ok ? [] : ['A capacitance of 0 has no reactance curve (it is an open circuit at every frequency).'],
    };
  },
};

export const def = makeConverterDef(spec);
export type CapacitanceState = ConvState;
