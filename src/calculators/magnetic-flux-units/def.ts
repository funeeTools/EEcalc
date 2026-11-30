/**
 * Magnetic flux, flux density and field strength unit converter — calculator definition. DOM-free.
 *
 * Three separate quantities, each its own converter section with its own input row (gPhi, gB, gH):
 *   magnetic flux Φ (Wb = V·s), flux density B (T = Wb/m²) and field strength H (A/m). They are different
 *   quantities and never convert into one another; B = µ0·H (vacuum) and Φ = B·A are shown as relations.
 * Sources:
 *   BIPM SI Brochure, 9th ed. 2019: weber, tesla (Table 4), SI prefixes (Table 7); µ0 = 4π × 10⁻⁷ N/A² to within
 *     about 10⁻¹⁰ since 2019 (§2.3.1, now measured).
 *   NIST SP 811 (2008), Table 10 and Appendix B.9: 1 Mx corresponds to 10⁻⁸ Wb, 1 G (Gs) to 10⁻⁴ T,
 *     γ = 1.0 E−09 T, 1 Oe to (1000/4π) A/m (7.957 747 E+01 A/m). The CGS correspondences are in the
 *     three-dimensional EMU system (SP 811 Table 10 note c), so they are correspondences, exact by convention.
 */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { type ConverterSpec, type ConvState, computeConverter, convStateFor, fmtNum, logGraph, makeConverterDef, siText, sizeOf, unitOf } from '../resistance-units/kit';

export const ID = 'unit-conversion/magnetic-flux-units';
export const VERSION = '0.1.1';
/** Magnetic constant, H/m: 4π × 10⁻⁷ (the 2019 measured value differs by about 10⁻¹⁰ relative) */
export const MU0 = 4e-7 * Math.PI;
/** 1 Oe in A/m: 1000 / 4π (NIST SP 811 Table 10) */
export const OE = 1000 / (4 * Math.PI);

const common = { id: ID, version: VERSION, method: '', examples: [], primary: [], scale: [0, 1] as [number, number], ticks: [] as [number, string][] };

export const phiSpec: ConverterSpec = {
  ...common,
  quantity: 'Magnetic flux',
  symbol: 'Φ',
  base: 'Wb',
  units: [
    { key: 'nWb', sym: 'nWb', name: 'Nanowebers', m: 1, e: -9, help: '1 nWb = 10⁻⁹ Wb.' },
    { key: 'uWb', sym: 'µWb', name: 'Microwebers', m: 1, e: -6, help: '1 µWb = 10⁻⁶ Wb. Flux in small transformer and inductor cores.' },
    { key: 'mWb', sym: 'mWb', name: 'Milliwebers', m: 1, e: -3, help: '1 mWb = 10⁻³ Wb. Flux per pole of small motors, mains transformer cores.' },
    { key: 'Wb', sym: 'Wb', name: 'Webers', m: 1, help: 'The SI unit of magnetic flux: 1 Wb = 1 V·s, the flux whose change over 1 s induces 1 V in one turn (BIPM SI Brochure, Table 4).' },
    { key: 'Vs', sym: 'V·s', name: 'Volt seconds', m: 1, help: 'The same unit as the weber: 1 V·s = 1 Wb. A winding’s volt-second product divided by its turns is the flux swing.', note: '= 1 Wb' },
    { key: 'Mx', sym: 'Mx', name: 'Maxwells (CGS)', m: 1, e: -8, help: 'CGS-EMU unit of flux: 1 Mx corresponds to 10⁻⁸ Wb (NIST SP 811, Table 10). 1 Mx = 1 G·cm².', note: 'exact' },
    { key: 'kMx', sym: 'kMx', name: 'Kilomaxwells (CGS)', m: 1, e: -5, help: '1 kMx = 1000 Mx = 10⁻⁵ Wb. Old magnet and motor catalogues.', note: 'exact' },
  ],
  sections: [{ title: 'Magnetic flux Φ', units: ['nWb', 'uWb', 'mWb', 'Wb', 'Vs', 'Mx', 'kMx'] }],
  range: { hi: 1e6 },
  negative: true,
  limitNote: 'Magnetic flux is converted from −10⁶ to 10⁶ Wb; the sign gives the direction through the surface. Anything larger is almost always a typing slip.',
  defaults: { given: 'uWb', value: 30 },
  handover: ['Wb', 'uWb'],
  readout: [],
};

export const bSpec: ConverterSpec = {
  ...common,
  quantity: 'Flux density',
  symbol: 'B',
  base: 'T',
  units: [
    { key: 'nT', sym: 'nT', name: 'Nanoteslas', m: 1, e: -9, help: '1 nT = 10⁻⁹ T. Geomagnetic variations, fluxgate magnetometers.' },
    { key: 'uT', sym: 'µT', name: 'Microteslas', m: 1, e: -6, help: '1 µT = 10⁻⁶ T. The Earth’s field is a few tens of µT; magnetometer ICs read in µT.' },
    { key: 'mT', sym: 'mT', name: 'Milliteslas', m: 1, e: -3, help: '1 mT = 10⁻³ T. Hall sensor ranges, core flux swings in power converters.' },
    { key: 'T', sym: 'T', name: 'Teslas', m: 1, help: 'The SI unit of flux density: 1 T = 1 Wb/m² (BIPM SI Brochure, Table 4). Ferrite saturates near 0.4 T, silicon steel near 1.5–2 T.' },
    { key: 'Wbm2', sym: 'Wb/m²', name: 'Webers per m²', m: 1, help: 'The same unit as the tesla, written out: 1 Wb/m² = 1 T.', note: '= 1 T' },
    { key: 'G', sym: 'G', name: 'Gauss (CGS)', m: 1, e: -4, help: 'CGS-EMU unit: 1 G corresponds to 10⁻⁴ T (NIST SP 811, Table 10). Magnet and Hall sensor data sheets often use gauss.', note: 'exact' },
    { key: 'mG', sym: 'mG', name: 'Milligauss', m: 1, e: -7, help: '1 mG = 10⁻³ G = 0.1 µT. Power-frequency field surveys.', note: 'exact' },
    { key: 'kG', sym: 'kG', name: 'Kilogauss', m: 1, e: -1, help: '1 kG = 1000 G = 0.1 T. Remanence (Br) of permanent magnets, e.g. 12 kG for NdFeB.', note: 'exact' },
    { key: 'gamma', sym: 'γ', name: 'Gammas', m: 1, e: -9, help: 'Geophysics unit: 1 γ = 1 nT = 10⁻⁹ T exactly (NIST SP 811, App. B.9).', note: 'exact' },
  ],
  sections: [{ title: 'Flux density B', units: ['nT', 'uT', 'mT', 'T', 'Wbm2', 'G', 'mG', 'kG', 'gamma'] }],
  range: { hi: 1e4 },
  negative: true,
  limitNote: 'Flux density is converted from −10⁴ to 10⁴ T (the strongest laboratory magnets reach about 100 T). Anything larger is almost always a typing slip.',
  defaults: { given: 'mT', value: 300 },
  handover: ['T', 'mT'],
  ticks: [
    [1e-9, 'nT'],
    [1e-6, 'µT'],
    [1e-3, 'mT'],
    [1, 'T'],
  ],
  scale: [-10, 2],
  part: 'none',
  readout: ['T', 'mT', 'G', 'kG', 'uT'],
};

export const hSpec: ConverterSpec = {
  ...common,
  quantity: 'Field strength',
  symbol: 'H',
  base: 'A/m',
  units: [
    { key: 'Am', sym: 'A/m', name: 'Amperes per metre', m: 1, help: 'The SI unit of magnetic field strength H: the field of a long solenoid with one ampere-turn per metre of length (BIPM SI Brochure, Table 4).' },
    { key: 'kAm', sym: 'kA/m', name: 'Kiloamperes per m', m: 1, e: 3, help: '1 kA/m = 10³ A/m. Coercivity (Hc) of magnets and core B–H curves.' },
    { key: 'Acm', sym: 'A/cm', name: 'Amperes per cm', m: 1, e: 2, help: '1 A/cm = 100 A/m. Some ferrite data sheets plot B–H curves in A/cm.' },
    { key: 'Oe', sym: 'Oe', name: 'Oersteds (CGS)', m: OE, help: 'CGS-EMU unit: 1 Oe corresponds to 1000/4π A/m ≈ 79.577 A/m (NIST SP 811, Table 10). In vacuum 1 Oe goes with 1 G.', note: '1000/4π A/m' },
    { key: 'kOe', sym: 'kOe', name: 'Kilo-oersteds (CGS)', m: OE, e: 3, help: '1 kOe = 1000 Oe ≈ 79.577 kA/m. Magnet coercivity (HcJ) on older data sheets.', note: '1000/4π kA/m' },
  ],
  sections: [{ title: 'Field strength H (a separate quantity)', units: ['Am', 'kAm', 'Acm', 'Oe', 'kOe'] }],
  range: { hi: 1e10 },
  negative: true,
  limitNote: 'Field strength is converted from −10¹⁰ to 10¹⁰ A/m. Anything larger is almost always a typing slip.',
  defaults: { given: 'Am', value: 1000 },
  handover: ['Am', 'kAm'],
  readout: [],
};

const PARTS = [
  { g: 'gPhi', spec: phiSpec, pre: 'phi' },
  { g: 'gB', spec: bSpec, pre: 'B' },
  { g: 'gH', spec: hSpec, pre: 'H' },
] as const;

export type MagState = { gPhi: string; gB: string; gH: string } & Record<string, number | string>;

/** The kit state of one section: its own `given` plus the values. */
export const subState = (s: MagState, i: number): ConvState => ({ ...s, given: s[PARTS[i].g] as string });

const defaults = (): MagState => {
  const s: Record<string, number | string> = {};
  for (const p of PARTS) {
    Object.assign(s, convStateFor(p.spec, p.spec.defaults.given, p.spec.defaults.value));
    s[p.g] = p.spec.defaults.given;
  }
  delete s.given;
  return s as MagState;
};

/** The kit's ◎ rows, re-pointed at this section's own input key. */
function fields(): FieldSpec[] {
  return PARTS.map((p) => {
    const kitFields = (computeFieldsOf(p.spec) as { fields: NumberField[] }[])[0];
    return {
      kind: 'section' as const,
      title: p.spec.sections[0].title,
      fields: kitFields.fields.map(
        (f): NumberField => ({
          ...f,
          solvedWhen: (_s, root) => root[p.g] !== f.key,
          onSolve: (_s, root) => (root[p.g] = p.spec.handover[0] === f.key ? p.spec.handover[1] : p.spec.handover[0]),
          onUnsolve: (_s, root) => (root[p.g] = f.key),
        }),
      ),
    };
  });
}

/** Field list of one spec, built by the kit (makeConverterDef does not export fieldsOf). */
const computeFieldsOf = (spec: ConverterSpec) => makeConverterDef(spec).fields;

const REL = 'Relations (not conversions)';

/** Area in mm² below 0.01 m², in m² above (an SI prefix cannot go on m²). */
export const areaText = (a: number | null) => (a === null ? '— (B = 0)' : Math.abs(a) < 1e-2 ? `${fmtNum(a * 1e6, 6)} mm²` : `${fmtNum(a, 6)} m²`);

function compute(s: MagState): CalcReport {
  try {
    const reps = PARTS.map((p, i) => computeConverter(p.spec, subState(s, i)));
    const bad = reps.find((r) => !r.ok);
    if (bad) return bad;
    const [rPhi, rB, rH] = reps;
    const main = reps.map((r) => (r.details as { main: number }).main);
    const [phi, B, H] = main;
    const r: CalcReport = { ...rB, results: [], graphs: [], warnings: [], notes: [] };
    // headline cards: the three quantities in their best SI prefix (keys made unique per section)
    reps.forEach((x, i) => {
      for (const it of x.results) r.results.push(it.key === 'siValue' ? { ...it, key: `${PARTS[i].pre}SI` } : it);
    });
    // primary cards first
    r.results.sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
    const area = B !== 0 ? phi / B : null;
    const rel: ResultItem[] = [
      { key: 'BofH', label: 'B for this H in vacuum', symbol: 'B₀', value: MU0 * H, unit: 'T', display: `${siText(MU0 * H, 'T', 6)} = ${siText(MU0 * H * 1e4, 'G', 6)}`, group: REL, note: 'B = µ₀H' },
      { key: 'HofB', label: 'H for this B in vacuum', symbol: 'H₀', value: B / MU0, unit: 'A/m', display: `${siText(B / MU0, 'A/m', 6)} = ${siText(B / MU0 / OE, 'Oe', 6)}`, group: REL, note: 'H = B/µ₀' },
      { key: 'area', label: 'Area carrying Φ at B', symbol: 'A', value: area, unit: 'm²', display: areaText(area), group: REL, note: 'A = Φ/B, uniform B' },
    ];
    r.results.push(...rel);
    if (area !== null && area < 0) r.notes.push('Φ and B have opposite signs, so the area A = Φ/B comes out negative: the flux points against the flux density you entered.');
    const bAbs = Math.abs(B);
    const g: GraphSpec[] = [];
    if (bAbs > 0)
      g.push(
        logGraph({
          id: 'flux',
          title: 'Flux through an area at this flux density, Φ = B·A',
          x: { label: 'Area A', unit: 'mm²', from: 0.1, to: 1e6 },
          y: { label: 'Magnetic flux |Φ|', unit: 'Wb' },
          curves: [{ label: `|B| = ${siText(bAbs, 'T', 4)}`, f: (a) => bAbs * a * 1e-6 }],
          point: area !== null && Math.abs(area) >= 1e-7 && Math.abs(area) <= 1 ? { x: Math.abs(area) * 1e6, y: Math.abs(phi), label: `Φ = ${siText(Math.abs(phi), 'Wb', 3)}` } : undefined,
        }),
      );
    else r.notes.push('A flux density of 0 carries no flux through any area, so the graph is hidden.');
    r.graphs = g;
    r.notes.push(
      'Flux, flux density and field strength are three different quantities: each section converts only within itself. B and H are linked by the material, B = µ₀µᵣH; the B₀ and H₀ rows use the vacuum (and very nearly air) value µ₀ = 4π × 10⁻⁷ H/m, where 1 Oe goes with 1 G.',
    );
    r.summary = [rPhi, rB, rH].map((x) => (x.summary ?? '').split(' · ')[0]).join(' · ');
    r.details = { phi, B, H, area, values: Object.assign({}, ...reps.map((x) => (x.details as { values: object }).values)) };
    return r;
  } catch (e) {
    return errorReport(ID, e);
  }
}

const allKeys = PARTS.flatMap((p) => p.spec.units.map((u) => u.key));

export const def: CalcDef<MagState> = {
  id: ID,
  version: VERSION,
  method:
    'Three separate converters with exact ratios: flux in Wb (= V·s) with SI prefixes and Mx = 10⁻⁸ Wb; flux density in T (= Wb/m²) with G = 10⁻⁴ T and γ = 10⁻⁹ T; field strength in A/m with Oe = 1000/4π A/m (BIPM SI Brochure 9th ed. Tables 4 and 7; NIST SP 811 Table 10 and Appendix B.9). Relations shown separately: B = µ₀H in vacuum (µ₀ = 4π × 10⁻⁷ H/m) and A = Φ/B.',
  fields: fields(),
  defaults,
  load: (raw) => {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = { ...d, ...(raw as object) } as MagState;
    for (const p of PARTS) if (!p.spec.units.some((u) => u.key === s[p.g])) s[p.g] = d[p.g];
    for (const k of allKeys) if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) s[k] = d[k];
    return s;
  },
  compute,
  controls: Object.fromEntries(
    PARTS.map((p) => [
      p.g,
      (raw: unknown) => {
        if (!p.spec.units.some((u) => u.key === raw)) throw new Error(`${p.g} must be one of ${p.spec.units.map((u) => u.key).join(', ')}`);
        return raw;
      },
    ]),
  ),
  examples: [
    { id: 'default', label: 'Core: 30 µWb, 300 mT, 1 kA/m', state: defaults() },
    { id: 'gauss', label: 'Magnet surface field 5000 G (G in)', state: { gB: 'G', G: 5000 } },
    { id: 'earth', label: 'Earth’s field about 50 µT (µT in)', state: { gB: 'uT', uT: 50 } },
    { id: 'maxwell', label: 'Pole flux 30 kMx (kMx in)', state: { gPhi: 'kMx', kMx: 30 } },
    { id: 'coercivity', label: 'Magnet coercivity 12 kOe (kOe in)', state: { gH: 'kOe', kOe: 12 } },
  ],
};

/** For tests: size of a unit of any section in its SI unit. */
export const unitSize = (key: string) => {
  for (const p of PARTS) {
    const u = unitOf(p.spec, key);
    if (u) return sizeOf(u);
  }
  throw new InputError(`Unknown unit ${key}`, []);
};
