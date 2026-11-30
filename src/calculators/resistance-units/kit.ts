/**
 * Shared kit for the linear unit-converter pages (resistance, capacitance, inductance, current, voltage, time,
 * and the other linear converters built on it). DOM-free except `scaleDiagram`, which only builds an SVG.
 *
 * A page lists its units with exact sizes and gets a complete CalcDef: every unit is a ◎ row with 12 digits
 * (the `angle-units` pattern: `given` names the row the user typed, every other row is computed), optional
 * reciprocal rows (conductance for resistance, frequency for period), range checks with plain-English
 * errors (style guide §5b), a log-log graph helper and a log-scale ruler diagram.
 *
 * Usage (see resistance-units/def.ts):
 *   const spec: ConverterSpec = { id, version, method, quantity: 'Resistance', symbol: 'R', base: 'Ω', units: [...],
 *     sections: [...], range: { lo, hi }, defaults: { given: 'kohm', value: 4.7 }, examples: [...], ticks: [...] };
 *   export const def = makeConverterDef(spec);
 *   index.ts: diagram: { title: 'Diagram', draw: (s, r) => scaleDiagram(spec, s, r) }
 *
 * Unit sizes are written as mantissa × 10^exponent (`m`, `e`) so that SI prefixes convert by an exact
 * power of ten: x·10^k is computed as x·10^k for k ≥ 0 and x / 10^−k for k < 0, both correctly rounded,
 * so 4.7 kΩ → 4 700 000 000 µΩ has no 4 699 999 999.999 999 noise.
 */

import type { CalcDef, CalcReport, GraphSpec, ResultItem } from '@/core/calc/types';
import { InputError, emptyReport, errorReport } from '@/core/calc/types';
import type { FieldSpec, NumberField } from '@/core/form/form';
import { Schematic } from '@/core/schematic/schematic';

/** Speed of light in vacuum, m/s (exact, SI Brochure 9th ed. Table 1). The CGS-ESU unit sizes follow from it. */
export const C0 = 299_792_458;
/** c in cm/s as a number (2.997 924 58 × 10¹⁰), for the ESU ↔ SI ratios (statampere = 10/c_cgs A, statvolt = c_cgs·10⁻⁸ V …). */
export const C_CGS = C0 * 100;

export interface ConvUnit {
  /** State key, result key and the API name of the row (e.g. 'kohm') */
  key: string;
  /** Unit symbol shown after the box ('kΩ') */
  sym: string;
  /** Row label ('Kilohms'), under about 22 characters */
  name: string;
  /** Size of one of this unit in the SI unit of its dimension: m × 10^e (default e = 0) */
  m: number;
  e?: number;
  /** Help text: the definition and its source */
  help: string;
  /** 'main' (the page's quantity) or 'recip' (its reciprocal: conductance, frequency). Default 'main'. */
  dim?: 'main' | 'recip';
  /** Field symbol; default `${symbol}_${sym}` for main rows and `${recipSymbol}_${sym}` for reciprocal rows */
  symbol?: string;
  /** Short note shown under the result ('exact', 'from c', '= 1 S') */
  note?: string;
}

export interface ConvSection {
  title: string;
  /** Unit keys in display order */
  units: string[];
  /** Rare section note (style guide §4): only a convention spanning the whole section */
  note?: string;
}

export interface ConvExample {
  id: string;
  label: string;
  given: string;
  value: number;
}

export interface ConverterSpec {
  id: string;
  version: string;
  method: string;
  /** Quantity name with a capital ('Resistance') */
  quantity: string;
  /** Equation symbol of the quantity ('R') */
  symbol: string;
  /** SI unit symbol of the main dimension ('Ω') */
  base: string;
  /** Reciprocal quantity, when the page has reciprocal rows */
  recip?: { quantity: string; symbol: string; base: string };
  units: ConvUnit[];
  sections: ConvSection[];
  /**
   * Accepted magnitudes in the main SI unit: hi is the largest |value|; lo (pages with reciprocal rows) the
   * smallest non-zero |value|, so the reciprocal stays within 1/hi … 1/lo. Exactly 0 is always accepted.
   */
  range: { lo?: number; hi: number };
  /** Negative values allowed (voltage, current); otherwise the rows take magnitudes from 0 */
  negative?: boolean;
  /** limitNote for the rows (why the limits exist) */
  limitNote: string;
  defaults: { given: string; value: number };
  examples: ConvExample[];
  /** Unit keys shown as big result cards after the automatic SI cards (may be empty) */
  primary: string[];
  /** Two unit keys that take over the input when the input row's own ◎ is clicked (the first, or the second if it is that row) */
  handover: [string, string];
  /** Display of the SI cards (key 'siValue' or 'siRecip'); default: 12 digits with the best SI prefix */
  cardText?: (v: number, key: 'siValue' | 'siRecip' | string) => string;
  /** Unit keys for the summary line (default: the SI cards) */
  summary?: string[];
  /** Ruler ticks for the diagram: [SI value, label] on the main scale and the reciprocal scale */
  ticks: [number, string][];
  recipTicks?: [number, string][];
  /** Ruler span in decades of the main SI unit */
  scale: [number, number];
  /** Part drawn at the top-left of the diagram */
  part?: 'resistor' | 'capacitor' | 'inductor' | 'current' | 'voltage' | 'wave' | 'none';
  /** Unit keys listed in the diagram readout (up to 6) */
  readout: string[];
  /** Page-specific extras computed from the value in SI (main dimension; recip = 1/main or null) */
  extra?: (main: number | null, recip: number | null, s: ConvState) => { results?: ResultItem[]; graphs?: GraphSpec[]; warnings?: string[]; notes?: string[]; details?: Record<string, unknown> };
}

export type ConvState = { given: string } & Record<string, number | string>;

// ── number helpers ───────────────────────────────────────────────────────────

/** x · 10^k, correctly rounded for integer k (10^k is exact in binary64 up to k = 22). */
export function pow10(x: number, k: number): number {
  if (k === 0) return x;
  if (Math.abs(k) <= 22) return k > 0 ? x * 10 ** k : x / 10 ** -k;
  return k > 0 ? x * 10 ** 22 * 10 ** (k - 22) : x / 10 ** 22 / 10 ** (-k - 22);
}

/** Size of a unit in its SI unit, as a plain number. */
export const sizeOf = (u: ConvUnit) => pow10(u.m, u.e ?? 0);

/** Convert x from unit a to unit b (same dimension: one ratio; across dimensions: the reciprocal). */
export function convertUnit(x: number, a: ConvUnit, b: ConvUnit): number {
  if (a === b) return x;
  const da = a.dim ?? 'main';
  const db = b.dim ?? 'main';
  if (da === db) return pow10(x * (a.m / b.m), (a.e ?? 0) - (b.e ?? 0));
  // value_b = 1 / (value_SI(a) · size(b)) = 1 / (x · size(a) · size(b))
  return 1 / pow10(x * a.m * b.m, (a.e ?? 0) + (b.e ?? 0));
}

/** Plain number with up to `digits` significant digits, a typographic minus, e-notation outside 1e-5 … 1e10. */
export function fmtNum(v: number, digits = 12): string {
  if (v === 0 || Object.is(v, -0)) return '0';
  const a = Math.abs(v);
  const s = a < 1e-5 || a >= 1e10 ? v.toExponential(digits - 1).replace(/\.?0+e/, 'e').replace('e+', 'e') : String(Number(v.toPrecision(digits)));
  return s.replace(/-/g, '−');
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

/**
 * Value with its unit for messages: plain digits from 0.001 to 999 999, else “2.5 × 10⁹” (or “10⁹” for a mantissa of 1),
 * 6 significant digits. Works for any unit symbol (no SI prefix is added, so “lbf·ft” never becomes “klbf·ft”).
 */
export function withUnit(v: number, sym: string, digits = 6): string {
  const a = Math.abs(v);
  let t: string;
  if (v === 0 || (a >= 1e-3 && a < 1e6)) t = fmtNum(v, digits);
  else {
    let e = Math.floor(Math.log10(a));
    let m = Number((a / 10 ** e).toPrecision(digits));
    if (m >= 10) {
      m /= 10;
      e += 1;
    }
    const pow = `10${String(e).replace(/./g, (c) => SUP[c])}`;
    t = `${v < 0 ? '−' : ''}${m === 1 ? pow : `${fmtNum(m, digits)} × ${pow}`}`;
  }
  return `${t}${/^[°′″%]/.test(sym) || !sym ? '' : ' '}${sym}`;
}

/** "4.7 kΩ"-style text with the unit symbol (no space before °, ′, ″, %). */
export const withSym = (v: number, sym: string, digits = 12) => `${fmtNum(v, digits)}${/^[°′″%]/.test(sym) ? '' : ' '}${sym}`;

// ── the CalcDef ──────────────────────────────────────────────────────────────

export function unitOf(spec: ConverterSpec, key: string): ConvUnit | undefined {
  return spec.units.find((u) => u.key === key);
}

/** The value in SI of the main dimension and of the reciprocal (null where infinite), from the given row. */
export function siValues(spec: ConverterSpec, s: ConvState): { main: number | null; recip: number | null; given: ConvUnit; x: number } {
  const given = unitOf(spec, s.given);
  if (!given) throw new InputError(`Unknown input unit "${String(s.given)}".`, [`Type the ${spec.quantity.toLowerCase()} into the row of the unit you have; the other rows are then calculated.`]);
  const x = s[given.key];
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new InputError(`${given.name} is not a number.`, [`${given.name} needs a finite number, such as 4.7, 0.25 or 2e-3.`]);
  const si = x * sizeOf(given);
  const isRecip = (given.dim ?? 'main') === 'recip';
  if (isRecip) return { main: x === 0 ? null : 1 / si, recip: si, given, x };
  return { main: si, recip: spec.recip ? (x === 0 ? null : 1 / si) : null, given, x };
}

/** Limits of a row in its own unit. */
function rowLimits(spec: ConverterSpec, u: ConvUnit): { min: number; max: number } {
  const recip = (u.dim ?? 'main') === 'recip';
  // 1/lo rounded to 15 digits so that 1/1e-12 is 1e12, then divided by the unit size as mantissa and power of ten
  const hiSI = recip ? Number((1 / (spec.range.lo ?? spec.range.hi)).toPrecision(15)) : spec.range.hi;
  const max = pow10(hiSI / u.m, -(u.e ?? 0));
  return { min: spec.negative ? -max : 0, max };
}

function fieldsOf(spec: ConverterSpec): FieldSpec[] {
  const field = (u: ConvUnit): NumberField => {
    const { min, max } = rowLimits(spec, u);
    const recip = (u.dim ?? 'main') === 'recip';
    return {
      kind: 'number',
      key: u.key,
      symbol: u.symbol ?? `${recip ? spec.recip!.symbol : spec.symbol}_${u.sym}`,
      label: u.name,
      suffix: u.sym,
      min,
      max,
      limitNote: spec.limitNote,
      help: u.help,
      solvable: true,
      // the computed rows are the answer of a converter: 12 significant digits
      digits: 12,
      solvedWhen: (_s, root) => root.given !== u.key,
      // clicking the input's own ◎ hands the input over to handover[0] (or handover[1], if it is this row)
      onSolve: (_s, root) => (root.given = spec.handover[0] === u.key ? spec.handover[1] : spec.handover[0]),
      onUnsolve: (_s, root) => (root.given = u.key),
    };
  };
  return spec.sections.map((sec) => ({
    kind: 'section' as const,
    title: sec.title,
    ...(sec.note ? { note: sec.note } : {}),
    fields: sec.units.map((k) => {
      const u = unitOf(spec, k);
      if (!u) throw new Error(`kit: section ${sec.title} lists unknown unit ${k}`);
      return field(u);
    }),
  }));
}

export function convStateFor(spec: ConverterSpec, given: string, value: number): ConvState {
  const g = unitOf(spec, given)!;
  const s: ConvState = { given };
  for (const u of spec.units) {
    if (u === g) s[u.key] = value;
    else {
      const v = value === 0 && (u.dim ?? 'main') !== (g.dim ?? 'main') ? 0 : convertUnit(value, g, u);
      s[u.key] = Number.isFinite(v) ? v : 0;
    }
  }
  return s;
}

export function computeConverter(spec: ConverterSpec, s: ConvState): CalcReport {
  try {
    return run(spec, s);
  } catch (e) {
    return errorReport(spec.id, e);
  }
}

function run(spec: ConverterSpec, s: ConvState): CalcReport {
  const { main, recip, given, x } = siValues(spec, s);
  const lim = rowLimits(spec, given);
  const q = (u: ConvUnit) => ((u.dim ?? 'main') === 'recip' ? spec.recip!.quantity : spec.quantity);
  const qty = q(given);
  const inU = (v: number) => withUnit(v, given.sym);
  if (x < 0 && !spec.negative)
    throw new InputError(`${qty} cannot be negative (${inU(x)}).`, [
      spec.limitNote,
      'A minus sign usually stands for a direction or a sign convention; the conversion factor is the same for the size.',
      `To fix it, type the size without the sign (${inU(-x)}).`,
    ]);
  if (x < lim.min || x > lim.max) {
    const both = spec.negative ? ' either way' : '';
    const baseU = (given.dim ?? 'main') === 'recip' ? spec.recip!.base : spec.base;
    const what = spec.negative ? 'is beyond the largest size' : 'is more than the largest value';
    throw new InputError(`${qty} (${inU(x)}) ${what} this page converts (${inU(lim.max)}${both}).`, [
      spec.limitNote,
      `A value this large is usually an extra exponent or zeros, or a value typed into the wrong row${given.sym === baseU ? '' : `: ${inU(x)} is ${withUnit(x * sizeOf(given), baseU)}`}.`,
      `To fix it, check the exponent and the row; the largest value in ${given.name} is ${inU(lim.max)}${both}.`,
    ]);
  }
  // A tiny non-zero value whose reciprocal would leave the reciprocal rows' range (pages with reciprocal rows).
  if (spec.recip && spec.range.lo && x !== 0) {
    const rg = spec.recip;
    const isRecip = (given.dim ?? 'main') === 'recip';
    const siAbs = Math.abs(x * sizeOf(given));
    const loSI = isRecip ? 1 / spec.range.hi : spec.range.lo;
    if (siAbs < loSI * (1 - 1e-12)) {
      const [qq, oq] = isRecip ? [rg.quantity, spec.quantity] : [spec.quantity, rg.quantity];
      const minIn = loSI / sizeOf(given);
      throw new InputError(`The ${qq.toLowerCase()} (${inU(x)}) is below the smallest non-zero ${qq.toLowerCase()} this page converts (${inU(minIn)}).`, [
        `${spec.quantity} and ${rg.quantity.toLowerCase()} are reciprocals, so a tiny ${qq.toLowerCase()} is a huge ${oq.toLowerCase()}. The page stops where the ${oq.toLowerCase()} would leave its own range; values this small are almost always a typing slip or the wrong row.`,
        `Enter exactly 0 for the limiting case (the ${oq.toLowerCase()} is then infinite), or check the unit of the row you typed into.`,
      ]);
    }
  }

  const report: CalcReport = { ...emptyReport(spec.id) };
  // same dimension as the input: one exact ratio from the typed value; other dimension: its reciprocal
  const valueIn = (u: ConvUnit): number | null => {
    if (u === given) return x;
    const si = (u.dim ?? 'main') === 'recip' ? recip : main;
    return si === null ? null : convertUnit(x, given, u);
  };
  const vals: Record<string, number | null> = {};
  for (const u of spec.units) vals[u.key] = valueIn(u);
  const infText = (u: ConvUnit) => `∞ ${u.sym}`;
  const item = (u: ConvUnit, extra: Partial<ResultItem> = {}): ResultItem => {
    const v = vals[u.key];
    return {
      key: u.key,
      label: u.name,
      value: v,
      unit: u.sym,
      display: v === null ? infText(u) : withSym(v, u.sym),
      solved: u !== given,
      note: u === given ? 'input' : u.note,
      ...extra,
    };
  };
  // headline: the quantity (and its reciprocal) in the most readable SI prefix, then the page's primary rows
  const card = (key: string, label: string, symbol: string, v: number | null, unit: string): ResultItem => ({
    key,
    label,
    symbol,
    value: v,
    unit,
    display: v === null ? `∞ ${unit}` : (spec.cardText?.(v, key) ?? siText(v, unit, 12)),
    primary: true,
    note: v === null ? 'infinite' : 'best SI prefix',
  });
  const cards = [card('siValue', spec.quantity, spec.symbol, main, spec.base)];
  if (spec.recip) cards.push(card('siRecip', spec.recip.quantity, spec.recip.symbol, recip, spec.recip.base));
  const primary = spec.primary.map((k) => unitOf(spec, k)!).map((u) => item(u, { primary: true, symbol: (u.dim ?? 'main') === 'recip' ? spec.recip!.symbol : spec.symbol }));
  const rest = spec.sections.flatMap((sec) => sec.units.filter((k) => !spec.primary.includes(k)).map((k) => item(unitOf(spec, k)!, { group: sec.title })));
  report.results = [...cards, ...primary, ...rest];
  const ex = spec.extra?.(main, recip, s);
  if (ex?.results) report.results.push(...ex.results);
  report.graphs = ex?.graphs ?? [];
  report.warnings.push(...(ex?.warnings ?? []));
  report.notes.push(...(ex?.notes ?? []));
  if (spec.recip && x === 0)
    report.notes.push(`A ${((given.dim ?? 'main') === 'recip' ? spec.recip.quantity : spec.quantity).toLowerCase()} of exactly 0 has an infinite reciprocal, shown as ∞ (the boxes show —).`);
  report.summary = `${(spec.summary ?? []).length === 0 ? cards.map((c) => c.display).join(' = ') : spec.summary!.map((k) => unitOf(spec, k)!).map((u) => (vals[u.key] === null ? infText(u) : withSym(vals[u.key]!, u.sym, 10))).join(' = ')} · input in ${given.name}`; // the row label as written (energy-units rewrites this “input in …” tail)
  report.details = { main, recip, values: vals, ...(ex?.details ?? {}) };
  return report;
}

export function makeConverterDef(spec: ConverterSpec): CalcDef<ConvState> {
  const keys = spec.units.map((u) => u.key);
  const defaults = () => convStateFor(spec, spec.defaults.given, spec.defaults.value);
  return {
    id: spec.id,
    version: spec.version,
    method: spec.method,
    fields: fieldsOf(spec),
    defaults,
    load: (raw) => {
      const d = defaults();
      if (!raw || typeof raw !== 'object') return d;
      const s = { ...d, ...(raw as object) } as ConvState;
      if (!keys.includes(s.given)) s.given = d.given;
      for (const k of keys) if (typeof s[k] !== 'number' || !Number.isFinite(s[k] as number)) s[k] = d[k];
      return s;
    },
    compute: (s) => computeConverter(spec, s),
    controls: {
      given: (raw) => {
        if (!keys.includes(raw as string)) throw new Error(`given must be one of ${keys.join(', ')}`);
        return raw;
      },
    },
    // every example sets the input row and its value; the other rows are computed from it
    examples: spec.examples.map((e) => ({ id: e.id, label: e.label, state: e.id === 'default' ? defaults() : { given: e.given, [e.given]: e.value } })),
  };
}

// ── graph helper ─────────────────────────────────────────────────────────────

export interface LogCurve {
  label: string;
  f: (x: number) => number;
  color?: string;
  dash?: number[];
}

/** Log-log (or log-x) graph of one or more curves, with an optional marked point. */
export function logGraph(o: {
  id: string;
  title: string;
  x: { label: string; unit: string; from: number; to: number };
  y: { label: string; unit: string; log?: boolean };
  curves: LogCurve[];
  point?: { x: number; y: number; label: string };
  vline?: { value: number; label: string };
  n?: number;
}): GraphSpec {
  const n = o.n ?? 121;
  const l0 = Math.log10(o.x.from);
  const l1 = Math.log10(o.x.to);
  const xs = Array.from({ length: n }, (_, i) => 10 ** (l0 + ((l1 - l0) * i) / (n - 1)));
  const palette = ['#1f4e5f', '#c47b17', '#4f8a8b', '#6b5b95'];
  return {
    id: o.id,
    title: o.title,
    x: { label: o.x.label, unit: o.x.unit, log: true },
    y: [{ id: 'y', label: o.y.label, unit: o.y.unit, log: o.y.log ?? true }],
    series: o.curves.map((c, i) => ({ label: c.label, x: xs, y: xs.map(c.f), axis: 'y', color: c.color ?? palette[i % palette.length], width: 2, ...(c.dash ? { dash: c.dash } : {}) })),
    markers: o.point && Number.isFinite(o.point.x) && Number.isFinite(o.point.y) && o.point.x > 0 ? [{ x: o.point.x, y: o.point.y, axis: 'y', label: o.point.label, color: '#2f7d4f' }] : [],
    vlines: o.vline && o.vline.value > 0 && Number.isFinite(o.vline.value) ? [{ value: o.vline.value, label: o.vline.label, color: '#4f8a8b' }] : [],
    xRange: [o.x.from, o.x.to],
  };
}

/** Decade span [from, to] around v (SI), clamped to [lo, hi]: `below`/`above` decades either side. */
export function spanAround(v: number | null, below: number, above: number, lo: number, hi: number, fallback: number): [number, number] {
  const c = v && v > 0 ? Math.log10(v) : Math.log10(fallback);
  let a = Math.floor(c) - below;
  let b = Math.ceil(c) + above;
  a = Math.max(a, Math.log10(lo));
  b = Math.min(b, Math.log10(hi));
  if (b <= a) b = a + 1;
  return [10 ** a, 10 ** b];
}

// ── diagram ──────────────────────────────────────────────────────────────────

/**
 * The value on a log-scale ruler (SI prefixes marked), with the reciprocal quantity on a second ruler
 * whose decades run the other way so that both markers share one x position, a part symbol, and a readout.
 */
export function scaleDiagram(spec: ConverterSpec, s: ConvState, r: CalcReport): SVGSVGElement | null {
  let main: number | null;
  let recip: number | null;
  let given: ConvUnit;
  try {
    ({ main, recip, given } = siValues(spec, s));
  } catch {
    return null;
  }
  const W = 440;
  const H = spec.recip ? 262 : 206;
  const sch = new Schematic(W, H);
  const L = 26;
  const R = W - 26;
  const [d0, d1] = spec.scale;
  const xOf = (v: number) => L + ((Math.log10(v) - d0) / (d1 - d0)) * (R - L);
  const tone = (u: ConvUnit) => (u === given ? 'sch-label' : 'sch-value solved');

  // part symbol with the value in the most readable SI prefix
  const prefixed = main === null ? '∞' : siText(main, spec.base);
  const lbl = { label: spec.symbol, value: prefixed };
  const py = 66;
  switch (spec.part ?? 'none') {
    case 'resistor':
      sch.resistor([30, py], [150, py], lbl);
      break;
    case 'capacitor':
      sch.capacitor([30, py], [150, py], lbl);
      break;
    case 'inductor':
      sch.inductor([30, py], [150, py], lbl);
      break;
    case 'current':
      sch.wire([[30, py], [150, py]]);
      sch.arrow([70, py], [112, py], { tone: 'solved' });
      sch.text(90, py - 14, spec.symbol, 'sch-label');
      sch.text(90, py + 22, prefixed, 'sch-value');
      sch.dot(30, py);
      sch.dot(150, py);
      break;
    case 'voltage': {
      // a neutral voltage marker (two terminals, + and −, an arrow): the value may be dc, rms or peak
      sch.dot(70, 32);
      sch.dot(70, 100);
      sch.wire([[40, 32], [70, 32]]);
      sch.wire([[40, 100], [70, 100]]);
      sch.text(34, 37, '+', 'sch-label', 'end');
      sch.text(34, 105, '−', 'sch-label', 'end');
      sch.arrow([96, 94], [96, 38], { tone: 'solved' });
      sch.text(108, py - 4, spec.symbol, 'sch-label', 'start');
      sch.text(108, py + 12, prefixed, 'sch-value', 'start');
      break;
    }
    case 'wave': {
      // two periods of a square wave with the period dimensioned under it
      const x0 = 34;
      const w = 54;
      const hi = py - 28;
      const lo = py + 6;
      const pts: [number, number][] = [[x0 - 8, lo]];
      for (let k = 0; k < 2; k++) pts.push([x0 + k * w, lo], [x0 + k * w, hi], [x0 + k * w + w / 2, hi], [x0 + k * w + w / 2, lo]);
      pts.push([x0 + 2 * w + 8, lo]);
      sch.wire(pts, 'solved');
      sch.dim([x0, lo + 14], [x0 + w, lo + 14], '', { off: 0 });
      sch.text(x0 + w / 2, lo + 30, `${spec.symbol} = ${prefixed}`, 'sch-value', 'middle');
      break;
    }
    default:
      sch.text(90, py - 6, spec.symbol, 'sch-label');
      sch.text(90, py + 12, prefixed, 'sch-value');
  }

  // readout
  let y = 26;
  for (const k of spec.readout.slice(0, 6)) {
    const u = unitOf(spec, k)!;
    const v = (r.ok ? (r.results.find((x) => x.key === k)?.value as number | null) : undefined) ?? null;
    const txt = r.ok ? (v === null ? `∞ ${u.sym}` : withSym(v, u.sym, 8)) : '—';
    sch.text(206, y, `${(u.dim ?? 'main') === 'recip' ? spec.recip!.symbol : spec.symbol} = ${txt}`, tone(u), 'start');
    y += 17;
  }

  const ruler = (yr: number, ticks: [number, string][], caption: string, pos: (v: number) => number) => {
    sch.wire([[L, yr], [R, yr]]);
    for (let d = d0; d <= d1; d++) {
      const xx = L + ((d - d0) / (d1 - d0)) * (R - L);
      sch.wire([[xx, yr - 3], [xx, yr + 3]], 'muted');
    }
    for (const [v, t] of ticks) {
      const xx = pos(v);
      if (xx < L - 0.5 || xx > R + 0.5) continue;
      sch.wire([[xx, yr - 7], [xx, yr + 7]]);
      sch.text(xx, yr + 20, t, 'sch-hint');
    }
    sch.text(L - 4, yr - 30, caption, 'sch-hint', 'start');
  };
  const marker = (v: number | null, yr: number, sym: string) => {
    if (v === null || v === 0) {
      sch.text(R + 4, yr - 30, v === null ? `${sym} = ∞, off the scale` : `${sym} = 0, off the log scale`, 'sch-hint hl', 'end');
      return null;
    }
    const a = Math.abs(v);
    let xx = xOf(a);
    const off = xx < L || xx > R;
    xx = Math.min(R, Math.max(L, xx));
    sch.arrow([xx, yr - 22], [xx, yr - 2], { tone: off ? 'hl' : 'solved' });
    if (off) sch.text(xx < W / 2 ? xx + 6 : xx - 6, yr - 12, a < 10 ** d0 ? '◂ below the scale' : 'above the scale ▸', 'sch-hint hl', xx < W / 2 ? 'start' : 'end');
    return xx;
  };
  const y1 = 150;
  ruler(y1, spec.ticks, `${spec.quantity}${spec.negative ? ' (magnitude)' : ''}, log scale`, (v) => xOf(v));
  const xm = marker(main, y1, spec.symbol);
  if (spec.recip && spec.recipTicks) {
    const y2 = 214;
    // reciprocal decades run right to left: 1/v sits at the same x as v
    ruler(y2, spec.recipTicks, `${spec.recip.quantity} = 1/${spec.symbol}`, (g) => xOf(1 / g));
    const xr = marker(recip === null ? null : 1 / recip, y2, spec.recip.symbol);
    if (xm !== null && xr !== null) sch.shape('line', { x1: xm, y1: y1 + 26, x2: xr, y2: y2 - 24, class: 'sch-dim', 'stroke-dasharray': '3 3' }, 'back');
  }
  if (!r.ok) sch.text(206, 26 + 17 * Math.min(6, spec.readout.length) + 4, 'input error: see Results', 'sch-hint hl', 'start');
  return sch.svg();
}

const PFX: [number, string][] = [
  [1e15, 'P'],
  [1e12, 'T'],
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
  [1e-15, 'f'],
];

/** 6-digit engineering text with an SI prefix (P … f), e-notation outside it. */
export function siText(v: number, unit: string, digits = 6): string {
  if (v === 0) return `0 ${unit}`;
  const a = Math.abs(v);
  if (a >= 1e18 || a < 1e-15 * 0.9995) return `${fmtNum(v, digits)} ${unit}`;
  for (const [k, p] of PFX) if (a >= k * 0.9995) return `${fmtNum(v / k, digits)} ${p}${unit}`;
  return `${fmtNum(v, digits)} ${unit}`;
}
