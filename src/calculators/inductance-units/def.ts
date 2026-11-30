/**
 * Inductance unit converter — calculator definition. DOM-free. Built on the shared converter kit.
 *
 * Every row is an exact multiple of the henry.
 * Sources:
 *   BIPM, The International System of Units (SI Brochure), 9th ed. 2019: henry (H = Wb/A, Table 4), SI prefixes
 *     (Table 7), c = 299 792 458 m/s exact (Table 1).
 *   NIST SP 811 (2008), Appendix B.9 “Electricity and magnetism”: abhenry = 1.0 E−09 H (exact),
 *     stathenry = 8.987 552 E+11 H (rounded; = c² × 10⁻⁹ H with c in cm/s).
 */

import { type ConverterSpec, type ConvState, C0, logGraph, makeConverterDef, siText } from '../resistance-units/kit';

export const ID = 'unit-conversion/inductance-units';

const ESU = (C0 / 1e8) ** 2; // stathenry = ESU × 10¹¹ H

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact SI prefix ratios of the henry (BIPM SI Brochure 9th ed., Tables 4 and 7); abhenry = 10⁻⁹ H and stathenry = c²·10⁻⁹ H (c in cm/s), checked against NIST SP 811 Appendix B.9; reactance X_L = 2πfL.',
  quantity: 'Inductance',
  symbol: 'L',
  base: 'H',
  units: [
    { key: 'pH', sym: 'pH', name: 'Picohenries', m: 1, e: -12, help: '1 pH = 10⁻¹² H. Package and via inductances, ESL of small capacitors.' },
    { key: 'nH', sym: 'nH', name: 'Nanohenries', m: 1, e: -9, help: '1 nH = 10⁻⁹ H. RF inductors, bond wires and PCB traces.' },
    { key: 'uH', sym: 'µH', name: 'Microhenries', m: 1, e: -6, help: '1 µH = 10⁻⁶ H. Switching-regulator inductors, EMI filters.' },
    { key: 'mH', sym: 'mH', name: 'Millihenries', m: 1, e: -3, help: '1 mH = 10⁻³ H. Common-mode chokes, audio crossovers.' },
    { key: 'H', sym: 'H', name: 'Henries', m: 1, help: 'The SI unit: 1 H = 1 Wb/A = 1 V·s/A (BIPM SI Brochure, Table 4). Mains chokes and transformer windings.' },
    { key: 'abhenry', sym: 'abH', name: 'Abhenries (EMU)', m: 1, e: -9, help: 'CGS electromagnetic unit: 1 abH = 10⁻⁹ H = 1 nH exactly (NIST SP 811, App. B.9). In Gaussian units an inductance is also given in centimetres: 1 cm = 1 abH.', note: 'exact' },
    { key: 'stathenry', sym: 'statH', name: 'Stathenries (ESU)', m: ESU, e: 11, help: 'CGS electrostatic unit: 1 statH = c²·10⁻⁹ H with c in cm/s ≈ 8.987 552 × 10¹¹ H (NIST SP 811, App. B.9).', note: 'from c' },
  ],
  sections: [
    { title: 'Inductance', units: ['pH', 'nH', 'uH', 'mH', 'H'] },
    { title: 'CGS units', units: ['abhenry', 'stathenry'] },
  ],
  range: { hi: 1e15 },
  limitNote: 'Inductance is taken as a magnitude from 0 up to 10¹⁵ H: a self-inductance is never negative, and anything larger is almost always a typing slip.',
  defaults: { given: 'uH', value: 10 },
  examples: [
    { id: 'default', label: '10 µH buck inductor (µH in)', given: 'uH', value: 10 },
    { id: 'rf', label: '33 nH RF inductor (nH in)', given: 'nH', value: 33 },
    { id: 'esl', label: '450 pH capacitor ESL (pH in)', given: 'pH', value: 450 },
    { id: 'choke', label: '4.7 mH common-mode choke (mH in)', given: 'mH', value: 4.7 },
    { id: 'abhenry', label: '1000 abhenries = 1 µH (abH in)', given: 'abhenry', value: 1000 },
  ],
  primary: [],
  handover: ['uH', 'nH'],
  ticks: [
    [1e-12, 'pH'],
    [1e-9, 'nH'],
    [1e-6, 'µH'],
    [1e-3, 'mH'],
    [1, 'H'],
    [1e3, 'kH'],
  ],
  scale: [-12, 3],
  part: 'inductor',
  readout: ['nH', 'uH', 'mH', 'H', 'abhenry'],
  extra: (L) => {
    const ok = L !== null && L > 0;
    const xl = (f: number) => 2 * Math.PI * f * L!;
    const f50 = ok ? 50 / (2 * Math.PI * L!) : 1e6;
    const c0 = Math.round(Math.log10(f50));
    const from = 10 ** Math.max(-3, c0 - 3);
    const to = 10 ** Math.min(15, Math.max(-3, c0 - 3) + 6);
    return {
      results: ok
        ? [
            { key: 'xl1k', label: 'Reactance at 1 kHz', symbol: 'X_L', value: xl(1e3), unit: 'Ω', display: siText(xl(1e3), 'Ω', 4), group: 'Reactance 2πfL' },
            { key: 'xl1M', label: 'Reactance at 1 MHz', symbol: 'X_L', value: xl(1e6), unit: 'Ω', display: siText(xl(1e6), 'Ω', 4), group: 'Reactance 2πfL' },
            { key: 'f50', label: 'X_L = 50 Ω at', symbol: 'f', value: f50, unit: 'Hz', display: siText(f50, 'Hz', 4), group: 'Reactance 2πfL' },
          ]
        : [],
      graphs: ok
        ? [
            logGraph({
              id: 'reactance',
              title: 'Reactance of this inductance',
              x: { label: 'Frequency f', unit: 'Hz', from, to },
              y: { label: 'Inductive reactance', unit: 'Ω' },
              curves: [{ label: `L = ${siText(L!, 'H', 4)}`, f: xl }],
              point: f50 >= from && f50 <= to ? { x: f50, y: 50, label: '50 Ω' } : undefined,
            }),
          ]
        : [],
      notes: ok ? [] : ['An inductance of 0 has no reactance curve (it is a short circuit at every frequency).'],
    };
  },
};

export const def = makeConverterDef(spec);
export type InductanceState = ConvState;
