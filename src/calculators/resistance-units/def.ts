/**
 * Resistance unit converter — calculator definition. DOM-free.
 *
 * Every row is an exact multiple of the ohm; conductance rows are the reciprocal (G = 1/R).
 * Sources:
 *   BIPM, The International System of Units (SI Brochure), 9th ed. 2019: ohm (Ω = V/A) and siemens (S = A/V) as
 *     coherent derived units (Table 4), SI prefixes (Table 7), c = 299 792 458 m/s exact (Table 1).
 *   NIST SP 811 (2008), Appendix B.9 “Electricity and magnetism”: abohm = 1.0 E−09 Ω and abmho = 1.0 E+09 S (exact);
 *     statohm = 8.987 552 E+11 Ω and statmho = 1.112 650 E−12 S (rounded); mho = 1 S (exact).
 *   The ESU values follow from c: 1 statohm = c² × 10⁻⁹ Ω with c in cm/s … = (2.997 924 58)² × 10¹¹ Ω, which
 *     rounds to the SP 811 figure; the 2019 SI change of μ₀ shifts the CGS correspondences by < 10⁻⁹ (NOTES).
 */

import { type ConverterSpec, type ConvState, C0, logGraph, makeConverterDef, siText, spanAround } from './kit';

export const ID = 'unit-conversion/resistance-units';

const ESU = (C0 / 1e8) ** 2; // 8.987 551 787 368 176 4: statohm = ESU × 10¹¹ Ω

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact SI prefix ratios of the ohm (BIPM SI Brochure 9th ed., Tables 4 and 7); abohm = 10⁻⁹ Ω and statohm = c²·10⁻⁹ Ω (c in cm/s), checked against NIST SP 811 Appendix B.9; conductance G = 1/R in siemens (mho = S).',
  quantity: 'Resistance',
  symbol: 'R',
  base: 'Ω',
  recip: { quantity: 'Conductance', symbol: 'G', base: 'S' },
  units: [
    { key: 'uohm', sym: 'µΩ', name: 'Microohms', m: 1, e: -6, help: '1 µΩ = 10⁻⁶ Ω. Busbar joints and contact resistances.' },
    { key: 'mohm', sym: 'mΩ', name: 'Milliohms', m: 1, e: -3, help: '1 mΩ = 10⁻³ Ω. Current shunts, MOSFET on-resistance, PCB traces.' },
    { key: 'ohm', sym: 'Ω', name: 'Ohms', m: 1, help: 'The SI unit: 1 Ω = 1 V/A (BIPM SI Brochure, Table 4).' },
    { key: 'kohm', sym: 'kΩ', name: 'Kilohms', m: 1, e: 3, help: '1 kΩ = 10³ Ω. Often written “4k7” on schematics.' },
    { key: 'megohm', sym: 'MΩ', name: 'Megohms', m: 1, e: 6, help: '1 MΩ = 10⁶ Ω. Oscilloscope and meter inputs, pull-ups in low-power designs.' },
    { key: 'gigohm', sym: 'GΩ', name: 'Gigohms', m: 1, e: 9, help: '1 GΩ = 10⁹ Ω. Insulation resistance, electrometer inputs.' },
    { key: 'abohm', sym: 'abΩ', name: 'Abohms (EMU)', m: 1, e: -9, help: 'CGS electromagnetic unit: 1 abΩ = 10⁻⁹ Ω exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'statohm', sym: 'statΩ', name: 'Statohms (ESU)', m: ESU, e: 11, help: 'CGS electrostatic unit: 1 statΩ = c²·10⁻⁹ Ω with c in cm/s ≈ 8.987 552 × 10¹¹ Ω (NIST SP 811, App. B.9).', note: 'from c' },
    { key: 'S', sym: 'S', name: 'Siemens', m: 1, dim: 'recip', help: 'Conductance G = 1/R. The SI unit: 1 S = 1 A/V = 1/Ω (BIPM SI Brochure, Table 4).' },
    { key: 'mS', sym: 'mS', name: 'Millisiemens', m: 1, e: -3, dim: 'recip', help: '1 mS = 10⁻³ S, the conductance of 1 kΩ. Also the unit of transconductance g_m.' },
    { key: 'uS', sym: 'µS', name: 'Microsiemens', m: 1, e: -6, dim: 'recip', help: '1 µS = 10⁻⁶ S, the conductance of 1 MΩ. Water conductivity meters read µS/cm (a conductivity, not a conductance).' },
    { key: 'nS', sym: 'nS', name: 'Nanosiemens', m: 1, e: -9, dim: 'recip', help: '1 nS = 10⁻⁹ S, the conductance of 1 GΩ (insulation, leakage).' },
    { key: 'mho', sym: '℧', name: 'Mhos', m: 1, dim: 'recip', help: 'Older name of the siemens: 1 mho = 1 S exactly (NIST SP 811, App. B.9). Still seen on old data sheets and in US texts.', note: '= 1 S' },
    { key: 'abmho', sym: 'ab℧', name: 'Abmhos (EMU)', m: 1, e: 9, dim: 'recip', help: 'CGS electromagnetic unit of conductance: 1 abmho = 10⁹ S exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'statmho', sym: 'stat℧', name: 'Statmhos (ESU)', m: 1 / ESU, e: -11, dim: 'recip', help: 'CGS electrostatic unit of conductance: 1 statmho = 1/statohm ≈ 1.112 650 × 10⁻¹² S (NIST SP 811, App. B.9).', note: 'from c' },
  ],
  sections: [
    { title: 'Resistance', units: ['uohm', 'mohm', 'ohm', 'kohm', 'megohm', 'gigohm'] },
    { title: 'Conductance (1/R)', units: ['S', 'mS', 'uS', 'nS', 'mho'] },
    { title: 'CGS units', units: ['abohm', 'statohm', 'abmho', 'statmho'] },
  ],
  range: { lo: 1e-12, hi: 1e18 },
  limitNote:
    'Resistance and conductance are taken as magnitudes from 0 up to 10¹⁸ Ω (and 10¹² S): a resistor is never negative, and anything larger is almost always a typing slip.',
  defaults: { given: 'kohm', value: 4.7 },
  examples: [
    { id: 'default', label: '4.7 kΩ in every unit (kΩ in)', given: 'kohm', value: 4.7 },
    { id: 'shunt', label: 'Current shunt 0.5 mΩ (mΩ in)', given: 'mohm', value: 0.5 },
    { id: 'transconductance', label: 'g_m = 25 mS is 40 Ω (mS in)', given: 'mS', value: 25 },
    { id: 'insulation', label: 'Insulation 2.5 GΩ = 400 pS (GΩ in)', given: 'gigohm', value: 2.5 },
    { id: 'statohm', label: '1 statohm = 898.755 GΩ (statΩ in)', given: 'statohm', value: 1 },
  ],
  primary: [],
  handover: ['ohm', 'kohm'],
  ticks: [
    [1e-6, 'µΩ'],
    [1e-3, 'mΩ'],
    [1, 'Ω'],
    [1e3, 'kΩ'],
    [1e6, 'MΩ'],
    [1e9, 'GΩ'],
    [1e12, 'TΩ'],
  ],
  recipTicks: [
    [1e6, 'MS'],
    [1e3, 'kS'],
    [1, 'S'],
    [1e-3, 'mS'],
    [1e-6, 'µS'],
    [1e-9, 'nS'],
    [1e-12, 'pS'],
  ],
  scale: [-6, 12],
  part: 'resistor',
  readout: ['ohm', 'kohm', 'S', 'mS', 'abohm', 'statohm'],
  extra: (R) => {
    const [from, to] = spanAround(R, 3, 3, 1e-12, 1e18, 1e3);
    return {
      graphs: [
        logGraph({
          id: 'conductance',
          title: 'Conductance G = 1/R',
          x: { label: 'Resistance R', unit: 'Ω', from, to },
          y: { label: 'Conductance G', unit: 'S' },
          curves: [{ label: 'G = 1/R', f: (r) => 1 / r }],
          point: R !== null && R > 0 ? { x: R, y: 1 / R, label: siText(R, 'Ω', 4) } : undefined,
        }),
      ],
    };
  },
};

export type ResistanceState = ConvState;
export const def = makeConverterDef(spec);
