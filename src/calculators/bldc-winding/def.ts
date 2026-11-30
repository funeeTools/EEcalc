/** BLDC winding design — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { U_LEN } from '@/core/unitsets';
import { si } from '@/core/units';
import { U_KV } from '../dc-motor-speed/def';
import { RPM } from '../dc-motor-speed/model';
import { areaOf, awgDiameter, awgFromDiameter, awgLabel, diameterOf, resistivity } from '../wire-gauge/model';
import { bFundamental, bGapFromMagnet, cogging, feasibleDouble, fluxPerPole, gcd, keLL, layout, type Layout } from './model';

export interface WindingState {
  solveFor: 'kv' | 'nc' | 'len';
  slots: number;
  poles: number;
  layers: 'double' | 'single';
  conn: 'wye' | 'delta';
  paths: number;
  d: number;
  dUnit: string;
  len: number;
  lenUnit: string;
  bgForm: 'entered' | 'magnet';
  bg: number;
  br: number;
  murec: number;
  lm: number;
  lmUnit: string;
  gap: number;
  gapUnit: string;
  /** magnet arc as a fraction of the pole pitch, % */
  arc: number;
  /** speed constant, rad/s per V (target when solving turns or length) */
  kv: number;
  kvUnit: string;
  nc: number;
  aSlot: number;
  aSlotUnit: string;
  /** bare-copper slot fill, % */
  fill: number;
  strands: number;
  iPh: number | null;
  mlt: number | null;
  mltUnit: string;
}

const ID = 'motor/bldc-winding';
export const U_AREA: Record<string, number> = { 'mm²': 1e-6, 'cm²': 1e-4, 'in²': 6.4516e-4 };

/** A 12-slot, 10-pole inner-rotor servo winding (illustrative design values, not a catalogue part). */
export const defaults = (): WindingState => ({
  solveFor: 'kv',
  slots: 12,
  poles: 10,
  layers: 'double',
  conn: 'wye',
  paths: 1,
  d: 40e-3,
  dUnit: 'mm',
  len: 30e-3,
  lenUnit: 'mm',
  bgForm: 'entered',
  bg: 0.85,
  br: 1.3,
  murec: 1.05,
  lm: 3e-3,
  lmUnit: 'mm',
  gap: 0.6e-3,
  gapUnit: 'mm',
  arc: 83,
  kv: 100 * RPM,
  kvUnit: 'rpm/V',
  nc: 12,
  aSlot: 60e-6,
  aSlotUnit: 'mm²',
  fill: 40,
  strands: 1,
  iPh: 6,
  mlt: 90e-3,
  mltUnit: 'mm',
});

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Slots & poles',
    fields: [
      { kind: 'number', key: 'slots', symbol: 'Q', label: 'Slots', min: 3, max: 72, integer: true, help: 'Stator slots (= teeth). A three-phase tooth-coil winding needs a multiple of 3.' },
      { kind: 'number', key: 'poles', symbol: '2p', label: 'Magnet poles', min: 2, max: 80, integer: true, help: 'Number of rotor magnet poles (an even number). "12N14P" is 12 slots, 14 poles.' },
      { kind: 'select', key: 'layers', label: 'Coils on', options: [{ value: 'double', label: 'Every tooth (double layer)' }, { value: 'single', label: 'Alternate teeth (single layer)' }], help: 'Double layer: two coil sides share each slot. Single layer: one coil side fills each slot; higher winding factor, more harmonics.' },
      { kind: 'select', key: 'conn', label: 'Connection', options: [{ value: 'wye', label: 'Wye (star)' }, { value: 'delta', label: 'Delta' }], help: 'Delta gives √3 × the K_v of wye with the same coils.' },
      { kind: 'number', key: 'paths', symbol: 'a', label: 'Parallel paths', min: 1, max: 72, integer: true, help: 'Coil groups of each phase connected in parallel. Each path must carry the same EMF.' },
    ],
  },
  {
    kind: 'section',
    title: 'Magnetic circuit',
    fields: [
      { kind: 'number', key: 'd', symbol: 'D', label: 'Air-gap diameter', units: U_LEN, unitKey: 'dUnit', min: 1e-3, max: 2, limitNote: 'The air-gap diameter sets the pole pitch and so the flux per pole.', help: 'Diameter at the air gap (stator bore, or the magnet surface of an outer rotor).' },
      { kind: 'number', key: 'len', symbol: 'L', label: 'Stack length', units: U_LEN, unitKey: 'lenUnit', min: 1e-4, max: 2, solvable: true, limitNote: 'An active length of zero carries no flux.', help: 'Axial length of the lamination stack (magnet length if shorter).' },
      { kind: 'select', key: 'bgForm', label: 'Gap flux from', options: [{ value: 'entered', label: 'Entered value' }, { value: 'magnet', label: 'Magnet estimate' }], help: 'Enter B_g from an FEA run or a measured back-EMF, or estimate it from the magnet (no leakage, no slotting: an upper bound).' },
      { kind: 'number', key: 'bg', symbol: 'B_g', label: 'Gap flux density', unit: 'T', min: 1e-3, max: 3, visible: (_s, r) => r.bgForm === 'entered', help: 'Flat-top air-gap flux density over the magnet (typically 0.6–1.0 T with NdFeB, 0.3–0.45 T with ferrite).' },
      { kind: 'number', key: 'br', symbol: 'B_r', label: 'Remanence', unit: 'T', min: 0.05, max: 1.6, visible: (_s, r) => r.bgForm === 'magnet', help: 'Magnet remanence at operating temperature (magnet data sheet; NdFeB 1.1–1.4 T, ferrite 0.35–0.45 T at 20 °C).' },
      { kind: 'number', key: 'murec', symbol: 'μ_rec', label: 'Recoil permeability', min: 1, max: 2, visible: (_s, r) => r.bgForm === 'magnet', help: 'Relative recoil permeability (≈ 1.05 for NdFeB, 1.1 for ferrite).' },
      { kind: 'number', key: 'lm', symbol: 'l_m', label: 'Magnet thickness', units: U_LEN, unitKey: 'lmUnit', min: 1e-5, max: 0.2, visible: (_s, r) => r.bgForm === 'magnet', limitNote: 'A magnet needs some thickness to drive flux across the gap.', help: 'Radial magnet thickness.' },
      { kind: 'number', key: 'gap', symbol: 'g', label: 'Air gap', units: U_LEN, unitKey: 'gapUnit', min: 1e-6, max: 0.1, visible: (_s, r) => r.bgForm === 'magnet', limitNote: 'Rotor and stator cannot touch; there is always a mechanical gap.', help: 'Mechanical air gap (plus any retaining sleeve).' },
      { kind: 'number', key: 'arc', symbol: 'α_m', label: 'Magnet arc', suffix: '%', min: 1, max: 100, help: 'Magnet arc as a share of the pole pitch (pole-arc ratio). The fundamental flux scales with sin(α_m·90°).' },
    ],
  },
  {
    kind: 'section',
    title: 'Turns',
    fields: [
      { kind: 'number', key: 'kv', symbol: 'K_v', label: 'Speed constant', units: U_KV, unitKey: 'kvUnit', min: 1e-3, max: 1e7, solvable: true, help: 'No-load speed per volt, line to line (peak). The target when solving turns or stack length.' },
      { kind: 'number', key: 'nc', symbol: 'N_c', label: 'Turns per coil', min: 1, max: 1e5, integer: true, solvable: true, help: 'Turns on each tooth coil. When solved: the nearest whole number for the target K_v.' },
    ],
  },
  {
    kind: 'section',
    title: 'Slot & wire',
    fields: [
      { kind: 'number', key: 'aSlot', symbol: 'A_slot', label: 'Slot area', units: U_AREA, unitKey: 'aSlotUnit', min: 1e-8, max: 0.1, limitNote: 'The slot must have room for copper.', help: 'Cross-section of one slot (from the lamination drawing), inside the slot liner.' },
      { kind: 'number', key: 'fill', symbol: 'k_fill', label: 'Slot fill', suffix: '%', min: 1, max: 90, help: 'Bare copper area ÷ slot area. Round enamelled wire wound by hand or needle winder reaches roughly 30–45 %; segmented stators more.' },
      { kind: 'number', key: 'strands', symbol: 'n_s', label: 'Strands in hand', min: 1, max: 200, integer: true, help: 'Parallel wires wound together as one turn (keeps the wire flexible and the AC loss low).' },
      { kind: 'number', key: 'iPh', symbol: 'I_ph', label: 'Phase current', unit: 'A', min: 0, max: 1e5, optional: true, zeroHint: 'not set', help: 'RMS current in one phase winding (in delta, line current ÷ √3), for the current density. Leave blank to skip.' },
      { kind: 'number', key: 'mlt', symbol: 'l_turn', label: 'Mean turn length', units: U_LEN, unitKey: 'mltUnit', min: 1e-4, max: 10, optional: true, zeroHint: 'not set', help: 'Average length of one turn round the tooth, end turns included (from a winding drawing). Gives the phase resistance. Leave blank to skip.' },
    ],
  },
];

const NAME: Record<string, string> = { slots: 'Slots', poles: 'Magnet poles', paths: 'Parallel paths', d: 'Air-gap diameter', len: 'Stack length', bg: 'Gap flux density', br: 'Remanence', murec: 'Recoil permeability', lm: 'Magnet thickness', gap: 'Air gap', arc: 'Magnet arc', kv: 'Speed constant', nc: 'Turns per coil', aSlot: 'Slot area', fill: 'Slot fill', strands: 'Strands in hand' };
const PH = ['A', 'B', 'C'];
const rpmV = (kv: number) => `${(kv / RPM).toPrecision(4)} rpm/V`;

/** Balanced pole counts for a slot count in the concentrated-winding range 1/4 ≤ q ≤ 1/2. */
function combos(Q: number, layers: 'double' | 'single'): { poles: number; q: number; l: Layout }[] {
  const out: { poles: number; q: number; l: Layout }[] = [];
  for (let poles = 2; poles <= 2 * Q + 2; poles += 2) {
    const q = Q / (3 * poles);
    if (q < 0.25 - 1e-12 || q > 0.5 + 1e-12) continue;
    out.push({ poles, q, l: layout(Q, poles / 2, layers) });
  }
  return out;
}

/** Parallel paths that split every phase into identical groups (equal coil counts at each EMF angle). */
function validPaths(l: Layout): number[] {
  const groups = new Map<string, number>();
  for (const c of l.coils) {
    if (c.phase !== 0) continue;
    const ang = (((c.angle + (c.sign < 0 ? 180 : 0)) % 360) + 360) % 360;
    const key = (Math.round(ang * 1e6) / 1e6 % 360).toFixed(4);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const counts = [...groups.values()];
  const g = counts.reduce((x, y) => gcd(x, y), 0);
  const out: number[] = [];
  for (let a = 1; a <= g; a++) if (g % a === 0) out.push(a);
  return out;
}

export function compute(st: WindingState): CalcReport {
  try {
    return run(st);
  } catch (e) {
    return { ...errorReport(ID, e), solveFor: st.solveFor };
  }
}

function run(st: WindingState): CalcReport {
  for (const k of Object.keys(NAME) as (keyof WindingState)[]) {
    const v = st[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number for the winding to be worked out.`, 'Type a number (SI prefixes such as 2.2m work).']);
  }
  for (const k of ['d', 'len', 'bg', 'lm', 'gap', 'aSlot', 'kv'] as const)
    if (!(st[k] > 0) && !(k === 'len' && st.solveFor === 'len') && !(k === 'kv' && st.solveFor === 'kv')) throw new InputError(`${NAME[k]} must be more than 0.`, [`${NAME[k]} enters the flux, back-EMF or slot calculation as a factor, so a value of 0 or less has no meaning.`, 'Enter the value from the motor drawing or data sheet.']);
  const s: WindingState = { ...st };
  const Q = Math.round(s.slots);
  const poles = Math.round(s.poles);
  if (poles % 2 !== 0) throw new InputError(`The pole count (${poles}) must be even.`, ['Magnet poles come in north–south pairs around the rotor, so their number is always even.', 'Enter an even number, e.g. 10 or 14 for a 12-slot stator.']);
  const p = poles / 2;
  const lay = layout(Q, p, s.layers);
  const ok = combos(Q, s.layers).filter((c) => c.l.balanced).map((c) => c.poles);
  // An unbuildable combination is reported as a result (status UNBALANCED, the reason and the balanced pole counts),
  // not as an error: a layer switch can reach it from a working page (style guide §5a), and the combinations table and
  // graph are what the user needs to pick a valid one. The K_v, turns and wire results are blanked.
  let bad: string[] | null = null;
  if (s.layers === 'single' && Q % 2 !== 0)
    bad = [`A single-layer winding needs an even slot count (${Q} slots): every slot holds one coil side and each coil takes two slots.`, `Use coils on every tooth (double layer), or an even slot count such as ${Q + 3}.`];
  else if (!lay.balanced)
    bad = [
      `${Q} slots with ${poles} poles cannot make a balanced three-phase winding: the coil EMFs do not fall into three equal groups 120° apart (Q/(3·t) must be whole, t = gcd(Q, p)).`,
      ok.length ? `Balanced pole counts for ${Q} slots (coils on ${s.layers === 'single' ? 'alternate teeth' : 'every tooth'}, 1/4 ≤ q ≤ 1/2): ${ok.join(', ')}.` : `No pole count gives a balanced concentrated winding with ${Q} slots${s.layers === 'single' ? ' on alternate teeth' : ''}; tooth-coil windings need a slot count divisible by 3${s.layers === 'single' ? ' and by 2' : ''}.`,
    ];
  if (bad) return unbalancedReport(s, Q, poles, lay, bad);
  const paths = Math.round(s.paths);
  const vp = validPaths(lay);
  if (!vp.includes(paths))
    return failReport(ID, `${paths} parallel paths cannot split this winding into equal groups (possible: ${vp.join(', ')}).`, ['Coils connected in parallel must have identical EMFs, or a circulating current flows between the paths even at no load.', `In this ${Q}-slot, ${poles}-pole winding each phase has ${lay.perPhase[0]} coils whose EMFs fall into groups that only divide evenly into ${vp.join(', ')} path${vp.length > 1 ? 's' : ''}.`, 'Pick one of those numbers.'], { solveFor: s.solveFor });

  const warnings: string[] = [];
  const notes: string[] = [];
  const bg = s.bgForm === 'magnet' ? bGapFromMagnet(s.br, s.murec, s.gap, s.lm) : s.bg;
  const b1 = bFundamental(bg, s.arc / 100);
  const cpp = lay.perPhase[0];
  const c = s.conn === 'wye' ? Math.sqrt(3) : 1;
  const kw = lay.kw;
  const K1 = (len: number, nc: number) => keLL(p, (nc * cpp) / paths, kw, fluxPerPole(b1, s.d, len, p), s.conn);

  let nExact: number | null = null;
  if (s.solveFor === 'nc') {
    nExact = (1 / s.kv) / K1(s.len, 1);
    const n = Math.round(nExact);
    if (n < 1)
      return failReport(ID, `The target speed constant (${rpmV(s.kv)}) is too high: even one turn per coil gives only ${rpmV(1 / K1(s.len, 1))}.`, [
        'Each turn adds back-EMF, so fewer turns give a higher K_v; one turn per coil is the least there can be.',
        { eq: 'K_v = 1 / (√3 · p · N_ph · k_w · Φ₁)' },
        `To reach the target, cut the flux (shorter stack, smaller diameter), connect in delta${s.conn === 'delta' ? '' : ' (×√3)'} or use more parallel paths.`,
      ], { solveFor: s.solveFor });
    s.nc = n;
  }
  if (s.solveFor === 'len') s.len = (1 / s.kv) / (K1(1, s.nc));
  const K = K1(s.len, s.nc);
  const kvActual = 1 / K;
  if (s.solveFor === 'kv') s.kv = kvActual;
  const phi = fluxPerPole(b1, s.d, s.len, p);
  const nPh = (s.nc * cpp) / paths;

  // wire from the slot fill
  const perSlot = s.layers === 'double' ? 2 * s.nc : s.nc;
  const aCond = ((s.fill / 100) * s.aSlot) / perSlot;
  const aStrand = aCond / s.strands;
  const dExact = diameterOf(aStrand);
  const awgN = Math.ceil(awgFromDiameter(dExact) - 1e-9);
  const awgOk = awgN >= -3 && awgN <= 56;
  const dWire = awgOk ? awgDiameter(awgN) : dExact;
  const aCu = areaOf(dWire) * s.strands;
  const fillActual = (aCu * perSlot) / s.aSlot;
  if (!awgOk) warnings.push(awgN < -3 ? `The wire would be thicker than 4/0 AWG (${si(dExact, 'm', 3)}): wind several strands in hand or use more turns.` : `The wire would be thinner than AWG 56 (${si(dExact, 'm', 3)}): use fewer turns or fewer strands.`);
  const rho = resistivity('cu', 20);
  const rPh = s.mlt != null && s.mlt > 0 ? (rho * nPh * s.mlt) / (paths * aCu) : null;
  const rLL = rPh == null ? null : s.conn === 'wye' ? 2 * rPh : (2 / 3) * rPh;
  const J = s.iPh != null && s.iPh > 0 ? s.iPh / (paths * aCu) : null;

  const cog = cogging(Q, poles);
  const q = Q / (3 * poles);
  if (q > 0.5 + 1e-12) warnings.push(`q = ${q.toFixed(3)} slots per pole per phase is above 1/2: tooth coils then have a low winding factor. A distributed (overlapping) winding suits this combination better.`);
  if (q < 0.25 - 1e-12) warnings.push(`q = ${q.toFixed(3)} is below 1/4: the winding factor is high but the sub-harmonic MMF content (rotor eddy loss) rises; check it with FEA.`);
  if (cog.ump) warnings.push(`${Q} slots and ${poles} poles share no rotational symmetry, so the magnetic forces on the rotor do not cancel (unbalanced magnetic pull, extra bearing load and noise).`);
  if (s.bgForm === 'magnet') notes.push('Magnet estimate B_g = B_r/(1 + μ_rec·g/l_m) ignores leakage and slotting (Carter factor), so it overstates B_g, typically by 10–20 %; refine with FEA or a back-EMF measurement.');
  if (bg > 1.2) warnings.push(`Gap flux density ${bg.toFixed(2)} T is high: the teeth carry about twice the gap density and electrical steel saturates near 1.6–1.8 T.`);
  if (nExact != null) notes.push(`Turns rounded from ${nExact.toFixed(3)} to ${s.nc}: the speed constant becomes ${rpmV(kvActual)} instead of the target ${rpmV(s.kv)}.`);
  if (fillActual > (s.fill / 100) * (1 + 1e-9) + 1e-12) notes.push('The rounded wire is larger than the fill allows.');

  const item = (key: string, label: string, value: number | string | boolean | null, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label, value, unit, display, ...extra });
  const primary: ResultItem[] = [];
  if (s.solveFor === 'nc') primary.push(item('nc', 'Turns per coil', s.nc, '', `${s.nc} turns`, { symbol: 'N_c', solved: true, primary: true, note: `exact ${nExact!.toFixed(2)} for ${rpmV(s.kv)}` }));
  if (s.solveFor === 'len') primary.push(item('len', 'Stack length', s.len, 'm', si(s.len, 'm', 4), { symbol: 'L', solved: true, primary: true, note: `for ${rpmV(s.kv)} with ${s.nc} turns` }));
  primary.push(item(s.solveFor === 'kv' ? 'kv' : 'kvActual', s.solveFor === 'nc' ? 'Speed constant (built)' : 'Speed constant', kvActual, 'rad/s/V', rpmV(kvActual), { symbol: 'K_v', solved: s.solveFor === 'kv', primary: true, note: `K_t ${si(K, 'N·m/A', 3)} · ${s.conn}` }));
  primary.push(item('kw', 'Winding factor', kw, '', kw.toFixed(4), { symbol: 'k_w', primary: true, note: `k_d ${lay.kd.toFixed(4)} × k_p ${lay.kp.toFixed(4)}` }));
  primary.push(item('wire', 'Wire', dWire, 'm', awgOk ? `AWG ${awgLabel(awgN)} · ${si(dWire, 'm', 3)}` : si(dExact, 'm', 3), { symbol: 'd_w', primary: true, note: `${s.strands > 1 ? `${s.strands} strands, ` : ''}fill ${(fillActual * 100).toFixed(1)} % (max ${si(dExact, 'm', 3)})` }));
  primary.push(item('cogLcm', 'Cogging periods', cog.lcm, '1/rev', `${cog.lcm} per rev`, { symbol: 'LCM', primary: true, note: `every ${cog.period.toPrecision(3)}° · C_T ${cog.ct}` }));

  const gS = 'Slots & poles';
  const gM = 'Magnetics';
  const gW = 'Winding';
  const rest: ResultItem[] = [
    item('q', 'Slots per pole per phase', q, '', q.toFixed(4), { symbol: 'q', group: gS }),
    item('t', 'Machine periodicity', gcd(Q, p), '', String(gcd(Q, p)), { symbol: 't', group: gS, note: 'gcd(Q, p)' }),
    item('balanced', 'Balanced (Q/3t whole)', s.layers === 'double' ? feasibleDouble(Q, p) : lay.balanced, '', lay.balanced ? 'yes' : 'no', { group: gS }),
    item('coilsPerPhase', 'Coils per phase', cpp, '', String(cpp), { group: gS }),
    item('ump', 'Radial forces', cog.ump ? 'unbalanced' : 'balanced', '', cog.ump ? 'unbalanced pull' : 'cancel', { group: gS, tone: cog.ump ? 'warn' : '', note: `gcd(Q, 2p) = ${gcd(Q, poles)}` }),
    item('bg', 'Gap flux density', bg, 'T', si(bg, 'T', 4), { symbol: 'B_g', group: gM, note: s.bgForm === 'magnet' ? 'magnet estimate' : undefined }),
    item('b1', 'Fundamental', b1, 'T', si(b1, 'T', 4), { symbol: 'B̂₁', group: gM, note: '(4/π)·B_g·sin(α_m·90°)' }),
    item('phi', 'Flux per pole', phi, 'Wb', si(phi, 'Wb', 4), { symbol: 'Φ₁', group: gM }),
    item('kt', 'Torque constant', K, 'N·m/A', si(K, 'N·m/A', 4), { symbol: 'K_t', group: gM, note: `per DC A · ${si(Math.sqrt(1.5) * K, 'N·m/A', 3)} per A_rms` }),
    item('kePh', 'Back-EMF per phase', K / c, 'V·s/rad', `${((K / c) * RPM * 1000).toPrecision(4)} V/krpm`, { symbol: 'K_e,ph', group: gM, note: 'peak' }),
    item('nPh', 'Series turns per phase', nPh, '', String(+nPh.toFixed(3)), { symbol: 'N_ph', group: gW }),
    item('perSlot', 'Conductors per slot', perSlot * s.strands, '', `${perSlot} × ${s.strands}`, { group: gW, note: 'turns × strands' }),
    item('aCond', 'Copper per turn', aCu, 'm²', `${(aCu * 1e6).toPrecision(4)} mm²`, { symbol: 'A_Cu', group: gW, note: `fill allows ${(aCond * 1e6).toPrecision(4)} mm²` }),
    item('fillActual', 'Slot fill (built)', fillActual, '', `${(fillActual * 100).toFixed(1)} %`, { group: gW }),
    item('j', 'Current density', J, 'A/m²', J == null ? '—' : `${(J / 1e6).toPrecision(3)} A/mm²`, { symbol: 'J', group: gW, note: J == null ? 'phase current not set' : undefined }),
    item('rPh', 'Phase resistance', rPh, 'Ω', rPh == null ? '—' : si(rPh, 'Ω', 4), { symbol: 'R_ph', group: gW, note: rPh == null ? 'mean turn length not set' : 'copper at 20 °C' }),
    item('rLL', 'Line-line resistance', rLL, 'Ω', rLL == null ? '—' : si(rLL, 'Ω', 4), { symbol: 'R_LL', group: gW }),
  ];

  const cb = combos(Q, s.layers);
  if (!cb.some((x) => x.poles === poles)) cb.push({ poles, q, l: lay });
  cb.sort((x, y) => x.poles - y.poles);
  const tables: TableSpec[] = [
    {
      id: 'combinations',
      title: `Pole counts for ${Q} slots`,
      columns: [{ key: 'poles', label: 'Poles' }, { key: 'q', label: 'q' }, { key: 'kw', label: 'k_w' }, { key: 'lcm', label: 'LCM(Q,2p)' }, { key: 'ct', label: 'C_T' }, { key: 'state', label: 'Note', align: 'left' }],
      rows: cb.map((x) => {
        const cg = cogging(Q, x.poles);
        return { poles: x.poles, q: x.q, kw: x.l.balanced ? x.l.kw : null, lcm: cg.lcm, ct: cg.ct, state: !x.l.balanced ? 'unbalanced' : cg.ump ? 'radial pull' : 'ok' };
      }),
      display: cb.map((x) => {
        const cg = cogging(Q, x.poles);
        return { poles: `${x.poles}${x.poles === poles ? ' ◀' : ''}`, q: x.q.toFixed(3), kw: x.l.balanced ? x.l.kw.toFixed(4) : '—', lcm: String(cg.lcm), ct: String(cg.ct), state: !x.l.balanced ? 'unbalanced' : cg.ump ? 'unbalanced magnetic pull' : 'ok' };
      }),
      rowTones: cb.map((x) => (!x.l.balanced ? 'fail' : cogging(Q, x.poles).ump ? 'warn' : 'pass')),
      note: 'Concentrated-winding range 1/4 ≤ q ≤ 1/2. Red: no balanced three-phase winding. Yellow: balanced, but radial forces do not cancel. A higher LCM (lower C_T) usually means lower cogging torque.',
    },
    {
      id: 'layout',
      title: 'Coil layout',
      columns: [{ key: 'tooth', label: 'Tooth' }, { key: 'coil', label: 'Coil', align: 'left' }, { key: 'angle', label: 'EMF angle (°el)' }],
      rows: lay.coils.map((x) => ({ tooth: x.tooth + 1, coil: `${PH[x.phase]}${x.sign > 0 ? '+' : '−'}`, angle: x.angle })),
      display: lay.coils.map((x) => ({ tooth: String(x.tooth + 1), coil: `${PH[x.phase]}${x.sign > 0 ? '+' : '−'}`, angle: x.angle.toFixed(1) })),
      note: '+ and − are the winding sense (− = coil reversed). Coils of one phase connect in series in this order, split into the parallel paths.',
    },
  ];

  const report: CalcReport = {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    results: [...primary, ...rest],
    graphs: graphs(Q, poles, s, cb, K1, kvActual),
    tables,
    warnings,
    notes,
    summary: `${Q} slots / ${poles} poles · ${s.layers} layer · k_w ${kw.toFixed(3)} · ${s.nc} turns/coil → K_v ${rpmV(kvActual)} · ${awgOk ? `AWG ${awgLabel(awgN)}` : si(dExact, 'm', 3)}`,
    details: { layout: lay, cogging: cog, bg, b1, phi, K, nPh, perSlot, dExact, awg: awgOk ? awgN : null, rPh, rLL, J, validPaths: vp },
  };
  notes.push('Fundamental back-EMF only: k_w from the EMF phasors, flux from the fundamental of a flat-top gap field. A trapezoidal motor’s flat-top EMF is somewhat lower than this fundamental peak, so its block-commutation K_v is somewhat higher.');
  return report;
}

function unbalancedReport(s: WindingState, Q: number, poles: number, lay: Layout, why: string[]): CalcReport {
  const cb = combos(Q, s.layers);
  if (!cb.some((x) => x.poles === poles)) cb.push({ poles, q: Q / (3 * poles), l: lay });
  cb.sort((x, y) => x.poles - y.poles);
  const blank = (key: string, label: string, symbol: string, solved: boolean): ResultItem => ({ key, label, symbol, value: null, display: '—', primary: true, solved, note: 'no balanced winding' });
  const cog = cogging(Q, poles);
  return {
    calc: ID,
    ok: true,
    solveFor: s.solveFor,
    status: { text: 'UNBALANCED', tone: 'fail' },
    results: [
      ...(s.solveFor === 'nc' ? [blank('nc', 'Turns per coil', 'N_c', true)] : s.solveFor === 'len' ? [blank('len', 'Stack length', 'L', true)] : []),
      blank(s.solveFor === 'kv' ? 'kv' : 'kvActual', 'Speed constant', 'K_v', s.solveFor === 'kv'),
      blank('kw', 'Winding factor', 'k_w', false),
      { key: 'cogLcm', label: 'Cogging periods', symbol: 'LCM', value: cog.lcm, unit: '1/rev', display: `${cog.lcm} per rev`, primary: true, note: `C_T ${cog.ct}` },
    ],
    graphs: [graphs(Q, poles, s, cb, () => 1, 1)[0]],
    tables: [],
    warnings: why,
    notes: [],
    summary: `${Q} slots / ${poles} poles · ${s.layers} layer · no balanced three-phase winding`,
    details: { layout: lay, cogging: cog },
  };
}

function graphs(Q: number, poles: number, s: WindingState, cb: { poles: number; q: number; l: Layout }[], K1: (len: number, nc: number) => number, kvActual: number): GraphSpec[] {
  const bal = cb.filter((x) => x.l.balanced);
  const g1: GraphSpec = {
    id: 'combinations',
    title: 'Winding factor & cogging by pole count',
    x: { label: 'Magnet poles', unit: '', integer: true },
    y: [
      { id: 'kw', label: 'Winding factor', unit: '', min: 0, max: 1 },
      { id: 'ct', label: 'Cogging factor C_T', unit: '', side: 'right', includeZero: true },
    ],
    series: [
      { label: 'k_w (balanced)', x: bal.map((x) => x.poles), y: bal.map((x) => x.l.kw), axis: 'kw', width: 2 },
      { label: 'C_T = 2p·Q/LCM', x: cb.map((x) => x.poles), y: cb.map((x) => cogging(Q, x.poles).ct), axis: 'ct', color: '#c47b17', width: 1.6, dash: [5, 4] },
    ],
    vlines: [{ value: poles, label: `${Q}/${poles}` }],
    markers: bal.map((x) => ({ x: x.poles, y: x.l.kw, axis: 'kw', label: x.poles === poles ? x.l.kw.toFixed(3) : undefined })),
  };
  // K_v against turns per coil around the design
  const nMax = Math.max(4, Math.ceil(s.nc * 2.5));
  const ns = Array.from({ length: Math.min(nMax, 400) }, (_, i) => 1 + (i * (nMax - 1)) / Math.max(1, Math.min(nMax, 400) - 1));
  const g2: GraphSpec = {
    id: 'kv-turns',
    title: 'Speed constant vs turns per coil',
    x: { label: 'Turns per coil', unit: '' },
    y: [{ id: 'kv', label: 'K_v', unit: 'rpm/V', log: true }],
    series: [{ label: 'K_v', x: ns, y: ns.map((n) => 1 / K1(s.len, n) / RPM), axis: 'kv', width: 2 }],
    hlines: s.solveFor !== 'kv' ? [{ value: s.kv / RPM, axis: 'kv', label: `target ${(s.kv / RPM).toPrecision(4)}`, color: '#8b1e1e', dash: [6, 4] }] : [],
    markers: [{ x: s.nc, y: kvActual / RPM, axis: 'kv', label: `${s.nc} turns: ${(kvActual / RPM).toPrecision(4)}` }],
  };
  return [g1, g2];
}

const BASE = { slots: 12, poles: 10, layers: 'double', conn: 'wye', paths: 1, d: 40e-3, dUnit: 'mm', len: 30e-3, lenUnit: 'mm', bgForm: 'entered', bg: 0.85, arc: 83, kvUnit: 'rpm/V', aSlot: 60e-6, aSlotUnit: 'mm²', fill: 40, strands: 1, iPh: 6, mlt: 90e-3, mltUnit: 'mm' } as const;

export const def: CalcDef<WindingState> = {
  id: ID,
  version: '0.1.1',
  method:
    'Tooth-coil (fractional-slot concentrated) winding: layout and fundamental winding factor from the star of slots, k_w = |Σ coil EMF phasors|/(2·N_coils) = k_d·k_p (Bianchi & Dai Prè 2006; Cros & Viarouge 2002; Hendershot & Miller 2010); balance Q/(3·gcd(Q,p)) whole; cogging LCM(Q, 2p) and C_T = 2p·Q/LCM (Zhu & Howe 2000); back-EMF E_ph = p·ω·N_ph·k_w·Φ₁ with Φ₁ = B̂₁·D·L/p, B̂₁ = (4/π)·B_g·sin(α_m·π/2); wire from the slot fill, AWG per ASTM B258, copper 1/58 Ω·mm²/m (IEC 60028).',
  fields,
  defaults,
  // Turns are whole numbers: a turns solve rounds, so feeding the turns back gives the built K_v, not the target
  // (the harness round-trip flag for 'nc' is expected and the note states the rounding).
  solve: {
    default: 'kv',
    analysis: 'kv',
    options: [
      { key: 'kv', label: 'Speed constant of a winding' },
      { key: 'nc', label: 'Turns per coil for a target K_v' },
      { key: 'len', label: 'Stack length for a target K_v' },
    ],
  },
  compute,
  examples: [
    { id: 'servo-12-10', label: '12-slot 10-pole servo, 12 turns per coil', state: { ...BASE, solveFor: 'kv', kv: 100 * RPM, nc: 12 } },
    { id: 'turns-for-kv', label: 'Turns for K_v 150 rpm/V (12/10, delta)', state: { ...BASE, solveFor: 'nc', conn: 'delta', kv: 150 * RPM, nc: 12 } },
    { id: 'outrunner-12-14', label: '12N14P outrunner, 28 mm, single layer, magnet estimate', state: { ...BASE, solveFor: 'kv', poles: 14, layers: 'single', d: 28e-3, len: 12e-3, bgForm: 'magnet', br: 1.3, murec: 1.05, lm: 2e-3, gap: 0.5e-3, lmUnit: 'mm', gapUnit: 'mm', arc: 85, kv: 900 * RPM, nc: 7, aSlot: 18e-6, iPh: 8, mlt: 40e-3 } },
    { id: 'length-for-kv', label: 'Stack length for 80 rpm/V (9 slots, 8 poles)', state: { ...BASE, solveFor: 'len', slots: 9, poles: 8, kv: 80 * RPM, nc: 20 } },
    { id: 'paths-24-20', label: '24 slots, 20 poles, 2 parallel paths', state: { ...BASE, solveFor: 'kv', slots: 24, poles: 20, d: 80e-3, len: 40e-3, paths: 2, kv: 60 * RPM, nc: 8, aSlot: 80e-6, iPh: 15, mlt: 120e-3 } },
  ],
};
