/** Series, Parallel & Current Divider — calculator definition (inputs, solve-for, report). DOM-free. */

import type { CalcDef, CalcReport, ErrorDetailItem, GraphRef, GraphSeries, GraphSpec, ResultItem, TableSpec } from '@/core/calc/types';
import { InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { E_SERIES, bracketE } from '@/core/eseries';
import { si } from '@/core/units';
import { chipFor } from '@/calculators/voltage-divider/model';
import { type Conn, type Drive, operate, othersOf, reqOf, rForCurrent, rForReq, rForShare, rssSpread, sensitivities, shareOf, worstCase } from './model';

export type Solve = 'req' | 'rReq' | 'rShare' | 'rI';

export interface Part {
  /** Stable identity, so the solved resistor stays the same one through list edits */
  id: number;
  r: number;
  rUnit?: string;
  /** Tolerance, % */
  tol: number;
}

export interface RnState {
  conn: Conn;
  drive: Drive;
  v: number;
  i: number;
  iUnit?: string;
  rs: number;
  rsUnit?: string;
  parts: Part[];
  /** 'req' = analysis; otherwise solve resistor `k` for a target R_eq, share or branch current */
  solveFor: Solve;
  /** id of the solved (or, in analysis, watched) resistor */
  k: number;
  req: number;
  reqUnit?: string;
  /** Share of the total current in resistor k, % (parallel) */
  share: number;
  /** Current in resistor k (parallel) */
  ik: number;
  ikUnit?: string;
  eseries: string;
}

const ID = 'general/resistor-network';
const R_MIN = 1e-4;
const R_MAX = 1e13;
const MAXN = 8;
/** Current-source compliance above which a warning appears (bench-supply territory; builder’s choice) */
const COMPLIANCE = 50;
const U_R: Record<string, number> = { 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6, 'mΩ': 1e-3, 'GΩ': 1e9, 'TΩ': 1e12, 'µΩ': 1e-6 };
const U_I: Record<string, number> = { mA: 1e-3, A: 1, 'µA': 1e-6, nA: 1e-9, pA: 1e-12, fA: 1e-15, kA: 1e3 };
const SUB = '₀₁₂₃₄₅₆₇₈₉';
const rName = (j: number) => `R${String(j + 1).split('').map((c) => SUB[+c]).join('')}`;

export const defaults = (): RnState => ({
  conn: 'parallel',
  drive: 'v',
  v: 5,
  i: 0.01,
  iUnit: 'mA',
  rs: 0,
  rsUnit: 'Ω',
  parts: [
    { id: 1, r: 10e3, rUnit: 'kΩ', tol: 1 },
    { id: 2, r: 4.7e3, rUnit: 'kΩ', tol: 1 },
  ],
  solveFor: 'req',
  k: 1,
  req: 3197.278911564626,
  reqUnit: 'kΩ',
  share: 31.97278911564626,
  ik: 5e-4,
  ikUnit: 'mA',
  eseries: 'E24',
});

const DRIVES: { value: Drive; label: string }[] = [
  { value: 'none', label: 'Nothing (resistance only)' },
  { value: 'v', label: 'Voltage across it' },
  { value: 'i', label: 'Current through it' },
  { value: 'vs', label: 'Voltage source with R_s' },
];

const isPar = (_s: unknown, r: Record<string, any>) => r.conn === 'parallel';
const solving = (r: Record<string, any>) => r.solveFor !== 'req';

/** Present share (%) and current of resistor `id` — seeds the targets when ◎ moves to another resistor (§5a). */
function seedTargets(root: RnState, id: number): void {
  const rs = root.parts.map((p) => p.r);
  const j = root.parts.findIndex((p) => p.id === id);
  if (j < 0 || !rs.every((r) => r > 0 && Number.isFinite(r))) return;
  if (root.conn === 'parallel') {
    root.share = shareOf(rs, j) * 100;
    const src = root.drive === 'i' ? root.i : root.v;
    if (root.drive !== 'none' && Number.isFinite(src)) {
      const ik = operate('parallel', rs, root.drive, src, root.rs).i[j];
      if (Number.isFinite(ik)) root.ik = ik;
    }
  }
}

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Network',
    fields: [
      {
        kind: 'select',
        key: 'conn',
        label: 'Connection',
        options: [
          { value: 'parallel', label: 'Parallel' },
          { value: 'series', label: 'Series' },
        ],
        // a target R_eq means something else in the other connection: back to analysis (§5a)
        apply: (_v, s) => {
          s.solveFor = 'req';
        },
        help: 'Series: one current flows through every resistor and R_eq = R₁ + R₂ + …. Parallel: every resistor sees the same voltage and 1/R_eq = 1/R₁ + 1/R₂ + …; the current divides in proportion to 1/R.',
      },
      {
        kind: 'list',
        key: 'parts',
        addLabel: 'Add resistor',
        minItems: 1,
        maxItems: MAXN,
        variant: 'sub',
        itemTitle: (_p, i) => rName(i),
        create: (prev) => ({ ...(prev ?? { r: 10e3, rUnit: 'kΩ', tol: 1 }), id: Math.floor(1e9 * Math.random()) + 1000 }),
        fields: [
          {
            kind: 'group',
            fields: [
              {
                kind: 'number',
                key: 'r',
                symbol: 'R',
                label: 'Resistance',
                units: U_R,
                unitKey: 'rUnit',
                defaultUnit: 'kΩ',
                unitFamily: 'none',
                solvable: true,
                min: R_MIN,
                max: R_MAX,
                limitNote: 'Resistors from 0.1 mΩ (a current shunt) to 10 TΩ (an electrometer input). A 0 Ω resistor is a wire: in parallel it shorts the network, in series it adds nothing; remove it instead.',
                solvedWhen: (p, root) => solving(root) && p.id === root.k,
                onSolve: (p, root) => {
                  // ◎ on a resistor: solve it; its own present share and current become the targets
                  root.k = p.id;
                  seedTargets(root as RnState, p.id);
                  if (root.solveFor === 'req') root.solveFor = 'rReq';
                },
                onUnsolve: (_p, root) => {
                  root.solveFor = 'req';
                },
                help: 'Click ◎ to solve this resistor for the target R_eq (or, in parallel, the target share or branch current). In analysis, ◎ also picks the branch shown as “watched”.',
              },
              { kind: 'number', key: 'tol', symbol: 'tol', label: 'Tolerance', suffix: '%', min: 0, max: 50, limitNote: 'A tolerance is the allowed deviation from the marked value; 0 % is an ideal part and resistors are sold up to about 20 %.', help: 'Marked tolerance (1 % for most thin-film and thick-film chips, 5 % for carbon film).' },
            ],
          },
        ],
      },
      {
        kind: 'number',
        key: 'req',
        symbol: 'R_eq',
        label: 'Equivalent resistance',
        units: U_R,
        unitKey: 'reqUnit',
        defaultUnit: 'kΩ',
        unitFamily: 'none',
        solvable: true,
        min: 1e-5 /* eight 0.1 mΩ in parallel make 12.5 µΩ */,
        max: 1e14 /* eight 10 TΩ in series */,
        limitNote: 'The equivalent of 0.1 mΩ … 10 TΩ parts lies between 12.5 µΩ (eight in parallel) and 80 TΩ (eight in series).',
        solvedWhen: (_s, root) => root.solveFor !== 'rReq',
        onUnsolve: (_s, root) => {
          // make R_eq the target: solve the watched resistor
          root.solveFor = 'rReq';
        },
        onSolve: (_s, root) => {
          root.solveFor = 'req';
        },
        help: 'Result in analysis. Click ◎ to make it the target and solve the resistor marked green (◎ on a resistor picks which one).',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Drive',
    fields: [
      {
        kind: 'select',
        key: 'drive',
        label: 'Driven by',
        options: DRIVES,
        // a branch-current target depends on the source: back to analysis when the source type changes
        apply: (_v, s) => {
          if (s.solveFor === 'rI') s.solveFor = 'req';
        },
        help: 'What drives the network: nothing (resistance only), an ideal voltage across it, an ideal current through it, or a real voltage source with an internal (source) resistance R_s in series, for either connection.',
      },
      { kind: 'number', key: 'v', symbol: 'V', label: 'Voltage', unit: 'V', min: -1e6, max: 1e6, visible: (_s, r) => r.drive === 'v' || r.drive === 'vs', help: 'The applied voltage, or the open-circuit voltage of the source.' },
      { kind: 'number', key: 'i', symbol: 'I', label: 'Current', units: U_I, unitKey: 'iUnit', defaultUnit: 'mA', unitFamily: 'none', min: -1e5, max: 1e5, visible: (_s, r) => r.drive === 'i', help: 'The current forced through the network by an ideal current source.' },
      { kind: 'number', key: 'rs', symbol: 'R_s', label: 'Source resistance', units: U_R, unitKey: 'rsUnit', defaultUnit: 'Ω', unitFamily: 'none', min: 0, max: 1e12, visible: (_s, r) => r.drive === 'vs', limitNote: 'A source resistance cannot be negative; 0 Ω is an ideal voltage source.', help: 'Internal resistance of the source (battery, generator output, a series resistor feeding the network). 0 = ideal source.' },
    ],
  },
  {
    kind: 'section',
    title: 'Branch of interest',
    visible: isPar,
    fields: [
      {
        kind: 'number',
        key: 'share',
        symbol: 'I_k/I',
        label: 'Share of the current',
        suffix: '%',
        min: 0,
        max: 100,
        limitNote: 'A branch carries a share of the total current between 0 and 100 %.',
        solvedWhen: (_s, root) => root.solveFor !== 'rShare',
        onUnsolve: (_s, root) => {
          root.solveFor = 'rShare';
        },
        onSolve: (_s, root) => {
          root.solveFor = 'req';
        },
        help: 'Share of the total current in the green (or watched) resistor. Click ◎ to make it the target and solve that resistor.',
      },
      {
        kind: 'number',
        key: 'ik',
        symbol: 'I_k',
        label: 'Branch current',
        units: U_I,
        unitKey: 'ikUnit',
        defaultUnit: 'mA',
        unitFamily: 'none',
        min: -1e11,
        max: 1e11 /* 1 MV across 0.1 mΩ */,
        visible: (_s, r) => r.drive !== 'none',
        solvedWhen: (_s, root) => root.solveFor !== 'rI',
        onUnsolve: (_s, root) => {
          root.solveFor = 'rI';
        },
        onSolve: (_s, root) => {
          root.solveFor = 'req';
        },
        help: 'Current in the green (or watched) resistor. Click ◎ to make it the target and solve that resistor.',
      },
    ],
  },
  {
    kind: 'section',
    title: 'Preferred values',
    visible: (_s, r) => solving(r),
    fields: [{ kind: 'select', key: 'eseries', label: 'E-series', options: Object.keys(E_SERIES), help: 'IEC 60063 series for the nearest standard value of the solved resistor: E24 for 5 % and 1 % parts in stock, E96 for 1 %.' }],
  },
];

// ── formatting
const fR = (r: number, d = 4) => (!Number.isFinite(r) ? '∞' : si(r, 'Ω', d));
const fV = (v: number, d = 4) => si(v, 'V', d);
const fI = (i: number, d = 4) => si(i, 'A', d);
const fP = (p: number, d = 3) => si(p, 'W', d);
const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)} %`;
const sgnPct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(3)} %`;

export function compute(st: RnState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function validate(s: RnState): void {
  if (s.conn !== 'series' && s.conn !== 'parallel') throw new InputError(`Unknown connection “${String(s.conn)}”.`, ['The page combines resistors that are all in series or all in parallel.', 'Use “series” or “parallel”; reduce a mixed network one group at a time.']);
  if (!DRIVES.some((d) => d.value === s.drive)) throw new InputError(`Unknown drive “${String(s.drive)}”.`, ['The drive says what feeds the network.', 'Use none, v (voltage across), i (current through) or vs (voltage source with source resistance).']);
  if (!['req', 'rReq', 'rShare', 'rI'].includes(s.solveFor)) throw new InputError(`Unknown solve-for choice “${String(s.solveFor)}”.`, ['The page either analyses the network (req) or solves one resistor for a target.', 'Use req, rReq (target R_eq), rShare (target share, parallel) or rI (target branch current, parallel).']);
  if (!E_SERIES[s.eseries]) throw new InputError(`Unknown E-series “${String(s.eseries)}”.`, ['Preferred values follow IEC 60063.', `Use one of ${Object.keys(E_SERIES).join(', ')}.`]);
  if (!Array.isArray(s.parts) || s.parts.length === 0) throw new InputError('There are no resistors.', ['The equivalent resistance is built from the resistors in the list, so it needs at least one.', 'Click Add resistor.']);
  if (s.parts.length > MAXN) throw new InputError(`There are more than ${MAXN} resistors (${s.parts.length}).`, [`The page combines up to ${MAXN} resistors.`, 'Combine some of them first (equal resistors in parallel: R/n; in series: n·R) and enter the result as one.']);
  const nums: [string, unknown][] = [['Voltage', s.v], ['Current', s.i], ['Source resistance', s.rs], ['Equivalent resistance', s.req], ['Share of the current', s.share], ['Branch current', s.ik]];
  s.parts.forEach((p, j) => nums.push([`${rName(j)} resistance`, p?.r], [`${rName(j)} tolerance`, p?.tol]));
  for (const [n, x] of nums) if (typeof x !== 'number' || !Number.isFinite(x)) throw new InputError(`${n} is not a number.`, ['Every value the page uses enters the network equations, so each needs a finite number.', `Enter ${n.toLowerCase()} as a number, such as 4.7k or 10m.`]);
  s.parts.forEach((p, j) => {
    if (!(p.r > 0))
      throw new InputError(`${rName(j)} must be more than 0.`, [
        'A 0 Ω resistor is a plain wire. In parallel it shorts the whole network (R_eq = 0); in series it adds nothing.',
        'Remove it from the list, or enter its real value (a shunt or a jumper is a few milliohms).',
      ]);
    if (!(p.tol >= 0 && p.tol < 100)) throw new InputError(`The tolerance of ${rName(j)} must be from 0 to below 100 %.`, ['A tolerance is the allowed deviation from the marked value: at 100 % the resistor could be 0 Ω.', 'Enter the marked tolerance, such as 1 or 5.']);
  });
  if (s.rs < 0) throw new InputError('Source resistance cannot be negative.', ['The source resistance is the internal resistance of the source in series with the network; a real source has 0 or more.', 'Enter 0 for an ideal voltage source.']);
}

function run(st: RnState): CalcReport {
  validate(st);
  const s: RnState = { ...st, parts: st.parts.map((p) => ({ ...p })) };
  const n = s.parts.length;
  let j = s.parts.findIndex((p) => p.id === s.k);
  if (j < 0) j = 0;
  const par = s.conn === 'parallel';
  const src = s.drive === 'i' ? s.i : s.v;
  const notes: string[] = [];
  const warnings: string[] = [];
  const fail = (msg: string, detail: ErrorDetailItem[]) => failReport(ID, msg, detail, { solveFor: s.solveFor });
  let sv = s.solveFor;
  // targets that do not exist for this network fall back to analysis with a note (the ◎ buttons are hidden)
  if ((sv === 'rShare' || sv === 'rI') && !par) {
    notes.push('Share and branch-current targets exist only for a parallel network; showing the analysis.');
    sv = 'req';
  } else if (sv === 'rI' && s.drive === 'none') {
    notes.push('A branch-current target needs a source; showing the analysis.');
    sv = 'req';
  } else if (par && n === 1 && (sv === 'rShare' || (sv === 'rI' && s.drive === 'i'))) {
    notes.push(`A single branch carries the whole current, so it cannot be solved for a ${sv === 'rShare' ? 'share' : 'current from a current source'}; add a branch.`);
    sv = 'req';
  }

  // ── solve resistor j (closed-form inverses)
  const rs0 = s.parts.map((p) => p.r);
  const name = rName(j);
  if (sv !== 'req') {
    let rk = NaN;
    if (sv === 'rReq') {
      if (!(s.req > 0)) return fail('The target equivalent resistance must be more than 0.', ['A network of real resistors always has some resistance.', 'Enter the equivalent resistance you want, such as 8k.']);
      const o = othersOf(s.conn, rs0, j);
      if (!par && !(s.req > o))
        return fail(`The target equivalent resistance (${fR(s.req)}) is not more than the other resistors in series (${fR(o)}).`, [
          'In series the resistances add, so the equivalent is always more than the sum of the other resistors: the solved resistor would have to be zero or negative.',
          { eq: `R_eq = R_others + ${name}  ⇒  ${name} = ${fR(s.req)} − ${fR(o)}` },
          `To fix it, raise the target above ${fR(o)}, or lower or remove one of the other resistors.`,
        ]);
      if (par && !(s.req < o))
        return fail(`The target equivalent resistance (${fR(s.req)}) is not less than the other resistors in parallel (${fR(o)}).`, [
          'Adding a resistor in parallel always lowers the equivalent resistance, so the target must be below what the other resistors give on their own; reaching it exactly would need an infinite resistor.',
          { eq: `1/${name} = 1/R_eq − 1/R_others = 1/${fR(s.req)} − 1/${fR(o)}` },
          `To fix it, lower the target below ${fR(o)}, or raise one of the other resistors.`,
        ]);
      rk = rForReq(s.conn, rs0, j, s.req);
    } else if (sv === 'rShare') {
      const sh = s.share / 100;
      if (!(sh > 0 && sh < 1)) return fail('The target share must be between 0 and 100 %.', ['A branch in parallel with others always carries part of the current: 0 % would need an infinite resistor and 100 % a short circuit.', 'Enter a share strictly between 0 and 100 %.']);
      rk = rForShare(rs0, j, sh);
    } else {
      const ik = s.ik;
      if (src === 0) return fail(`The source is 0 ${s.drive === 'i' ? 'A' : 'V'}, so no branch current can be reached.`, ['With no source every branch current is zero, whatever the resistors.', `Enter the source ${s.drive === 'i' ? 'current' : 'voltage'}, or solve for a share instead.`]);
      if (ik === 0) return fail('The target branch current must not be 0.', ['A branch carries no current only if its resistance is infinite (an open circuit).', 'Enter the current you want in the branch, or remove the branch.']);
      if (Math.sign(ik) !== Math.sign(src))
        return fail(`The target branch current (${fI(ik)}) has the opposite sign to the source (${s.drive === 'i' ? fI(src) : fV(src)}).`, ['Resistors only take current in the direction the source pushes it: a branch current has the sign of the source.', 'Enter the branch current with the same sign as the source.']);
      if (s.drive === 'i' && !(Math.abs(ik) < Math.abs(src)))
        return fail(`The target branch current (${fI(ik)}) is not less than the source current (${fI(src)}).`, [
          'The source current divides between the branches, so one branch always gets less than the total while the other branches carry some of it. Taking all of it would need a 0 Ω branch; more would need a negative resistance.',
          { eq: `I_k = I × G_k / (G_k + G_others)` },
          `To fix it, ask for less than ${fI(src)}, or raise the source current.`,
        ]);
      if (s.drive === 'vs' && s.rs > 0 && !(Math.abs(ik) < Math.abs(src) / s.rs))
        return fail(`The target branch current (${fI(ik)}) is not less than the most the source can drive through its source resistance (${fI(src / s.rs)}).`, [
          'Even a short circuit across the source draws only V_s / R_s, because the source resistance is in series with every branch.',
          { eq: `I_max = V_s / R_s = ${fV(src)} / ${fR(s.rs)} = ${fI(src / s.rs)}` },
          `To fix it, ask for less than ${fI(src / s.rs)}, raise the source voltage or lower the source resistance.`,
        ]);
      rk = rForCurrent(rs0, j, ik, s.drive, src, s.rs);
    }
    if (!(rk >= R_MIN * (1 - 1e-12) && rk <= R_MAX * (1 + 1e-12)))
      return fail(`${name} would have to be ${Number.isFinite(rk) ? fR(rk) : 'infinite'}, outside the 0.1 mΩ … 10 TΩ this calculator accepts.`, [
        'The target is reachable only with an extreme resistor: the others already set almost all of the result, so the solved one has to be nearly a short or nearly an open circuit.',
        'To fix it, move the target away from what the other resistors give on their own, or change one of the other resistors.',
      ]);
    s.parts[j].r = rk;
  }

  // ── forward analysis at the (solved) values
  const rs = s.parts.map((p) => p.r);
  const tol = s.parts.map((p) => p.tol / 100);
  const op = operate(s.conn, rs, s.drive, src, s.rs);
  const req = op.req;
  const share = par ? shareOf(rs, j) : 1;
  const ik = op.i[j];
  const wc = worstCase(s.conn, rs, tol);
  const rss = rssSpread(s.conn, rs, tol);
  const sens = sensitivities(s.conn, rs);
  const driven = s.drive !== 'none';
  const chips = rs.map((_, i) => (driven ? chipFor(op.p[i], op.v[i]) : null));
  const R: ResultItem[] = [];

  // E-series candidates for the solved resistor
  let table2: TableSpec | null = null;
  if (sv !== 'req') {
    const exact = rs[j];
    const limit = Math.max(tol[j], 0.005);
    const achieved = (x: number) => {
      const r2 = rs.map((r, i) => (i === j ? x : r));
      if (sv === 'rReq') return reqOf(s.conn, r2);
      if (sv === 'rShare') return shareOf(r2, j) * 100;
      return operate(s.conn, r2, s.drive, src, s.rs).i[j];
    };
    const target = sv === 'rReq' ? s.req : sv === 'rShare' ? s.share : s.ik;
    const cands = [...new Set(bracketE(s.eseries, exact))].map((x) => ({ r: x, a: achieved(x), err: achieved(x) / target - 1 }));
    cands.sort((a, b) => Math.abs(a.err) - Math.abs(b.err));
    const best = cands[0];
    const fmtA = (x: number) => (sv === 'rReq' ? fR(x) : sv === 'rShare' ? `${x.toFixed(3)} %` : fI(x));
    const what = sv === 'rReq' ? 'R_eq' : sv === 'rShare' ? 'share' : 'I_k';
    R.push({ key: `parts.${j}.r`, label: `${name} (exact)`, symbol: name, value: exact, unit: 'Ω', display: fR(exact, 5), primary: true, solved: true, note: `for ${what} = ${fmtA(target)}` });
    R.push({ key: 'rE', label: `Nearest ${s.eseries} ${name}`, symbol: `${name},E`, value: best.r, unit: 'Ω', display: fR(best.r, 3), primary: true, tone: Math.abs(best.err) > limit ? 'warn' : '', note: `${what} ${fmtA(best.a)} (${sgnPct(best.err)})` });
    if (Math.abs(best.err) > limit) warnings.push(`The nearest ${s.eseries} value (${fR(best.r, 3)}) misses the target by ${sgnPct(best.err)}, more than the ${pct(limit, 1)} limit (the part’s tolerance, at least 0.5 %). Use a finer series (E96) or trim with a second resistor.`);
    const tone = (e: number) => (Math.abs(e) <= limit / 2 ? 'pass' : Math.abs(e) <= limit ? 'warn' : 'fail');
    const byR = [...cands].sort((a, b) => a.r - b.r);
    table2 = {
      id: 'eseries',
      title: `${s.eseries} values around ${name}`,
      columns: [
        { key: 'r', label: name, unit: 'Ω' },
        { key: 'a', label: sv === 'rReq' ? 'R_eq' : sv === 'rShare' ? 'Share' : 'I_k', unit: sv === 'rReq' ? 'Ω' : sv === 'rShare' ? '%' : 'A' },
        { key: 'err', label: 'Error', unit: '%' },
      ],
      rows: byR.map((c) => ({ r: c.r, a: c.a, err: c.err * 100 })),
      display: byR.map((c) => ({ r: fR(c.r, 3), a: fmtA(c.a), err: sgnPct(c.err) })),
      rowTones: byR.map((c) => tone(c.err)),
      note: `The preferred values just below and above the exact ${fR(exact, 4)}. Green within half the limit, yellow within the limit, red beyond it; limit = ${pct(limit, 1)} (the tolerance of ${name}, at least 0.5 %).`,
    };
  }
  const solvedReq = sv === 'req' || sv === 'rShare' || sv === 'rI';
  R.push({ key: 'req', label: 'Equivalent resistance', symbol: 'R_eq', value: req, unit: 'Ω', display: fR(req, 5), primary: true, solved: solvedReq, note: sv === 'rReq' ? 'target' : `${n} in ${s.conn}` });
  if (par) {
    R.push({ key: 'share', label: `Share in ${name}`, symbol: 'I_k/I', value: share * 100, unit: '%', display: `${(share * 100).toFixed(3)} %`, primary: true, solved: sv !== 'rShare', note: sv === 'rShare' ? 'target' : sv === 'req' ? 'watched branch' : undefined });
    if (driven) R.push({ key: 'ik', label: `Current in ${name}`, symbol: 'I_k', value: ik, unit: 'A', display: fI(ik), primary: true, solved: sv !== 'rI', note: sv === 'rI' ? 'target' : undefined });
  }
  if (driven) {
    const big = !par || sv === 'req';
    if (s.drive === 'i') R.push({ key: 'vNet', label: 'Voltage across', symbol: 'V', value: op.vNet, unit: 'V', display: fV(op.vNet), primary: big && !(par && sv !== 'req'), group: big ? undefined : 'Network' });
    else R.push({ key: 'iTot', label: 'Total current', symbol: 'I', value: op.iTot, unit: 'A', display: fI(op.iTot), primary: big && !(par && sv !== 'req'), group: big ? undefined : 'Network' });
  }
  const halfW = (wc.hi - wc.lo) / 2 / req;
  const rangePrimary = !par || (!driven && sv === 'req');
  R.push({ key: 'reqRange', label: 'R_eq worst case', symbol: 'R_eq,wc', value: halfW, unit: '', display: `${fR(wc.lo, 4)} … ${fR(wc.hi, 4)}`, primary: rangePrimary, group: rangePrimary ? undefined : 'Tolerance', note: `±${pct(halfW, 2)}` });

  const gN = 'Network';
  R.push({ key: 'gTot', label: 'Total conductance', symbol: 'G', value: 1 / req, unit: 'S', display: si(1 / req, 'S', 4), group: gN });
  if (driven) {
    if (par) R.push({ key: s.drive === 'i' ? 'iTotN' : 'vNetN', label: s.drive === 'i' ? 'Current in' : 'Voltage across', value: s.drive === 'i' ? op.iTot : op.vNet, unit: s.drive === 'i' ? 'A' : 'V', display: s.drive === 'i' ? fI(op.iTot) : fV(op.vNet), group: gN });
    else R.push({ key: s.drive === 'i' ? 'iTotN' : 'vNetN', label: s.drive === 'i' ? 'Current through' : 'Voltage across', value: s.drive === 'i' ? op.iTot : op.vNet, unit: s.drive === 'i' ? 'A' : 'V', display: s.drive === 'i' ? fI(op.iTot) : fV(op.vNet), group: gN });
    const pTot = op.p.reduce((a, b) => a + b, 0);
    R.push({ key: 'pTot', label: 'Power in the resistors', symbol: 'P', value: pTot, unit: 'W', display: fP(pTot), group: gN });
    const hot = op.p.indexOf(Math.max(...op.p));
    R.push({ key: 'pMaxPart', label: 'Hottest part', value: op.p[hot], unit: 'W', display: `${rName(hot)}: ${fP(op.p[hot])}`, group: gN });
  }
  const gT = 'Tolerance';
  R.push({ key: 'reqMin', label: 'R_eq, all parts at −tol', value: wc.lo, unit: 'Ω', display: fR(wc.lo, 5), group: gT });
  R.push({ key: 'reqMax', label: 'R_eq, all parts at +tol', value: wc.hi, unit: 'Ω', display: fR(wc.hi, 5), group: gT });
  R.push({ key: 'rss', label: 'Statistical spread (RSS)', value: rss, unit: '', display: `±${pct(rss, 3)}`, group: gT, note: 'independent parts' });
  if (s.drive === 'vs') {
    const gS = 'Source';
    R.push({ key: 'vRs', label: 'Drop across R_s', symbol: 'V_Rs', value: op.vRs, unit: 'V', display: fV(op.vRs), group: gS, note: src !== 0 ? `${pct(op.vRs / src, 1)} of V_s` : undefined });
    R.push({ key: 'pRs', label: 'Power in R_s', symbol: 'P_Rs', value: op.pRs, unit: 'W', display: fP(op.pRs), group: gS });
  }
  if (s.drive === 'i') R.push({ key: 'compliance', label: 'Source compliance needed', symbol: 'V_c', value: Math.abs(op.vNet), unit: 'V', display: fV(Math.abs(op.vNet)), group: 'Source', tone: Math.abs(op.vNet) > COMPLIANCE ? 'warn' : '' });

  // ── warnings and notes
  chips.forEach((c, i) => {
    if (driven && c == null && op.p[i] > 0)
      warnings.push(`${rName(i)} dissipates ${fP(op.p[i])} at ${fV(Math.abs(op.v[i]))}: more than a 2512 chip takes with a 2× margin (1 W, 500 V). Use a leaded power or high-voltage resistor${!par ? ', or split it into several in series' : ''}.`);
  });
  if (s.drive === 'i' && Math.abs(op.vNet) > COMPLIANCE) warnings.push(`The current source must deliver ${fV(Math.abs(op.vNet))} across the network: check its compliance voltage (bench sources often stop near ${COMPLIANCE} V), or lower the current or the resistance.`);
  if (s.drive === 'vs' && src !== 0 && Math.abs(op.vRs / src) > 0.1) notes.push(`The source resistance drops ${pct(op.vRs / src, 1)} of the source voltage: the network loads the source, so changing any resistor changes the voltage (and in parallel every branch current).`);
  if (s.drive === 'v' && par) notes.push('An ideal voltage source: each branch current depends only on its own resistor; the branches do not interact.');
  if (n > 1) {
    if (par) {
      const mn = Math.min(...rs);
      const trims = rs.map((r, i) => (r > 100 * mn ? rName(i) : '')).filter(Boolean);
      if (trims.length) notes.push(`${trims.join(', ')} ${trims.length > 1 ? 'are' : 'is'} over 100 × the smallest resistor: in parallel ${trims.length > 1 ? 'they only trim' : 'it only trims'} R_eq (by under 1 % each).`);
    } else {
      const mx = Math.max(...rs);
      const trims = rs.map((r, i) => (r < 0.01 * mx ? rName(i) : '')).filter(Boolean);
      if (trims.length) notes.push(`${trims.join(', ')} ${trims.length > 1 ? 'are' : 'is'} under 1 % of the largest resistor: in series ${trims.length > 1 ? 'they only trim' : 'it only trims'} R_eq.`);
    }
  }
  if (req < 0.1) notes.push('R_eq below 0.1 Ω: traces, solder joints and contacts add milliohms. Measure low-ohm networks with Kelvin (4-wire) connections.');
  notes.push('Parts from the same reel tend to err in the same direction, so the real spread is nearer the worst case than the RSS figure.');
  notes.push('Ideal resistors at DC: no temperature coefficient, voltage coefficient or leakage.');

  // ── per-part table
  const pTot = op.p.reduce((a, b) => a + b, 0);
  const rows = rs.map((r, i) => ({ name: rName(i) + (i === j ? (sv !== 'req' ? ' (solved)' : par ? ' (watched)' : '') : ''), r, tol: tol[i] * 100, v: driven ? op.v[i] : null, i: driven ? op.i[i] : null, p: driven ? op.p[i] : null, pShare: driven && pTot > 0 ? op.p[i] / pTot : null, cur: par ? shareOf(rs, i) : null, sens: sens[i], chip: driven ? (chips[i] ?? '') : '' }));
  const cols: TableSpec['columns'] = [
    { key: 'name', label: 'Part', align: 'left' },
    { key: 'r', label: 'R', unit: 'Ω' },
    { key: 'tol', label: 'Tol.', unit: '%' },
    ...(driven
      ? ([
          { key: 'v', label: 'V', unit: 'V' },
          { key: 'i', label: 'I', unit: 'A' },
          { key: 'p', label: 'P', unit: 'W' },
          { key: 'pShare', label: 'Share of P' },
        ] as TableSpec['columns'])
      : []),
    ...(par ? ([{ key: 'cur', label: 'Current share' }] as TableSpec['columns']) : []),
    { key: 'sens', label: 'Sensitivity' },
    ...(driven ? ([{ key: 'chip', label: 'Smallest chip', align: 'left' }] as TableSpec['columns']) : []),
  ];
  const t1: TableSpec = {
    id: 'parts',
    title: 'Parts',
    columns: cols,
    rows,
    display: rows.map((x) => ({ name: x.name, r: fR(x.r, 4), tol: `${+x.tol.toPrecision(3)} %`, v: x.v == null ? '' : fV(x.v), i: x.i == null ? '' : fI(x.i), p: x.p == null ? '' : fP(x.p), pShare: x.pShare == null ? '' : pct(x.pShare, 1), cur: x.cur == null ? '' : pct(x.cur, 2), sens: x.sens.toFixed(3), chip: x.chip })),
    note: `${par ? 'Parallel: every part sees the same voltage and the current divides in proportion to 1/R.' : 'Series: one current flows through every part and the voltage divides in proportion to R.'} Sensitivity: % change of R_eq per % change of the part.${driven ? ' Smallest chip: Vishay CRCW thick film with 2× power margin and its element voltage limit; blank = beyond a 2512 (use a leaded or power part).' : ''}`,
  };
  const tables = [t1, ...(table2 ? [table2] : [])];

  const report: CalcReport = { calc: ID, ok: true, solveFor: s.solveFor, results: R, graphs: [], tables, warnings, notes };
  report.summary = `${n} resistor${n > 1 ? 's' : ''} in ${s.conn}${driven ? ` · ${s.drive === 'i' ? fI(src, 3) : fV(src, 3)}${s.drive === 'vs' ? ` with R_s ${fR(s.rs, 3)}` : ''}` : ''}${sv !== 'req' ? ` · solving ${name} (${s.eseries})` : ''}`;
  report.details = { j, rs, op, share, wc, rss, sens, chips, sv };
  report.graphs = graphs(s, rs, j, sv, src);
  return report;
}

const logspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1)));
/** Branch colours: the swept one amber, the others avoid the target green and limit red */
const BRANCH = ['#1f4e5f', '#4f8a8b', '#6b5b95', '#9a8f7a', '#3d6e8f', '#7a6a4f', '#5a7d5a'];

function graphs(s: RnState, rs: number[], j: number, sv: Solve, src: number): GraphSpec[] {
  const par = s.conn === 'parallel';
  const name = rName(j);
  const rk = rs[j];
  const xs = logspace(Math.max(rk / 100, R_MIN), Math.min(rk * 100, R_MAX), 121);
  const at = (x: number) => rs.map((r, i) => (i === j ? x : r));
  const o = othersOf(s.conn, rs, j);
  const reqs = xs.map((x) => reqOf(s.conn, at(x)));
  const hl: GraphRef[] = [];
  if (Number.isFinite(o) && o > 0) hl.push({ value: o, label: par ? `others ∥ ${fR(o, 3)}` : `others Σ ${fR(o, 3)}`, color: '#9a8f7a', dash: [4, 3] });
  if (sv === 'rReq') hl.push({ value: s.req, label: `target ${fR(s.req, 3)}`, color: '#2f7d4f', dash: [3, 3] });
  // headroom so the asymptote is not on the frame edge
  const yMin = Math.min(...reqs);
  const yMax = Math.max(...reqs);
  const out: GraphSpec[] = [
    {
      id: 'req-vs-rk',
      title: `R_eq vs ${name}`,
      x: { label: name, unit: 'Ω', log: true },
      y: [{ id: 'r', label: 'Equivalent resistance', unit: 'Ω', log: true, min: par ? yMin / 1.5 : yMin / 2, max: par ? yMax * 2 : yMax * 1.5 }],
      series: [{ label: 'R_eq', x: xs, y: reqs, axis: 'r', width: 2.2 }],
      hlines: hl.map((h) => ({ ...h, axis: 'r' })),
      vlines: [{ value: rk, label: '' }],
      markers: [{ x: rk, y: reqOf(s.conn, rs), axis: 'r', label: `${name} ${fR(rk, 3)}` }],
    },
  ];
  if (par && rs.length > 1) {
    const driven = s.drive !== 'none';
    const series: GraphSeries[] = [];
    if (driven) {
      const ops = xs.map((x) => operate('parallel', at(x), s.drive, src, s.rs));
      rs.forEach((_, i) => series.push({ label: `I ${rName(i)}`, x: xs, y: ops.map((q) => q.i[i]), axis: 'i', color: i === j ? '#c47b17' : BRANCH[i % BRANCH.length], width: i === j ? 2.4 : 1.3 }));
    }
    series.push({ label: `share ${name}`, x: xs, y: xs.map((x) => shareOf(at(x), j) * 100), axis: 's', color: driven ? '#c47b17' : undefined, width: driven ? 1.2 : 2.2, dash: driven ? [5, 3] : undefined });
    const tl: GraphRef[] = [];
    if (sv === 'rShare') tl.push({ value: s.share, label: `target ${s.share.toFixed(1)} %`, axis: 's', color: '#2f7d4f', dash: [3, 3] });
    if (sv === 'rI' && driven) tl.push({ value: s.ik, label: `target ${fI(s.ik, 3)}`, axis: 'i', color: '#2f7d4f', dash: [3, 3] });
    const opNow = operate('parallel', rs, s.drive, src, s.rs);
    out.push({
      id: 'branches',
      title: driven ? `Branch currents vs ${name}` : `Share of ${name} vs ${name}`,
      x: { label: name, unit: 'Ω', log: true },
      y: [...(driven ? [{ id: 'i', label: 'Branch current', unit: 'A' }] : []), { id: 's', label: `Share in ${name}`, unit: '%', side: driven ? ('right' as const) : undefined, min: 0, max: 100 }],
      series,
      hlines: tl,
      vlines: [{ value: rk, label: '' }],
      markers: [driven ? { x: rk, y: opNow.i[j], axis: 'i', label: fI(opNow.i[j], 3) } : { x: rk, y: shareOf(rs, j) * 100, axis: 's', label: `${(shareOf(rs, j) * 100).toFixed(1)} %` }],
    });
  }
  // with a share or current target the branch graph is the one that shows it: put it first
  if ((sv === 'rShare' || sv === 'rI') && out.length > 1) out.unshift(out.splice(1, 1)[0]);
  // R_eq vs a common tolerance
  const tMax = Math.max(10, 2 * Math.max(...s.parts.map((p) => p.tol)));
  const ts = Array.from({ length: 51 }, (_, i) => (tMax * i) / 50);
  const req = reqOf(s.conn, rs);
  out.push({
    id: 'tolerance',
    title: 'R_eq spread vs tolerance',
    subtitle: 'all parts at the same tolerance',
    x: { label: 'Part tolerance', unit: '%' },
    y: [{ id: 'r', label: 'Equivalent resistance', unit: 'Ω' }],
    series: [
      { label: 'worst-case max', x: ts, y: ts.map((t) => worstCase(s.conn, rs, rs.map(() => t / 100)).hi), axis: 'r', color: '#8b1e1e', width: 1.6 },
      { label: 'RSS max', x: ts, y: ts.map((t) => req * (1 + rssSpread(s.conn, rs, rs.map(() => t / 100)))), axis: 'r', color: '#c47b17', width: 1.4, dash: [5, 3] },
      { label: 'nominal', x: ts, y: ts.map(() => req), axis: 'r', color: '#9a8f7a', width: 1.2 },
      { label: 'RSS min', x: ts, y: ts.map((t) => req * (1 - rssSpread(s.conn, rs, rs.map(() => t / 100)))), axis: 'r', color: '#c47b17', width: 1.4, dash: [5, 3] },
      { label: 'worst-case min', x: ts, y: ts.map((t) => worstCase(s.conn, rs, rs.map(() => t / 100)).lo), axis: 'r', color: '#8b1e1e', width: 1.6 },
    ],
    vlines: [{ value: Math.max(...s.parts.map((p) => p.tol)), label: `largest tol ${Math.max(...s.parts.map((p) => p.tol))} %` }],
  });
  return out;
}

function load(raw: unknown): RnState {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<RnState>;
  const s: RnState = { ...d, ...r };
  if (Array.isArray(r.parts)) {
    const seen = new Set<number>();
    s.parts = r.parts.slice(0, MAXN).map((p, i) => {
      let id = Number(p?.id);
      if (!Number.isFinite(id) || seen.has(id)) id = 1000 + i;
      seen.add(id);
      return { id, r: Number(p?.r), rUnit: p?.rUnit ?? 'kΩ', tol: p?.tol == null ? 1 : Number(p.tol) };
    });
  } else s.parts = d.parts;
  if (!['req', 'rReq', 'rShare', 'rI'].includes(s.solveFor)) s.solveFor = 'req';
  if (!s.parts.some((p) => p.id === s.k)) s.k = s.parts[0]?.id ?? 1;
  if (!E_SERIES[s.eseries]) s.eseries = 'E24';
  return s;
}

export const def: CalcDef<RnState> = {
  id: ID,
  version: '0.1.0',
  method:
    'Series R_eq = ΣR, parallel 1/R_eq = Σ1/R, current division I_k = V·G_k (Kirchhoff; Horowitz & Hill §1.2.2, Alexander & Sadiku §2.5–2.6), driven by an ideal V, an ideal I or V_s with R_s. One resistor solved in closed form for a target R_eq, current share or branch current, rounded to IEC 60063 values; worst-case and RSS tolerance of R_eq.',
  fields,
  defaults,
  load,
  // ◎ on a list item solves that resistor; the solve options say what the target is. The harness tries each option
  // from every state: share / branch-current targets on a series network or without a source fall back to the
  // analysis with a note (their ◎ buttons are hidden on the page), so round-trip flags from those are expected.
  solve: {
    default: 'req',
    analysis: 'req',
    options: [
      { key: 'req', label: 'Equivalent resistance (analysis)' },
      { key: 'rReq', label: 'One resistor for a target R_eq' },
      { key: 'rShare', label: 'One resistor for a target current share (parallel)' },
      { key: 'rI', label: 'One resistor for a target branch current (parallel)' },
    ],
  },
  controls: {
    k: (raw, st) => {
      // which resistor is solved / watched: its 0-based index in the list (or its id)
      const i = Number(raw);
      return Number.isInteger(i) && i >= 0 && i < st.parts.length ? st.parts[i].id : st.parts.some((p) => p.id === i) ? i : st.k;
    },
  },
  compute,
  sync: (s) => {
    if (!Array.isArray(s.parts) || !s.parts.length) return;
    // a removed solved resistor returns to analysis (the next one is watched)
    if (!s.parts.some((p) => p.id === s.k)) {
      s.k = s.parts[0].id;
      s.solveFor = 'req';
    }
    // duplicate ids (a copied item) would make two resistors green
    const seen = new Set<number>();
    for (const p of s.parts) {
      if (seen.has(p.id)) p.id = Math.max(...s.parts.map((q) => q.id)) + 1;
      seen.add(p.id);
    }
    if (s.conn === 'parallel' && s.parts.length === 1 && (s.solveFor === 'rShare' || (s.solveFor === 'rI' && s.drive === 'i'))) s.solveFor = 'req';
  },
  examples: [
    { id: 'default', label: '10 kΩ ∥ 4.7 kΩ across 5 V', state: defaults() },
    {
      id: 'steer-25',
      label: 'Steer 25 % of 20 mA into R₂ beside 1 k and 3.3 k (E24)',
      state: { ...defaults(), conn: 'parallel', drive: 'i', i: 0.02, iUnit: 'mA', parts: [{ id: 1, r: 1e3, rUnit: 'kΩ', tol: 1 }, { id: 2, r: 3e3, rUnit: 'kΩ', tol: 1 }, { id: 3, r: 3.3e3, rUnit: 'kΩ', tol: 1 }], solveFor: 'rShare', k: 2, share: 25, eseries: 'E24' },
    },
    {
      id: 'series-solve-req',
      label: 'Series: R₂ for 47 Ω with R₁ = 33 Ω at 20 mA (E24)',
      state: { ...defaults(), conn: 'series', drive: 'i', i: 0.02, iUnit: 'mA', parts: [{ id: 1, r: 33, rUnit: 'Ω', tol: 5 }, { id: 2, r: 14, rUnit: 'Ω', tol: 5 }], solveFor: 'rReq', k: 2, req: 47, reqUnit: 'Ω', eseries: 'E24' },
    },
    {
      id: 'series-hv',
      label: 'Series: four 1 MΩ across 1000 V (voltage rating)',
      state: { ...defaults(), conn: 'series', drive: 'v', v: 1000, parts: [1, 2, 3, 4].map((id) => ({ id, r: 1e6, rUnit: 'MΩ', tol: 1 })), solveFor: 'req', k: 1, reqUnit: 'MΩ', eseries: 'E24' },
    },
    {
      id: 'shunt',
      label: 'Ammeter shunt: 1 mA / 1 kΩ meter on a 1 A range (E96)',
      state: { ...defaults(), conn: 'parallel', drive: 'i', i: 1, iUnit: 'A', parts: [{ id: 1, r: 1e3, rUnit: 'kΩ', tol: 1 }, { id: 2, r: 1, rUnit: 'Ω', tol: 1 }], solveFor: 'rI', k: 2, ik: 0.999, ikUnit: 'A', eseries: 'E96' },
    },
    {
      id: 'i2c-pullups',
      label: 'Two 10 kΩ I²C pull-ups on one line: resistance only',
      state: { ...defaults(), conn: 'parallel', drive: 'none', parts: [{ id: 1, r: 10e3, rUnit: 'kΩ', tol: 5 }, { id: 2, r: 10e3, rUnit: 'kΩ', tol: 5 }], solveFor: 'req', k: 1, reqUnit: 'kΩ', eseries: 'E24' },
    },
    {
      id: 'compliance',
      label: '1 A into 1 kΩ ∥ 2 kΩ: compliance and power warnings',
      state: { ...defaults(), conn: 'parallel', drive: 'i', i: 1, iUnit: 'A', parts: [{ id: 1, r: 1e3, rUnit: 'kΩ', tol: 1 }, { id: 2, r: 2e3, rUnit: 'kΩ', tol: 1 }], solveFor: 'req', k: 1, reqUnit: 'kΩ', eseries: 'E24' },
    },
    {
      id: 'source-loading',
      label: '5 V source with 10 Ω: R₁ for 20 mA in a 220 Ω ∥ 470 Ω pair',
      state: { ...defaults(), conn: 'parallel', drive: 'vs', v: 5, rs: 10, rsUnit: 'Ω', parts: [{ id: 1, r: 220, rUnit: 'Ω', tol: 5 }, { id: 2, r: 470, rUnit: 'Ω', tol: 5 }], solveFor: 'rI', k: 1, ik: 0.02, ikUnit: 'mA', eseries: 'E24' },
    },
  ],
};
