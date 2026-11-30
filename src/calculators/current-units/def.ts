/**
 * Current unit converter — calculator definition. DOM-free. Built on the shared converter kit.
 *
 * Every row is an exact multiple of the ampere; the level in dBµA is 20·log10(|I| / 1 µA).
 * Sources:
 *   BIPM, The International System of Units (SI Brochure), 9th ed. 2019: ampere (base unit, defined by the
 *     elementary charge e, §2.3.1), SI prefixes (Table 7), c = 299 792 458 m/s exact (Table 1).
 *   NIST SP 811 (2008), Appendix B.9 “Electricity and magnetism”: abampere = biot = 1.0 E+01 A (exact),
 *     statampere = 3.335 641 E−10 A (rounded; = 10/c A with c in cm/s).
 *   Level in dBµA: the usual field-quantity level L = 20·log10(I/I₀) dB with the reference I₀ = 1 µA named in the
 *     unit, as read from EMC current probes (convention, from memory; the dB converter page covers levels in full).
 */

import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText, spanAround } from '../resistance-units/kit';

export const ID = 'unit-conversion/current-units';

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact SI prefix ratios of the ampere (BIPM SI Brochure 9th ed., Table 7); abampere (biot) = 10 A and statampere = 10/c A (c in cm/s), checked against NIST SP 811 Appendix B.9; level L = 20·log10(|I| / 1 µA) dBµA.',
  quantity: 'Current',
  symbol: 'I',
  base: 'A',
  units: [
    { key: 'pA', sym: 'pA', name: 'Picoamperes', m: 1, e: -12, help: '1 pA = 10⁻¹² A. Input bias currents of FET op-amps, leakage.' },
    { key: 'nA', sym: 'nA', name: 'Nanoamperes', m: 1, e: -9, help: '1 nA = 10⁻⁹ A. Sleep currents, photodiode dark currents.' },
    { key: 'uA', sym: 'µA', name: 'Microamperes', m: 1, e: -6, help: '1 µA = 10⁻⁶ A. Quiescent currents, bias networks.' },
    { key: 'mA', sym: 'mA', name: 'Milliamperes', m: 1, e: -3, help: '1 mA = 10⁻³ A. LEDs, 4–20 mA loops, logic loads.' },
    { key: 'A', sym: 'A', name: 'Amperes', m: 1, help: 'The SI base unit of electric current (BIPM SI Brochure, §2.3.1). A current, not a current density (A/m² or A/mm², which needs the conductor’s cross-section).' },
    { key: 'kA', sym: 'kA', name: 'Kiloamperes', m: 1, e: 3, help: '1 kA = 10³ A. Fault and surge currents, welding, lightning.' },
    { key: 'abampere', sym: 'abA', name: 'Abamperes (biot)', m: 1, e: 1, help: 'CGS electromagnetic unit: 1 abA = 1 biot (Bi) = 10 A exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'statampere', sym: 'statA', name: 'Statamperes (ESU)', m: 1 / 2.99792458, e: -9, help: 'CGS electrostatic unit: 1 statA = 10/c A with c in cm/s ≈ 3.335 641 × 10⁻¹⁰ A (NIST SP 811, App. B.9).', note: 'from c' },
  ],
  sections: [
    { title: 'Current', units: ['pA', 'nA', 'uA', 'mA', 'A', 'kA'] },
    { title: 'CGS units', units: ['abampere', 'statampere'] },
  ],
  range: { hi: 1e9 },
  negative: true,
  limitNote: 'Currents up to 10⁹ A either way are accepted; anything larger is almost always a typing slip.',
  defaults: { given: 'mA', value: 20 },
  examples: [
    { id: 'default', label: '20 mA loop current (mA in)', given: 'mA', value: 20 },
    { id: 'bias', label: '1.5 pA op-amp bias current (pA in)', given: 'pA', value: 1.5 },
    { id: 'emc', label: '40 dBµA = 100 µA (µA in)', given: 'uA', value: 100 },
    { id: 'reverse', label: 'Charging −2.5 A (A in, negative)', given: 'A', value: -2.5 },
    { id: 'statampere', label: '1 statampere = 0.3336 nA (statA in)', given: 'statampere', value: 1 },
  ],
  primary: [],
  handover: ['A', 'mA'],
  ticks: [
    [1e-12, 'pA'],
    [1e-9, 'nA'],
    [1e-6, 'µA'],
    [1e-3, 'mA'],
    [1, 'A'],
    [1e3, 'kA'],
    [1e6, 'MA'],
  ],
  scale: [-12, 6],
  part: 'current',
  readout: ['uA', 'mA', 'A', 'abampere', 'statampere'],
  extra: (I) => {
    const a = I === null ? 0 : Math.abs(I);
    const lvl = (x: number) => 20 * Math.log10(x / 1e-6);
    const [from, to] = spanAround(a, 3, 3, 1e-15, 1e9, 1e-3);
    return {
      results: [
        a > 0
          ? { key: 'dbua', label: 'Level', symbol: 'L_I', value: lvl(a), unit: 'dBµA', display: `${fmtNum(lvl(a), 8)} dBµA`, group: 'Level (magnitude)', note: 're 1 µA' }
          : { key: 'dbua', label: 'Level', symbol: 'L_I', value: null, unit: 'dBµA', display: '−∞ dBµA (zero current)', group: 'Level (magnitude)' },
      ],
      graphs: [
        logGraph({
          id: 'level',
          title: 'Current level in dBµA',
          x: { label: 'Current |I|', unit: 'A', from, to },
          y: { label: 'Level', unit: 'dBµA', log: false },
          curves: [{ label: 'L = 20·log₁₀(|I| / 1 µA)', f: lvl }],
          point: a > 0 ? { x: a, y: lvl(a), label: siText(a, 'A', 4) } : undefined,
        }),
      ],
      notes: I !== null && I < 0 ? ['A negative current flows against the reference arrow; the level in dBµA uses its magnitude.'] : [],
    };
  },
};

export const def = makeConverterDef(spec);
export type CurrentState = ConvState;
