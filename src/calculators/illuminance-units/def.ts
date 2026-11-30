/**
 * Illuminance unit converter — calculator definition. DOM-free.
 *
 * Every row is an exact multiple of the lux (lx = lm/m²).
 * Sources:
 *   BIPM SI Brochure, 9th ed. 2019: lux and lumen (Table 4), SI prefixes (Table 7), luminous efficacy of
 *     540 × 10¹² Hz radiation K_cd = 683 lm/W exactly (Table 1, defining constant of the candela).
 *   NIST SP 811 (2008): footcandle = 1.076 391 E+01 lx (App. B.9; exact as 1 lm/ft² with ft = 0.3048 m),
 *     phot = 1.0 E+04 lx (App. B.9 and Table 10: 1 ph = 1 lm/cm²). The nox (10⁻³ lx) is not in SP 811 and is
 *     left out.
 *   CIE / ISO 23539:2005 (CIE S 010): photometric quantities weighted by V(λ), peak at 555 nm (≈ 540 THz).
 */

import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText } from '../resistance-units/kit';

export const ID = 'unit-conversion/illuminance-units';

/** 1 ft² in m² (exact) */
export const FT2 = 0.3048 * 0.3048;
/** Luminous efficacy of 540 THz radiation, lm/W (SI defining constant K_cd, exact) */
export const KCD = 683;

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact ratios to the lux (lx = lm/m²): SI prefixes (BIPM SI Brochure 9th ed. Table 7), footcandle = 1 lm/ft² = 1/0.092 903 04 lx and phot = 1 lm/cm² = 10⁴ lx (NIST SP 811 Appendix B.9, Table 10). Irradiance equivalent only for 540 THz (≈ 555 nm) light: E_e = E_v / 683 lm/W (K_cd, SI defining constant).',
  quantity: 'Illuminance',
  symbol: 'E_v',
  base: 'lx',
  units: [
    { key: 'mlx', sym: 'mlx', name: 'Millilux', m: 1, e: -3, help: '1 mlx = 10⁻³ lx. Night-sky and low-light camera sensitivity.' },
    { key: 'lx', sym: 'lx', name: 'Lux', m: 1, help: 'The SI unit of illuminance: 1 lx = 1 lm/m², a luminous flux of one lumen spread over one square metre (BIPM SI Brochure, Table 4).' },
    { key: 'klx', sym: 'klx', name: 'Kilolux', m: 1, e: 3, help: '1 klx = 10³ lx. Daylight, light meters at full scale.' },
    { key: 'lmm2', sym: 'lm/m²', name: 'Lumens per m²', m: 1, help: 'The same unit as the lux, written out: 1 lm/m² = 1 lx.', note: '= 1 lx' },
    { key: 'fc', sym: 'fc', name: 'Footcandles', m: 1 / FT2, help: '1 fc = 1 lm/ft² = 10.763 910 4 lx exactly (ft = 0.3048 m; NIST SP 811, App. B.9). US lighting design.', note: 'exact' },
    { key: 'phot', sym: 'ph', name: 'Phots (CGS)', m: 1, e: 4, help: 'CGS unit: 1 ph = 1 lm/cm² = 10⁴ lx exactly (NIST SP 811, Table 10).', note: 'exact' },
  ],
  sections: [
    { title: 'SI units', units: ['mlx', 'lx', 'klx', 'lmm2'] },
    { title: 'Other units', units: ['fc', 'phot'] },
  ],
  range: { hi: 1e9 },
  limitNote:
    'Illuminance is converted as a magnitude from 0 up to 10⁹ lx (direct sunlight is about 10⁵ lx). Anything larger is almost always a typing slip.',
  defaults: { given: 'lx', value: 500 },
  examples: [
    { id: 'default', label: '500 lx desk lighting (lx in)', given: 'lx', value: 500 },
    { id: 'fc', label: '50 fc in lux (fc in)', given: 'fc', value: 50 },
    { id: 'daylight', label: '100 klx bright daylight (klx in)', given: 'klx', value: 100 },
    { id: 'phot', label: '1 phot in every unit (ph in)', given: 'phot', value: 1 },
    { id: 'lowlight', label: '10 mlx low-light camera (mlx in)', given: 'mlx', value: 10 },
  ],
  primary: ['fc'],
  handover: ['lx', 'fc'],
  summary: ['lx', 'fc'],
  ticks: [
    [1e-3, 'mlx'],
    [1, 'lx'],
    [1e3, 'klx'],
    [1e6, 'Mlx'],
  ],
  scale: [-4, 7],
  part: 'none',
  readout: ['lx', 'klx', 'fc', 'phot'],
  extra: (E) => {
    const e = E ?? 0;
    return {
      results: [
        {
          key: 'irr555',
          label: 'Irradiance, if 555 nm light',
          symbol: 'E_e',
          value: e / KCD,
          unit: 'W/m²',
          display: siText(e / KCD, 'W/m²', 6),
          group: 'Light helpers',
          note: 'only for 540 THz (555 nm)',
        },
        {
          key: 'flux1m2',
          label: 'Luminous flux on 1 m²',
          symbol: 'Φ_v',
          value: e,
          unit: 'lm',
          display: `${fmtNum(e, 12)} lm`,
          group: 'Light helpers',
          note: 'Φ = E·A',
        },
      ],
      graphs:
        e <= 0
          ? []
          : [
              logGraph({
                id: 'flux',
                title: 'Luminous flux that must land on an area, Φ = E·A',
                x: { label: 'Lit area A', unit: 'm²', from: 1, to: 1e4 },
                y: { label: 'Luminous flux Φ', unit: 'lm' },
                curves: [{ label: `Φ at E = ${siText(e, 'lx', 4)}`, f: (a) => e * a }],
                point: { x: 10, y: e * 10, label: `10 m²: ${siText(e * 10, 'lm', 3)}` },
              }),
            ],
      notes: [
        'Lux cannot be converted to W/m² in general: the lux weights each wavelength by the eye’s sensitivity curve, so the same illuminance needs different radiant power for different spectra. The W/m² figure holds only for monochromatic light at 540 THz (about 555 nm), where 683 lm = 1 W by definition; white light needs its spectrum.',
        ...(e > 0 ? [] : ['An illuminance of 0 needs no flux, so the graph is hidden.']),
      ],
    };
  },
};

export type IlluminanceState = ConvState;
export const def = makeConverterDef(spec);
