/**
 * Length unit converter — calculator definition. DOM-free.
 *
 * Every row is an exact multiple of the metre except the PCB copper-weight row (a convention, see below).
 * Sources:
 *   BIPM SI Brochure, 9th ed. 2019: metre (Table 2), SI prefixes (Table 7), c = 299 792 458 m/s exact (Table 1).
 *   NIST SP 811 (2008), Appendix B.8/B.9 “Length”: in = 2.54 E−02 m, ft = 3.048 E−01 m, yd = 9.144 E−01 m,
 *     mi = 1.609 344 E+03 m, nautical mile = 1.852 E+03 m, mil (0.001 in) = 2.54 E−05 m, microinch = 2.54 E−08 m,
 *     ångström = 1.0 E−10 m, micron = 1.0 E−06 m (all exact; the inch defined as 25.4 mm since 1959).
 *   Copper weight: 1 oz/ft² is a mass per area, exactly 28.349 523 125 g / 0.092 903 04 m² = 305.152 g/m²
 *     (oz and ft from SP 811). Its thickness depends on the foil density; the PCB trade convention is
 *     1 oz ≈ 1.37 mil ≈ 34.8 µm, used here as 34.79 µm to match the rest of this site (core/unitsets U_THICK).
 */

import { type ConverterSpec, type ConvState, C0, logGraph, makeConverterDef, siText, spanAround } from '../resistance-units/kit';

export const ID = 'unit-conversion/length-units';

/** The site's copper-weight thickness convention (1 oz/ft² ≈ 1.37 mil), as in core/unitsets U_THICK. */
export const OZ_CU = 34.79e-6;

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact ratios to the metre: SI prefixes (BIPM SI Brochure 9th ed. Table 7) and in = 25.4 mm, ft = 0.3048 m, yd = 0.9144 m, mi = 1609.344 m, nmi = 1852 m, mil = 25.4 µm, µin = 25.4 nm, Å = 0.1 nm (NIST SP 811 Appendix B, exact). Copper weight 1 oz/ft² taken as 34.79 µm (PCB convention 1.37 mil). Light travel time t = L/c with c exact.',
  quantity: 'Length',
  symbol: 'L',
  base: 'm',
  units: [
    { key: 'angstrom', sym: 'Å', name: 'Ångströms', m: 1, e: -10, help: '1 Å = 0.1 nm = 10⁻¹⁰ m exactly (NIST SP 811, App. B.9). Atomic spacings, thin oxide and plating thickness.', note: 'exact' },
    { key: 'nm', sym: 'nm', name: 'Nanometres', m: 1, e: -9, help: '1 nm = 10⁻⁹ m. Optical wavelengths, semiconductor process nodes (now a name rather than a size).' },
    { key: 'um', sym: 'µm', name: 'Micrometres', m: 1, e: -6, help: '1 µm = 10⁻⁶ m, also called a micron. Copper and plating thickness, wire bonds, surface roughness.' },
    { key: 'mm', sym: 'mm', name: 'Millimetres', m: 1, e: -3, help: '1 mm = 10⁻³ m. Board thickness, component pitch, mechanical drawings.' },
    { key: 'cm', sym: 'cm', name: 'Centimetres', m: 1, e: -2, help: '1 cm = 10⁻² m.' },
    { key: 'm', sym: 'm', name: 'Metres', m: 1, help: 'The SI base unit of length: the distance light travels in vacuum in 1/299 792 458 s (BIPM SI Brochure).' },
    { key: 'km', sym: 'km', name: 'Kilometres', m: 1, e: 3, help: '1 km = 10³ m. Cable and fibre runs, radio paths.' },
    { key: 'uin', sym: 'µin', name: 'Microinches', m: 2.54, e: -8, help: '1 µin = 25.4 nm exactly (NIST SP 811, App. B.9). Surface finish (Ra) and gold plating thickness on US drawings.', note: 'exact' },
    { key: 'mil', sym: 'mil', name: 'Mils (thou)', m: 2.54, e: -5, help: '1 mil = 1 thou = 0.001 in = 25.4 µm exactly (NIST SP 811, App. B.9). PCB trace widths, clearances and thicknesses. Not a millimetre.', note: 'exact' },
    { key: 'inch', sym: 'in', name: 'Inches', m: 2.54, e: -2, help: '1 in = 25.4 mm exactly (international inch, 1959; NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'ft', sym: 'ft', name: 'Feet', m: 3.048, e: -1, help: '1 ft = 12 in = 0.3048 m exactly (international foot). The US survey foot (1200/3937 m) differs by 2 ppm and is not used here.', note: 'exact' },
    { key: 'yd', sym: 'yd', name: 'Yards', m: 9.144, e: -1, help: '1 yd = 3 ft = 0.9144 m exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'mi', sym: 'mi', name: 'Miles (statute)', m: 1.609344, e: 3, help: '1 mi = 5280 ft = 1609.344 m exactly (NIST SP 811, App. B.9).', note: 'exact' },
    { key: 'nmi', sym: 'nmi', name: 'Nautical miles', m: 1.852, e: 3, help: '1 nmi = 1852 m exactly (international nautical mile; NIST SP 811, App. B.9). Marine and aviation radio ranges.', note: 'exact' },
    { key: 'ozcu', sym: 'oz Cu', name: 'Copper weight (oz/ft²)', m: OZ_CU, help: 'PCB copper weight: the thickness of 1 oz of copper spread over 1 ft² (305.152 g/m²). Taken as 34.79 µm (the trade convention 1.37 mil); a real foil is within a few per cent of this depending on its density and process. Not an exact unit.', note: '≈ convention' },
  ],
  sections: [
    { title: 'SI units', units: ['angstrom', 'nm', 'um', 'mm', 'cm', 'm', 'km'] },
    { title: 'Inch-based units', units: ['uin', 'mil', 'inch', 'ft', 'yd', 'mi'] },
    { title: 'Other units', units: ['nmi', 'ozcu'] },
  ],
  range: { hi: 1e9 },
  limitNote:
    'Lengths are converted as magnitudes from 0 up to 10⁹ m (a million kilometres). Anything larger is almost always a typing slip.',
  defaults: { given: 'mil', value: 10 },
  examples: [
    { id: 'default', label: '10 mil trace width (mil in)', given: 'mil', value: 10 },
    { id: 'board', label: '1.6 mm board = 62.99 mil (mm in)', given: 'mm', value: 1.6 },
    { id: 'copper', label: '2 oz copper ≈ 69.6 µm (oz Cu in)', given: 'ozcu', value: 2 },
    { id: 'pitch', label: '0.05 in header pitch (in in)', given: 'inch', value: 0.05 },
    { id: 'gold', label: '30 µin gold plating (µin in)', given: 'uin', value: 30 },
    { id: 'nmi', label: '20 nmi radio range (nmi in)', given: 'nmi', value: 20 },
  ],
  primary: ['mm', 'mil'],
  handover: ['mm', 'mil'],
  summary: ['mm', 'mil', 'inch'],
  ticks: [
    [1e-9, 'nm'],
    [1e-6, 'µm'],
    [1e-3, 'mm'],
    [1, 'm'],
    [1e3, 'km'],
  ],
  scale: [-10, 6],
  part: 'none',
  readout: ['mm', 'um', 'mil', 'inch', 'ft', 'ozcu'],
  extra: (L) => {
    const l = L ?? 0;
    const res = [
      {
        key: 'tLight',
        label: 'Light travel time (vacuum)',
        symbol: 't',
        value: l / C0,
        unit: 's',
        display: siText(l / C0, 's', 6),
        group: 'Electrical length',
        note: 't = L / c',
      },
      {
        key: 'fWave',
        label: 'Frequency with λ = L (vacuum)',
        symbol: 'f',
        value: l > 0 ? C0 / l : null,
        unit: 'Hz',
        display: l > 0 ? siText(C0 / l, 'Hz', 6) : '∞ Hz',
        group: 'Electrical length',
        note: 'f = c / L',
      },
    ];
    const [from, to] = spanAround(l || null, 3, 3, 1e-10, 1e9, 1e-3);
    return {
      results: res,
      graphs: [
        logGraph({
          id: 'delay',
          title: 'Light travel time in vacuum t = L/c',
          x: { label: 'Length L', unit: 'm', from, to },
          y: { label: 'Travel time t', unit: 's' },
          curves: [{ label: 't = L / c', f: (x) => x / C0 }],
          point: l > 0 ? { x: l, y: l / C0, label: `${siText(l, 'm', 4)}: ${siText(l / C0, 's', 3)}` } : undefined,
        }),
      ],
    };
  },
};

export type LengthState = ConvState;
export const def = makeConverterDef(spec);
