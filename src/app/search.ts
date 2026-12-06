/**
 * Calculator search (the Find box). Ranks every calculator for a query in four steps:
 *
 * 1. Normalise and split the query: lower case, accents and subscripts folded (Z₀ → z0, Ω → ohm),
 *    apostrophes dropped (ohm's → ohms), filler words removed.
 * 2. Match each query word against the words of each calculator. A match is exact, the same word
 *    family (resistor / resistance), a word that means the same in electronics (gap / spacing /
 *    clearance; cap / capacitor), the query's words run together (wave guide → waveguide), an
 *    unfinished word (resi…), a part of a longer word (guide → waveguide) or a small typo (resitor).
 * 3. Score: the best field per word (title > tab label > strong keywords > weak keywords and
 *    category > blurb > the words on the calculator's own page), weighted by how rare the word is,
 *    plus bonuses for matching a whole title or keyword phrase and for covering the whole title.
 *    Words that match nothing scale the score down instead of removing the calculator.
 * 4. Adjust by popularity (search-data.ts: how often engineers need the calculator) and, a little, by
 *    the user's own recent calculators. Only matches far below the best are dropped, so a search
 *    usually lists many calculators, the likely ones first; a narrow one is followed by the rest of
 *    its best matches' categories.
 *
 * The engine is pure (searchDocs) so tests can drive it; searchCalcs runs it over the registry.
 * The page words (search-terms.ts, generated) load on demand: loadPageTerms().
 * Tuning lives in W, Q and the constants below; tests/search.test.ts holds the queries it must get right.
 */

import { ALL_CALCS, type CalcEntry, type Category } from './registry';
import { SEARCH } from './search-data';

export interface SearchDoc {
  id: string;
  title: string;
  tab?: string;
  blurb: string;
  category: string;
  /** Other names: words that mean this calculator */
  strong: string[];
  /** Related words: what it is used for */
  weak: string[];
  /** Words from the calculator's own page: input and result labels, options, examples */
  page?: string;
  /** 1 (niche or trivial) … 5 (everyday) */
  pop: number;
  /** A page kept beside the calculator that replaced it (title ends "(old)"): ranked below every new page */
  old?: boolean;
}

export interface SearchHit {
  id: string;
  score: number;
  /** Character ranges of the title to highlight */
  marks: [number, number][];
}

/** Field weights: a match in the title counts most, a word somewhere on the page least. */
const W = { title: 10, tab: 9, strong: 9, weak: 5, category: 5, blurb: 3, page: 2.2 } as const;
type Field = keyof typeof W;
const FIELDS: Field[] = ['title', 'tab', 'strong', 'weak', 'category', 'blurb', 'page'];

/** Match quality of one query word against one indexed word. */
const Q = { exact: 1, family: 0.88, joined: 0.95, synonym: 0.75, prefix: 0.55, infix: 0.42, typo: 0.5, typo2: 0.35, typoPrefix: 0.4 } as const;

/** Bonus when the whole query is the title, a tab label or one keyword phrase; when it starts one. */
const WHOLE_BONUS = 3;
const PHRASE_BONUS = 2;
/** A word matched in a keyword phrase counts this share, rising to 1 as the query covers the phrase */
const KEY_PART = 0.6;
/** Up to this much for matching every word of the title */
const TITLE_COVER_BONUS = 1.5;
/** Popularity factor: POP_BASE + POP_STEP × pop (pop 1 → 0.86, pop 5 → 1.30) */
const POP_BASE = 0.75;
const POP_STEP = 0.11;
/** Score factor for a page marked "(old)" */
const OLD_FACTOR = 0.3;
/** The newest recent calculator gets up to this much extra */
const RECENT_BOOST = 0.12;
/** Hits below this share of the best score are dropped (only stray matches) */
const CUTOFF = 0.06;
/** Fewer matches than this are followed by the rest of their categories */
const MIN_RESULTS = 20;

const STOP = new Set(['a', 'an', 'the', 'of', 'for', 'to', 'and', 'in', 'on', 'with', 'by', 'from', 'my', 'how', 'what', 'is', 'calc', 'calculator', 'calculators', 'calculation', 'calculate', 'tool', 'find']);

/** Category-name words that say nothing ("PCB Design" is found by "pcb", not by "design"). */
const CATEGORY_FILLER = new Set(['design', 'electronics', 'interface', 'processing', 'control']);

/**
 * Words that mean the same thing in electronics, both ways: a query for one also finds the others
 * (a little below a direct match). Plural and -ance/-ive forms come from the stemmer, not from here.
 */
const SYNONYMS: string[][] = [
  ['gap', 'spacing', 'clearance', 'separation', 'creepage', 'pitch'],
  ['cap', 'caps', 'capacitor', 'capacitance', 'condenser'],
  ['res', 'resistor', 'resistance', 'ohm', 'ohms'],
  ['ind', 'inductor', 'inductance', 'coil', 'choke', 'henry'],
  ['xfmr', 'xformer', 'trafo', 'transformer'],
  ['charge', 'charging', 'discharge', 'discharging', 'charged', 'discharged'],
  ['delay', 'latency', 'propagation'],
  ['time', 'duration', 'period', 'timing'],
  ['heat', 'thermal', 'temperature', 'temp', 'hot', 'dissipation'],
  ['cooling', 'cool', 'fan', 'airflow', 'heatsink'],
  ['wire', 'cable', 'conductor', 'lead', 'cord', 'awg'],
  ['trace', 'track', 'copper'],
  ['pcb', 'board', 'circuitboard', 'pwb'],
  ['hole', 'drill', 'via', 'barrel'],
  ['pad', 'land', 'footprint'],
  ['layer', 'stackup', 'layers'],
  ['amp', 'amplifier', 'preamp'],
  ['opamp', 'operational'],
  ['freq', 'frequency', 'hz', 'hertz'],
  ['wavelength', 'lambda'],
  ['speed', 'rpm', 'velocity'],
  ['current', 'amps', 'ampere', 'amperage', 'ampacity'],
  ['voltage', 'volts', 'volt', 'potential', 'emf'],
  ['power', 'watts', 'watt', 'wattage'],
  ['energy', 'joule', 'joules', 'wh', 'kwh'],
  ['battery', 'batteries', 'cell', 'pack', 'accumulator', 'lipo', 'liion'],
  ['loss', 'attenuation', 'insertion'],
  ['noise', 'hiss', 'snr'],
  ['impedance', 'z0', 'zo', 'characteristic'],
  ['match', 'matching'],
  ['filter', 'lpf', 'hpf', 'bpf', 'notch', 'lowpass', 'highpass', 'bandpass'],
  ['oscillator', 'osc', 'clock', 'crystal', 'xtal', 'resonator', 'clk'],
  ['transistor', 'bjt', 'fet', 'mosfet'],
  ['diode', 'rectifier'],
  ['led', 'leds', 'light'],
  ['regulator', 'reg', 'ldo'],
  ['converter', 'dcdc', 'smps', 'switcher', 'switching'],
  ['buck', 'stepdown'],
  ['boost', 'stepup'],
  ['antenna', 'aerial', 'ant'],
  ['ground', 'gnd', 'earth'],
  ['shield', 'shielding', 'screen', 'enclosure'],
  ['emi', 'emc', 'interference', 'emission', 'emissions'],
  ['esd', 'static', 'surge', 'tvs', 'transient'],
  ['magnet', 'magnetic', 'flux', 'gauss', 'tesla'],
  ['motor', 'actuator'],
  ['sensor', 'transducer', 'probe'],
  ['adc', 'digitizer', 'sampling'],
  ['bits', 'bit', 'resolution', 'enob'],
  ['bandwidth', 'bw'],
  ['db', 'decibel', 'decibels', 'dbm'],
  ['size', 'sizing', 'dimension', 'dimensions'],
  ['width', 'wide'],
  ['thickness', 'thick'],
  ['length', 'long'],
  ['range', 'reach', 'coverage', 'distance', 'far'],
  ['tolerance', 'accuracy', 'error', 'precision', 'uncertainty'],
  ['divider', 'splitter', 'divide'],
  ['fuse', 'fusing', 'melt', 'melting'],
  ['solder', 'paste', 'stencil'],
  ['speaker', 'loudspeaker', 'woofer', 'tweeter', 'subwoofer'],
  ['audio', 'sound', 'acoustic', 'acoustics'],
  ['wifi', 'wlan'],
  ['bluetooth', 'ble'],
  ['cellular', 'lte', '5g', 'nr'],
  ['rf', 'radio', 'wireless', 'microwave'],
  ['pwm', 'pulse'],
  ['efficiency', 'efficient'],
  ['supply', 'psu'],
  ['mains', 'ac', 'grid'],
  ['threephase', '3phase'],
  ['transmission', 'tline'],
  ['gain', 'amplification'],
  ['timer', '555'],
  ['serial', 'uart', 'rs232'],
  ['reflection', 'vswr', 'swr', 'return'],
  ['crosstalk', 'coupling'],
  ['differential', 'diff'],
  ['color', 'colour'],
  ['aluminum', 'aluminium'],
  ['meter', 'metre'],
  ['er', 'dk', 'permittivity', 'dielectric'],
  ['convert', 'conversion', 'conversions'],
  ['thermistor', 'ntc', 'rtd', 'thermocouple'],
];

/** One-way shorthand → the words it stands for. */
const SHORTHAND: Record<string, string[]> = {
  pot: ['potentiometer', 'divider'], imp: ['impedance'], z: ['impedance'], pwr: ['power'], mag: ['magnetic'],
  tx: ['transmitter', 'transmit'], rx: ['receiver', 'receive'], nf: ['noise', 'figure'], tc: ['thermocouple'],
};

// ---- text ----

const SYMBOLS: [RegExp, string][] = [
  [/[Ωω]/g, ' ohm '], [/[µμ]/g, 'u'], [/ε/g, 'e'], [/λ/g, 'lambda'], [/θ/g, 'theta'], [/Δ/g, 'delta '], [/[γΓ]/g, 'gamma'],
  [/β/g, 'beta'], [/π/g, 'pi'], [/ℒ/g, 'l'], [/°/g, ' deg '], [/[’'`´]/g, ''], [/[↔→←/–—·×≤≥=+,;:()[\]{}|"!?…]/g, ' '],
];

/** Lower case, fold accents, subscripts and symbols, split into words. */
export function words(text: string): string[] {
  let s = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  for (const [re, to] of SYMBOLS) s = s.replace(re, to);
  return s.split(/[\s\-_.]+/).map((w) => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
}

// No -ion: induction is not inductor, and conversion is not converter.
const SUFFIXES = ['ances', 'ences', 'ance', 'ence', 'ivity', 'ive', 'ing', 'ors', 'ers', 'ies', 'ity', 'or', 'er', 'es', 'ed', 'al', 'ic', 's'];

/** Light stemmer for word families: resistor, resistors, resistance, resistive → resist. */
export function stem(w: string): string {
  if (w.length <= 4 || /\d/.test(w)) return w;
  for (let pass = 0; pass < 2; pass++) {
    const hit = SUFFIXES.find((s) => w.endsWith(s) && w.length - s.length >= 4);
    if (!hit) break;
    w = w.slice(0, -hit.length);
    if (hit === 'ies') w += 'y';
  }
  return w;
}

/** Word (and its stem) → the other words of its synonym groups */
const SYN = new Map<string, string[]>();
for (const g of SYNONYMS) {
  for (const w of g) {
    for (const k of new Set([w, stem(w)])) SYN.set(k, [...new Set([...(SYN.get(k) ?? []), ...g.filter((x) => x !== w)])]);
  }
}

/** Optimal string alignment distance, stopping early past `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** How well query word q matches indexed word d (0 = not at all). */
export function matchQuality(q: string, d: string, last = true, sq = stem(q), sd = stem(d)): number {
  if (q === d) return Q.exact;
  if (sq === sd && sq.length >= 3) return Q.family;
  // an unfinished word; one letter only while it is the word being typed
  if (d.startsWith(q) && (q.length >= 2 || last)) return Q.prefix + 0.3 * (q.length / d.length);
  // part of a longer word: guide → waveguide, sink → heatsink (not "led" in "controlled")
  if (q.length >= 4 && d.length > q.length && d.includes(q)) return Q.infix;
  // typos: not in numbers or short words ("hall" is not "half"), and rarely in the first letter
  if (/\d/.test(q) || q.length < 5 || q[0] !== d[0]) return 0;
  const max = q.length >= 8 ? 2 : 1;
  const dist = editDistance(q, d, max);
  if (dist <= max) return dist === 1 ? Q.typo : Q.typo2;
  // a typo in an unfinished last word: "resit" → resistor
  if (last && q.length >= 5 && d.length > q.length && editDistance(q, d.slice(0, q.length), 1) <= 1) return Q.typoPrefix;
  return 0;
}

// ---- index ----

interface FieldIndex {
  /** Words of the field, plus adjacent pairs joined (op amp → opamp) */
  words: Set<string>;
  /** Whole normalised phrases: the title, tab label or each keyword */
  phrases: string[];
  /** Per phrase: its words, and its words plus joined pairs */
  parts: { words: string[]; all: string[] }[];
}

interface IndexedDoc {
  doc: SearchDoc;
  fields: Record<Field, FieldIndex>;
  titleWords: string[];
}

export interface SearchIndex {
  docs: IndexedDoc[];
  /** Every indexed word */
  vocab: string[];
  /** Its stem, by position */
  stems: string[];
  /** Number of calculators containing each word (for rarity) */
  df: Map<string, number>;
}

function fieldIndex(phrases: string[]): FieldIndex {
  const set = new Set<string>();
  const norm: string[] = [];
  const parts: FieldIndex['parts'] = [];
  for (const p of phrases) {
    const ws = words(p);
    if (!ws.length) continue;
    norm.push(ws.join(' '));
    const all = ws.flatMap((w, i) => (i > 0 ? [w, ws[i - 1] + w] : [w]));
    all.forEach((w) => set.add(w));
    parts.push({ words: ws, all });
  }
  return { words: set, phrases: norm, parts };
}

/** A bag of words (no phrases, no joined pairs). */
function bagIndex(text: string): FieldIndex {
  return { words: new Set(text.split(' ').filter(Boolean)), phrases: [], parts: [] };
}

export function buildIndex(docs: SearchDoc[]): SearchIndex {
  const df = new Map<string, number>();
  const indexed = docs.map((doc) => {
    const fields: Record<Field, FieldIndex> = {
      title: fieldIndex([doc.title]),
      tab: fieldIndex(doc.tab && doc.tab !== doc.title ? [doc.tab] : []),
      strong: fieldIndex(doc.strong),
      weak: fieldIndex(doc.weak),
      category: fieldIndex([words(doc.category).filter((w) => !CATEGORY_FILLER.has(w)).join(' ')]),
      blurb: fieldIndex([doc.blurb]),
      page: bagIndex(doc.page ?? ''),
    };
    const all = new Set<string>();
    for (const f of FIELDS) for (const w of fields[f].words) all.add(stem(w));
    for (const w of all) df.set(w, (df.get(w) ?? 0) + 1);
    return { doc, fields, titleWords: words(doc.title) };
  });
  const vocab = new Set<string>();
  for (const d of indexed) for (const f of FIELDS) for (const w of d.fields[f].words) vocab.add(w);
  const list = [...vocab];
  return { docs: indexed, vocab: list, stems: list.map(stem), df };
}

// ---- query ----

interface Term {
  word: string;
  /** Indexed word → match quality */
  hits: Map<string, number>;
  /** Rarity weight */
  idf: number;
}

export function queryWords(query: string): string[] {
  const ws = words(query);
  const kept = ws.filter((w) => !STOP.has(w));
  return kept.length ? kept : ws;
}

/** Matches against the whole vocabulary, cached: while typing, only the last word changes. */
const termCache = new WeakMap<SearchIndex, Map<string, Map<string, number>>>();

function cached(index: SearchIndex, key: string, make: () => Map<string, number>): Map<string, number> {
  let cache = termCache.get(index);
  if (!cache) termCache.set(index, (cache = new Map()));
  let hits = cache.get(key);
  if (!hits) {
    if (cache.size > 500) cache.clear();
    cache.set(key, (hits = make()));
  }
  return hits;
}

/** A query word: itself (every kind of match), its synonyms and shorthand (exact or same family only). */
function wordHits(index: SearchIndex, word: string, last: boolean): Map<string, number> {
  return cached(index, `w${last ? 1 : 0}${word}`, () => {
    const hits = new Map<string, number>();
    const sw = stem(word);
    const syn = [...new Set([...(SYN.get(word) ?? SYN.get(sw) ?? []), ...(SHORTHAND[word] ?? [])])].map((w) => ({ w, s: stem(w) }));
    index.vocab.forEach((d, i) => {
      let best = matchQuality(word, d, last, sw, index.stems[i]);
      if (best < Q.synonym) for (const f of syn) if (f.w === d || (f.s === index.stems[i] && f.s.length >= 3)) best = Q.synonym;
      if (best > 0) hits.set(d, best);
    });
    return hits;
  });
}

/** Two neighbouring query words run together: "wave guide" → waveguide (exact, family or unfinished). */
function joinedHits(index: SearchIndex, joined: string, last: boolean): Map<string, number> {
  return cached(index, `j${last ? 1 : 0}${joined}`, () => {
    const hits = new Map<string, number>();
    const sj = stem(joined);
    index.vocab.forEach((d, i) => {
      const q = d === joined || (sj === index.stems[i] && sj.length >= 3) ? Q.joined : last && d.startsWith(joined) ? Q.prefix + 0.3 * (joined.length / d.length) : 0;
      if (q > 0) hits.set(d, q);
    });
    return hits;
  });
}

function makeTerms(index: SearchIndex, qws: string[]): Term[] {
  const n = index.docs.length;
  const lastI = qws.length - 1;
  return qws.map((word, i) => {
    const own = wordHits(index, word, i === lastI);
    const joins = [i > 0 ? joinedHits(index, qws[i - 1] + word, i === lastI) : null, i < lastI ? joinedHits(index, word + qws[i + 1], i + 1 === lastI) : null];
    let hits = own;
    for (const j of joins) {
      if (!j?.size) continue;
      hits = new Map(hits);
      for (const [d, q] of j) if (q > (hits.get(d) ?? 0)) hits.set(d, q);
    }
    const df = Math.max(1, index.df.get(stem(word)) ?? 1);
    return { word, hits, idf: Math.log(1 + n / df) };
  });
}

function bestIn(field: FieldIndex, term: Term): number {
  let best = 0;
  for (const w of field.words) {
    const q = term.hits.get(w);
    if (q && q > best) best = q;
  }
  return best;
}

/** Keyword phrases: a word matched in "resistor noise" counts less than the whole phrase matched. */
function bestInPhrases(field: FieldIndex, term: Term, terms: Term[]): number {
  let best = 0;
  for (const p of field.parts) {
    let q = 0;
    for (const w of p.all) q = Math.max(q, term.hits.get(w) ?? 0);
    if (!q) continue;
    const covered = p.words.filter((w) => terms.some((t) => (t.hits.get(w) ?? 0) >= Q.prefix)).length;
    best = Math.max(best, q * (KEY_PART + (1 - KEY_PART) * Math.min(1, covered / p.words.length)));
  }
  return best;
}

export interface SearchOptions {
  /** Recently used calculator ids, newest first */
  recent?: string[];
  /** Keep every hit (no cutoff); for tests */
  all?: boolean;
}

/** Rank documents for a query. An empty query returns nothing. */
export function searchDocs(index: SearchIndex, query: string, opts: SearchOptions = {}): SearchHit[] {
  const qws = queryWords(query);
  if (!qws.length) return [];
  if (qws.length === 1 && qws[0].length === 1) return byInitial(index, qws[0]);
  const terms = makeTerms(index, qws);
  const phrase = qws.join(' ');
  const squashed = qws.join('');
  const idfSum = terms.reduce((s, t) => s + t.idf, 0);
  const recent = opts.recent ?? [];
  const hits: SearchHit[] = [];

  for (const d of index.docs) {
    let rel = 0;
    let covered = 0;
    for (const t of terms) {
      let best = 0;
      let second = 0;
      for (const f of FIELDS) {
        const v = W[f] * (f === 'strong' || f === 'weak' ? bestInPhrases(d.fields[f], t, terms) : bestIn(d.fields[f], t));
        if (v > best) [best, second] = [v, best];
        else if (v > second) second = v;
      }
      if (best > 0) covered += t.idf;
      rel += (best + 0.1 * second) * t.idf;
    }
    if (!covered) continue;
    rel /= idfSum;

    // whole-phrase bonuses ("smith chart", or "wave guide" for a "waveguide" title)
    let bonus = 0;
    for (const f of ['title', 'tab', 'strong'] as const) {
      for (const p of d.fields[f].phrases) {
        if (p === phrase || p.replace(/ /g, '') === squashed) bonus = Math.max(bonus, WHOLE_BONUS);
        else if (phrase.length >= 3 && (p.startsWith(phrase) || (qws.length > 1 && p.includes(phrase)))) bonus = Math.max(bonus, PHRASE_BONUS);
      }
    }
    // share of the title the query covers: "LED resistor" is a better answer to "resistor" than a long title
    const titleHit = d.titleWords.filter((tw) => terms.some((t) => (t.hits.get(tw) ?? 0) >= Q.prefix)).length;
    bonus += TITLE_COVER_BONUS * (titleHit / Math.max(1, d.titleWords.length));

    const coverage = covered / idfSum;
    let score = (rel + bonus) * coverage * coverage;
    score *= POP_BASE + POP_STEP * d.doc.pop;
    if (d.doc.old) score *= OLD_FACTOR;
    const r = recent.indexOf(d.doc.id);
    if (r >= 0) score *= 1 + RECENT_BOOST * (1 - r / Math.max(recent.length, 10));
    hits.push({ id: d.doc.id, score, marks: [] });
  }

  hits.sort((a, b) => b.score - a.score);
  const top = hits[0]?.score ?? 0;
  const kept = opts.all ? hits : hits.filter((h) => h.score >= CUTOFF * top);
  if (kept.length && kept.length < MIN_RESULTS) addNeighbours(index, kept);
  const byId = new Map(index.docs.map((d) => [d.doc.id, d]));
  for (const h of kept) h.marks = titleMarks(byId.get(h.id)!.doc.title, terms);
  return kept;
}

/**
 * A narrow search ("doppler") still lists a useful page: after the matches come the other calculators
 * of the best matches' categories, most popular first, scored below every real match.
 */
function addNeighbours(index: SearchIndex, kept: SearchHit[]): void {
  const have = new Set(kept.map((h) => h.id));
  const cats = [...new Set(kept.slice(0, 3).map((h) => h.id.split('/')[0]))];
  const floor = kept[kept.length - 1].score;
  const extra = index.docs
    .filter((d) => !have.has(d.doc.id) && cats.includes(d.doc.id.split('/')[0]))
    .sort((a, b) => cats.indexOf(a.doc.id.split('/')[0]) - cats.indexOf(b.doc.id.split('/')[0]) || b.doc.pop - a.doc.pop)
    .slice(0, MIN_RESULTS - kept.length);
  extra.forEach((d, i) => kept.push({ id: d.doc.id, score: floor * 0.5 * (1 - i / (extra.length + 1)), marks: [] }));
}

/** One letter: calculators whose title starts with it, then those with a later word starting with it; most popular first. */
function byInitial(index: SearchIndex, c: string): SearchHit[] {
  return index.docs
    .filter((d) => d.titleWords.some((w) => w.startsWith(c)))
    .sort((a, b) => Number(b.titleWords[0].startsWith(c)) - Number(a.titleWords[0].startsWith(c)) || b.doc.pop - a.doc.pop)
    .map((d) => ({
      id: d.doc.id,
      score: d.doc.pop,
      marks: [...d.doc.title.matchAll(/[\p{L}\p{N}]+/gu)].filter((m) => words(m[0])[0]?.startsWith(c)).map((m) => [m.index!, m.index! + m[0].length] as [number, number]),
    }));
}

/** Ranges of the title's words that a query word matches. */
function titleMarks(title: string, terms: Term[]): [number, number][] {
  const marks: [number, number][] = [];
  for (const m of title.matchAll(/[\p{L}\p{N}₀-₉²³]+(?:['’][\p{L}]+)?/gu)) {
    const ws = words(m[0]);
    if (ws.some((w) => terms.some((t) => (t.hits.get(w) ?? 0) >= Q.typoPrefix))) marks.push([m.index!, m.index! + m[0].length]);
  }
  return marks;
}

// ---- the registry ----

let pageTerms: Record<string, string> = {};

/** Search documents for every calculator in the menus. Link entries add their titles to the calculator they open. */
export function registryDocs(calcs: { cat: Category; calc: CalcEntry }[] = ALL_CALCS): SearchDoc[] {
  const aliasNames = new Map<string, string[]>();
  for (const { calc } of calcs) if (calc.aliasOf) aliasNames.set(calc.aliasOf, [...(aliasNames.get(calc.aliasOf) ?? []), calc.title]);
  return calcs
    .filter(({ calc }) => !calc.aliasOf)
    .map(({ cat, calc }) => {
      const s = SEARCH[calc.id];
      return {
        id: calc.id,
        title: calc.title,
        tab: calc.tab,
        blurb: calc.blurb,
        category: `${cat.title} ${cat.short}`,
        strong: [...(s?.strong ?? []), ...(aliasNames.get(calc.id) ?? [])],
        weak: s?.weak ?? [],
        page: pageTerms[calc.id],
        pop: s?.pop ?? 3,
        old: calc.title.endsWith('(old)'),
      };
    });
}

let registryIndex: SearchIndex | null = null;
let pageTermsLoad: Promise<void> | null = null;

/** Load the words of every calculator's page (a separate chunk) and rebuild the index with them. */
export function loadPageTerms(): Promise<void> {
  return (pageTermsLoad ??= import('./search-terms').then((m) => {
    pageTerms = m.TERMS;
    registryIndex = null;
  }));
}

/** Search the site's calculators. */
export function searchCalcs(query: string, opts: SearchOptions = {}): SearchHit[] {
  registryIndex ??= buildIndex(registryDocs());
  return searchDocs(registryIndex, query, opts);
}

/** Calculators by popularity, most popular first (for the empty Find box). */
export function popularCalcs(n: number): string[] {
  return registryDocs()
    .map((d, i) => ({ id: d.id, pop: d.pop, i }))
    .sort((a, b) => b.pop - a.pop || a.i - b.i)
    .slice(0, n)
    .map((d) => d.id);
}
