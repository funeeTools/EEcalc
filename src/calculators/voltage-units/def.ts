/**
 * Voltage unit converter — calculator definition. DOM-free. Built on the shared converter kit.
 *
 * Every row is an exact multiple of the volt; the levels dBV, dBµV and dBu are 20·log10(|V| / V₀).
 * Sources:
 *   BIPM, The International System of Units (SI Brochure), 9th ed. 2019: volt (V = W/A, Table 4), SI prefixes
 *     (Table 7), c = 299 792 458 m/s exact (Table 1).
 *   NIST SP 811 (2008), Appendix B.9 “Electricity and magnetism”: abvolt = 1.0 E−08 V (exact),
 *     statvolt = 2.997 925 E+02 V (rounded; = c × 10⁻⁸ V with c in cm/s = 299.792 458 V).
 *   Levels: V₀ = 1 V (dBV), 1 µV (dBµV) and √0.6 V ≈ 0.7746 V (dBu, the rms voltage of 1 mW in 600 Ω), the same
 *     references as the dB converter page (rf/db-converter), which covers power levels and impedances in full.
 */

import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText, spanAround } from '../resistance-units/kit';

export const ID = 'unit-conversion/voltage-units';

const DBU_REF = Math.sqrt(0.6); // V: 1 mW in 600 Ω

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact SI prefix ratios of the volt (BIPM SI Brochure 9th ed., Tables 4 and 7); abvolt = 10⁻⁸ V and statvolt = c·10⁻⁸ V = 299.792 458 V (c in cm/s), checked against NIST SP 811 Appendix B.9; levels 20·log10(|V|/V₀) with V₀ = 1 V, 1 µV, √0.6 V.',
  quantity: 'Voltage',
  symbol: 'V',
  base: 'V',
  units: [
    { key: 'nV', sym: 'nV', name: 'Nanovolts', m: 1, e: -9, help: '1 nV = 10⁻⁹ V. Noise densities (nV/√Hz) and thermocouple resolution.' },
    { key: 'uV', sym: 'µV', name: 'Microvolts', m: 1, e: -6, help: '1 µV = 10⁻⁶ V. Receiver sensitivity, EMC limits (dBµV), offset drift.' },
    { key: 'mV', sym: 'mV', name: 'Millivolts', m: 1, e: -3, help: '1 mV = 10⁻³ V. Shunt and sensor signals, ripple.' },
    { key: 'V', sym: 'V', name: 'Volts', m: 1, help: 'The SI unit: 1 V = 1 W/A (BIPM SI Brochure, Table 4).' },
    { key: 'kV', sym: 'kV', name: 'Kilovolts', m: 1, e: 3, help: '1 kV = 10³ V. Isolation ratings, ESD test levels, distribution lines.' },
    { key: 'MV', sym: 'MV', name: 'Megavolts', m: 1, e: 6, help: '1 MV = 10⁶ V. Lightning, particle accelerators, impulse test generators.' },
    { key: 'abvolt', sym: 'abV', name: 'Abvolts (EMU)', m: 1, e: -8, help: 'CGS electromagnetic unit: 1 abV = 10⁻⁸ V exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'statvolt', sym: 'statV', name: 'Statvolts (ESU)', m: 2.99792458, e: 2, help: 'CGS electrostatic unit: 1 statV = c·10⁻⁸ V with c in cm/s = 299.792 458 V (NIST SP 811, App. B.9, rounded there to 299.7925 V).', note: 'from c' },
  ],
  sections: [
    { title: 'Voltage', units: ['nV', 'uV', 'mV', 'V', 'kV', 'MV'] },
    { title: 'CGS units', units: ['abvolt', 'statvolt'] },
  ],
  range: { hi: 1e9 },
  negative: true,
  limitNote: 'Voltages up to 10⁹ V either way are accepted; anything larger is almost always a typing slip.',
  defaults: { given: 'V', value: 3.3 },
  examples: [
    { id: 'default', label: '3.3 V logic supply (V in)', given: 'V', value: 3.3 },
    { id: 'emc', label: 'EMC limit 40 dBµV = 100 µV (µV in)', given: 'uV', value: 100 },
    { id: 'line', label: '0.7746 V line level ≈ 0 dBu (V in)', given: 'V', value: 0.7746 },
    { id: 'hv', label: '−15 kV ESD discharge (kV in)', given: 'kV', value: -15 },
    { id: 'statvolt', label: '1 statvolt = 299.79 V (statV in)', given: 'statvolt', value: 1 },
  ],
  primary: [],
  handover: ['V', 'mV'],
  ticks: [
    [1e-9, 'nV'],
    [1e-6, 'µV'],
    [1e-3, 'mV'],
    [1, 'V'],
    [1e3, 'kV'],
    [1e6, 'MV'],
  ],
  scale: [-9, 6],
  part: 'voltage',
  readout: ['mV', 'V', 'kV', 'abvolt', 'statvolt'],
  extra: (V) => {
    const a = V === null ? 0 : Math.abs(V);
    const lv = (ref: number) => (x: number) => 20 * Math.log10(x / ref);
    const levels: [string, string, number, string][] = [
      ['dbv', 'dBV', 1, 're 1 V'],
      ['dbuv', 'dBµV', 1e-6, 're 1 µV'],
      ['dbu', 'dBu', DBU_REF, 're 0.7746 V (1 mW in 600 Ω)'],
    ];
    const [from, to] = spanAround(a, 3, 3, 1e-12, 1e9, 1);
    return {
      results: levels.map(([key, unit, ref, note]) =>
        a > 0
          ? { key, label: `Level in ${unit}`, symbol: 'L_V', value: lv(ref)(a), unit, display: `${fmtNum(lv(ref)(a), 8)} ${unit}`, group: 'Level (magnitude)', note }
          : { key, label: `Level in ${unit}`, symbol: 'L_V', value: null, unit, display: `−∞ ${unit} (zero voltage)`, group: 'Level (magnitude)' },
      ),
      graphs: [
        logGraph({
          id: 'level',
          title: 'Voltage level in dBV, dBu and dBµV',
          x: { label: 'Voltage |V|', unit: 'V', from, to },
          y: { label: 'Level', unit: 'dB', log: false },
          // dBu runs 2.2 dB above dBV: a different hue and a dash keep the two lines apart
          curves: levels.map(([, unit, ref]) => ({ label: unit, f: lv(ref), ...(unit === 'dBu' ? { color: '#6b5b95', dash: [6, 4] } : {}) })),
          point: a > 0 ? { x: a, y: lv(1)(a), label: siText(a, 'V', 4) } : undefined,
        }),
      ],
      notes: [
        'Levels use the magnitude of the voltage and the same kind of value as the input (rms for rms, peak for peak); power levels such as dBm need an impedance: use the dB converter page.',
        ...(V !== null && V < 0 ? ['A negative voltage is a polarity; the levels use its magnitude.'] : []),
      ],
    };
  },
};

export const def = makeConverterDef(spec);
export type VoltageState = ConvState;
