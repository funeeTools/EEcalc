/**
 * Energy unit converter — calculator definition. DOM-free.
 *
 * Every row is an exact multiple of the joule; a battery row converts charge (mAh) to energy at a stated voltage.
 * Sources:
 *   BIPM SI Brochure, 9th ed. 2019: joule (Table 4), SI prefixes (Table 7), hour = 3600 s (Table 8),
 *     electronvolt = 1.602 176 634 × 10⁻¹⁹ J exactly (Table 8; e fixed exactly since 2019).
 *   NIST SP 811 (2008), Appendix B.8/B.9 “Energy”: W·h = 3.6 E+03 J, kW·h = 3.6 E+06 J, cal_th = 4.184 J,
 *     cal_IT = 4.1868 J, kcal_IT = 4.1868 E+03 J (the nutrition “Calorie”), Btu_IT = 1.055 056 E+03 J with
 *     footnote 9 giving the exact 1.055 055 852 62 kJ, erg = 1.0 E−07 J, ft·lbf = 1.355 818 E+00 J
 *     (exact: 0.3048 m × 4.448 221 615 260 5 N, footnote 23). SP 811 lists eV = 1.602 176 E−19 J (CODATA 2006,
 *     rounded); the 2019 SI value is used here.
 *   Battery: E = Q·V with 1 mAh = 3.6 C (1 h = 3600 s): an energy only at a stated (average) voltage.
 */

import type { CalcDef, CalcReport, ResultItem } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { InputError, errorReport } from '@/core/calc/types';
import { type ConverterSpec, type ConvState, fmtNum, logGraph, makeConverterDef, siText, withUnit } from '../resistance-units/kit';

export const ID = 'unit-conversion/energy-units';

/** Defined values (exact). */
export const E_CHARGE = 1.602176634e-19;
export const BTU_IT = 1055.05585262;
export const FT_LBF = 0.3048 * 0.45359237 * 9.80665;
/** 1 mAh in coulombs */
export const MAH_C = 3.6;

export const spec: ConverterSpec = {
  id: ID,
  version: '0.1.1',
  method:
    'Exact ratios to the joule: SI prefixes (BIPM SI Brochure 9th ed. Table 7), W·h = 3600 J, cal_th = 4.184 J, cal_IT = 4.1868 J, Btu_IT = 1055.055 852 62 J, erg = 10⁻⁷ J, ft·lbf = 0.3048 m × 4.448 221 615 260 5 N (NIST SP 811 Appendix B and footnotes 9, 23), eV = 1.602 176 634 × 10⁻¹⁹ J (SI 2019). Battery row: E = 3.6 C/mAh × capacity × voltage.',
  quantity: 'Energy',
  symbol: 'E',
  base: 'J',
  units: [
    { key: 'uJ', sym: 'µJ', name: 'Microjoules', m: 1, e: -6, help: '1 µJ = 10⁻⁶ J. Energy per switching event, ESD pulses, energy harvesting.' },
    { key: 'mJ', sym: 'mJ', name: 'Millijoules', m: 1, e: -3, help: '1 mJ = 10⁻³ J. MOSFET avalanche ratings (E_AS), capacitor energy.' },
    { key: 'J', sym: 'J', name: 'Joules', m: 1, help: 'The SI unit of energy: 1 J = 1 N·m = 1 W·s (BIPM SI Brochure, Table 4).' },
    { key: 'kJ', sym: 'kJ', name: 'Kilojoules', m: 1, e: 3, help: '1 kJ = 10³ J. Surge and pulse energy, supercapacitor banks.' },
    { key: 'MJ', sym: 'MJ', name: 'Megajoules', m: 1, e: 6, help: '1 MJ = 10⁶ J = 0.2778 kWh. Fuel and battery-pack energy.' },
    { key: 'mWh', sym: 'mWh', name: 'Milliwatt hours', m: 3.6, help: '1 mWh = 3.6 J exactly. Coin cells, small Li-ion cells.', note: 'exact' },
    { key: 'Wh', sym: 'Wh', name: 'Watt hours', m: 3.6, e: 3, help: '1 Wh = 3600 J exactly (1 h = 3600 s). Laptop and power-bank batteries; airline limits are in Wh.', note: 'exact' },
    { key: 'kWh', sym: 'kWh', name: 'Kilowatt hours', m: 3.6, e: 6, help: '1 kWh = 3.6 MJ exactly (NIST SP 811, App. B.9). Electricity bills, EV packs.', note: 'exact' },
    { key: 'calth', sym: 'cal_th', name: 'Calories (thermo.)', m: 4.184, help: 'Thermochemical calorie: 1 cal_th = 4.184 J exactly (NIST SP 811, App. B.9). Chemistry tables.', note: 'exact' },
    { key: 'calIT', sym: 'cal_IT', name: 'Calories (IT)', m: 4.1868, help: 'International Table calorie: 1 cal_IT = 4.1868 J exactly (1956 steam-table conference; NIST SP 811, footnote 9). Engineering heat tables.', note: 'exact' },
    { key: 'kcalIT', sym: 'kcal_IT', name: 'Kilocalories (IT)', m: 4.1868, e: 3, help: '1 kcal_IT = 4186.8 J exactly. The food “Calorie” (with a capital C) is this unit in most tables (NIST SP 811, App. B.9, nutrition).', note: 'exact' },
    { key: 'btu', sym: 'Btu_IT', name: 'British thermal units', m: BTU_IT, help: 'International Table Btu: 1 Btu_IT = 1055.055 852 62 J exactly (NIST SP 811, footnote 9). HVAC and heat-load figures.', note: 'exact' },
    { key: 'ftlbf', sym: 'ft·lbf', name: 'Foot-pounds-force', m: FT_LBF, help: '1 ft·lbf = 0.3048 m × 4.448 221 615 260 5 N = 1.355 817 948 J exactly (NIST SP 811, App. B.9). Impact and mechanical work in US texts.', note: 'exact' },
    { key: 'eV', sym: 'eV', name: 'Electronvolts', m: E_CHARGE, help: 'The energy one electron gains across 1 V: 1 eV = 1.602 176 634 × 10⁻¹⁹ J exactly since 2019 (SI Brochure, Table 8). Band gaps, photon energies.', note: 'exact (SI 2019)' },
    { key: 'erg', sym: 'erg', name: 'Ergs (CGS)', m: 1, e: -7, help: 'CGS unit: 1 erg = 10⁻⁷ J exactly (NIST SP 811, Table 10).', note: 'exact' },
  ],
  sections: [
    { title: 'SI units', units: ['uJ', 'mJ', 'J', 'kJ', 'MJ'] },
    { title: 'Watt hours', units: ['mWh', 'Wh', 'kWh'] },
    { title: 'Heat and other units', units: ['calth', 'calIT', 'kcalIT', 'btu', 'ftlbf', 'eV', 'erg'] },
  ],
  range: { hi: 1e18 },
  limitNote:
    'Energy is converted as a magnitude from 0 up to 10¹⁸ J (about 280 TWh). Anything larger is almost always a typing slip.',
  defaults: { given: 'Wh', value: 10.8 },
  examples: [],
  primary: ['Wh'],
  handover: ['J', 'Wh'],
  summary: ['J', 'Wh', 'calth', 'btu'],
  ticks: [
    [1e-6, 'µJ'],
    [1e-3, 'mJ'],
    [1, 'J'],
    [1e3, 'kJ'],
    [1e6, 'MJ'],
    [1e9, 'GJ'],
  ],
  scale: [-7, 10],
  part: 'none',
  readout: ['J', 'Wh', 'kWh', 'calth', 'btu', 'eV'],
  extra: (E) => {
    const e = E ?? 0;
    return {
      graphs:
        e <= 0
          ? []
          : [
              logGraph({
                id: 'runtime',
                title: 'How long this energy lasts at a constant power',
                x: { label: 'Power P', unit: 'W', from: 1e-3, to: 1e4 },
                y: { label: 'Time t = E / P', unit: 's' },
                curves: [{ label: `t at E = ${siText(e, 'J', 4)}`, f: (p) => e / p }],
                point: { x: 1, y: e, label: `1 W: ${siText(e, 's', 3)}` },
              }),
            ],
      notes: e > 0 ? [] : ['An energy of 0 lasts no time at any power, so the run-time graph is hidden.'],
    };
  },
};

const kit = makeConverterDef(spec);

/** Converter state plus the battery helper: capacity (mAh) at a stated voltage. */
export type EnergyState = ConvState & { Vbat: number; mAh: number };

const BAT = 'Battery charge at a voltage';

const batteryFields: FieldSpec = {
  kind: 'section',
  title: BAT,
  fields: [
    {
      kind: 'number',
      key: 'Vbat',
      symbol: 'V_bat',
      label: 'Battery voltage',
      unit: 'V',
      min: 0.01,
      max: 2000,
      limitNote: 'A charge only becomes an energy at a voltage: E = Q × V. The voltage must be more than 0; packs above 2 kV are outside this page.',
      help: 'The average (nominal) voltage over the discharge: 3.6–3.7 V for a Li-ion cell, 1.2 V for NiMH, 12 V for a lead-acid battery. The energy is only as good as this number.',
    },
    {
      kind: 'number',
      key: 'mAh',
      symbol: 'Q',
      label: 'Capacity',
      suffix: 'mAh',
      min: 0,
      max: 1e20,
      limitNote: 'Capacity is taken from 0 up to 10²⁰ mAh (so that every energy on the page has a capacity even at 10 mV); anything larger is a typing slip.',
      help: 'Battery capacity in milliamp hours. 1 mAh = 3.6 C. The energy is capacity × voltage, so this row moves with the voltage above.',
      solvable: true,
      digits: 12,
      solvedWhen: (_s, root) => root.given !== 'mAh',
      onSolve: (_s, root) => (root.given = 'Wh'),
      onUnsolve: (_s, root) => (root.given = 'mAh'),
    },
  ],
};

function compute(s: EnergyState): CalcReport {
  try {
    const V = s.Vbat;
    if (typeof V !== 'number' || !Number.isFinite(V) || V <= 0)
      throw new InputError('Battery voltage must be more than 0.', [
        'A capacity in mAh is a charge, not an energy. It becomes an energy only when multiplied by the voltage at which the charge is delivered: E = Q × V.',
        'Enter the average voltage of the cell or pack (3.7 V for Li-ion, 1.2 V for NiMH, 12 V for lead-acid).',
      ]);
    const fromMah = s.given === 'mAh';
    let r: CalcReport;
    if (fromMah) {
      const q = s.mAh;
      if (typeof q !== 'number' || !Number.isFinite(q))
        throw new InputError('Capacity is not a number.', ['Type the capacity in mAh, e.g. 3000.']);
      if (q < 0)
        throw new InputError(`Capacity cannot be negative (${withUnit(q, 'mAh')}).`, [
          'A battery capacity is the charge it can deliver, so it is never below zero.',
          'A minus sign is usually a typing slip; enter the magnitude.',
        ]);
      if (q > 1e20)
        throw new InputError(`Capacity (${withUnit(q, 'mAh')}) is more than the largest value this page converts (${withUnit(1e20, 'mAh')}).`, [
          'The page stops at 10²⁰ mAh, far beyond any battery, so a value this large is almost always a typing slip.',
          'A value this large is usually an extra exponent or zeros, or an energy typed into the capacity row.',
          'To fix it, check the value and the row you typed it into.',
        ]);
      const J = q * MAH_C * V;
      if (J > spec.range.hi)
        throw new InputError(`The energy of this capacity at ${fmtNum(V, 6)} V (${fmtNum(J, 4)} J) is more than the largest energy this page converts (1e18 J).`, [
          'The energy is capacity × voltage (1 mAh = 3.6 C), and the page stops at 10¹⁸ J (about 280 TWh), far beyond any battery.',
          'Check the capacity and the battery voltage: a unit slip (Ah typed as mAh, or mV as V) is the usual cause.',
        ]);
      r = kit.compute({ ...s, given: 'J', J });
      for (const it of r.results) if (it.key === 'J') Object.assign(it, { solved: true, note: undefined });
      r.summary = (r.summary ?? '').replace(/input in .*$/, `input in mAh at ${fmtNum(V, 6)} V`);
    } else r = kit.compute(s);
    if (!r.ok) return r;
    const E = (r.details as { main: number }).main;
    const mah = fromMah ? s.mAh : E / (MAH_C * V);
    const items: ResultItem[] = [
      { key: 'mAh', label: 'Capacity', symbol: 'Q', value: mah, unit: 'mAh', display: `${fmtNum(mah, 12)} mAh`, group: BAT, solved: !fromMah, note: fromMah ? 'input' : `at ${fmtNum(V, 6)} V` },
      { key: 'Ah', label: 'Capacity in Ah', symbol: 'Q', value: mah / 1000, unit: 'Ah', display: `${fmtNum(mah / 1000, 12)} Ah`, group: BAT, note: `at ${fmtNum(V, 6)} V` },
      { key: 'coulomb', label: 'Charge in coulombs', symbol: 'Q', value: mah * MAH_C, unit: 'C', display: siText(mah * MAH_C, 'C', 12), group: BAT, note: '1 mAh = 3.6 C' },
    ];
    r.results.push(...items);
    if (fromMah) r.notes.push(`The energy comes from the capacity at ${fmtNum(V, 6)} V (E = Q × V). A real cell's voltage falls during discharge, so use its average voltage; the energy at another voltage scales in proportion.`);
    return r;
  } catch (e) {
    return errorReport(ID, e);
  }
}

const defaults = (): EnergyState => {
  const s = kit.defaults() as EnergyState;
  s.Vbat = 3.6;
  s.mAh = (s.J as number) / (MAH_C * 3.6);
  return s;
};

export const def: CalcDef<EnergyState> = {
  ...(kit as unknown as CalcDef<EnergyState>),
  fields: [...kit.fields, batteryFields],
  defaults,
  load: (raw) => {
    const d = defaults();
    const s = { ...(kit.load!(raw) as EnergyState) };
    const r = (raw ?? {}) as Partial<EnergyState>;
    s.Vbat = typeof r.Vbat === 'number' && Number.isFinite(r.Vbat) ? r.Vbat : d.Vbat;
    s.mAh = typeof r.mAh === 'number' && Number.isFinite(r.mAh) ? r.mAh : d.mAh;
    if (r.given === 'mAh') s.given = 'mAh';
    return s;
  },
  compute,
  controls: {
    given: (raw) => {
      if (raw !== 'mAh' && !spec.units.some((u) => u.key === raw)) throw new Error(`given must be mAh or one of ${spec.units.map((u) => u.key).join(', ')}`);
      return raw;
    },
  },
  examples: [
    { id: 'default', label: '18650 cell 10.8 Wh = 3000 mAh at 3.6 V (Wh in)', state: defaults() },
    { id: 'powerbank', label: 'Power bank 20 000 mAh at 3.7 V (mAh in)', state: { given: 'mAh', mAh: 20000, Vbat: 3.7 } },
    { id: 'kwh', label: '1 kWh in every unit (kWh in)', state: { given: 'kWh', kWh: 1 } },
    { id: 'btu', label: 'Heat load 12 000 Btu (Btu in)', state: { given: 'btu', btu: 12000 } },
    { id: 'avalanche', label: 'MOSFET avalanche 150 mJ (mJ in)', state: { given: 'mJ', mJ: 150 } },
    { id: 'ev', label: 'Silicon band gap 1.12 eV (eV in)', state: { given: 'eV', eV: 1.12 } },
  ],
};
