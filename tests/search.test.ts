import { beforeAll, describe, expect, it } from 'vitest';
import { ALL_CALCS, CATEGORIES } from '@/app/registry';
import { SEARCH } from '@/app/search-data';
import { loadPageTerms, matchQuality, searchCalcs, stem, words } from '@/app/search';

beforeAll(() => loadPageTerms());

const ids = (q: string, recent?: string[]) => searchCalcs(q, { recent }).map((h) => h.id);
const rank = (q: string, id: string) => ids(q).indexOf(id) + 1;

describe('search data', () => {
  const menu = ALL_CALCS.filter((x) => !x.calc.aliasOf).map((x) => x.calc.id);

  it('has an entry for every calculator (add one to search-data.ts, style guide §13c)', () => {
    expect(menu.filter((id) => !SEARCH[id])).toEqual([]);
  });

  it('has no entries for calculators that do not exist', () => {
    expect(Object.keys(SEARCH).filter((id) => !menu.includes(id))).toEqual([]);
  });

  it('popularity is a whole number 1–5 and every entry has strong keywords', () => {
    for (const [id, e] of Object.entries(SEARCH)) {
      expect([1, 2, 3, 4, 5], id).toContain(e.pop);
      expect(e.strong.length, id).toBeGreaterThan(0);
    }
  });
});

describe('text', () => {
  it('folds symbols, subscripts and apostrophes', () => {
    expect(words("Ohm's Law")).toEqual(['ohms', 'law']);
    expect(words('Coax Z₀')).toEqual(['coax', 'z0']);
    expect(words('I²C Pull-up')).toEqual(['i2c', 'pull', 'up']);
    expect(words('50 Ω')).toEqual(['50', 'ohm']);
    expect(words('Delta–Wye')).toEqual(['delta', 'wye']);
  });

  it('puts word families together but not unrelated words', () => {
    expect(new Set(['resistor', 'resistors', 'resistance', 'resistive'].map(stem))).toEqual(new Set(['resist']));
    expect(stem('capacitor')).toBe(stem('capacitance'));
    expect(stem('inductor')).toBe(stem('inductance'));
    expect(stem('induction')).not.toBe(stem('inductor'));
  });

  it('grades matches: exact > family > unfinished > typo', () => {
    const exact = matchQuality('resistor', 'resistor');
    const family = matchQuality('resistance', 'resistor');
    const prefix = matchQuality('resi', 'resistor');
    const typo = matchQuality('resitor', 'resistor');
    expect(exact).toBeGreaterThan(family);
    expect(family).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(typo);
    expect(typo).toBeGreaterThan(0);
    expect(matchQuality('inductor', 'conductor')).toBe(0);
    expect(matchQuality('lm317', 'lm337')).toBe(0);
  });
});

/** Queries and what must come first, or within the top N. Add a line whenever a search disappoints. */
const FIRST: [string, string][] = [
  ['resistor divider', 'power/voltage-divider'],
  ['potential divider', 'power/voltage-divider'],
  ['op amp', 'general/opamp-gain'],
  ['opamp', 'general/opamp-gain'],
  ["ohm's law", 'general/ohms-law'],
  ['ohms law', 'general/ohms-law'],
  ['vswr', 'rf/vswr-return-loss'],
  ['swr', 'rf/vswr-return-loss'],
  ['return loss', 'rf/vswr-return-loss'],
  ['smith', 'rf/smith-chart'],
  ['matching network', 'rf/smith-chart'],
  ['wilkinson', 'rf/wilkinson-power-divider'],
  ['fresnel', 'rf/radio-path'],
  ['buck', 'power/buck-converter'],
  ['step down', 'power/buck-converter'],
  ['ldo', 'power/ldo-thermal'],
  ['i2c', 'protocol/i2c-pullup'],
  ['pull up resistor', 'protocol/i2c-pullup'],
  ['diff pair', 'pcb/differential-impedance'],
  ['differential impedance', 'pcb/differential-impedance'],
  ['trace width', 'pcb/trace-width-resistance'],
  ['555', 'general/555-timer'],
  ['dbm', 'rf/db-converter'],
  ['dbm to watts', 'rf/db-converter'],
  ['awg', 'general/wire-gauge'],
  ['pt100', 'sensor/rtd-temperature'],
  ['thermistor', 'sensor/ntc-thermistor'],
  ['crystal', 'general/crystal-load-capacitance'],
  ['nyquist', 'signal/sampling-nyquist'],
  ['pll', 'signal/pll-loop-filter'],
  ['microstrip', 'pcb/trace-impedance'],
  ['stepper', 'motor/stepper-motor'],
  ['pid', 'motor/pid-tuning'],
  ['emi filter', 'emc/emi-filter-lc'],
  ['tvs', 'emc/esd-protection'],
  ['lora', 'iot/lora-link-budget'],
  ['crossover', 'audio/speaker-crossover'],
  ['celsius', 'unit-conversion/temperature-converter'],
  ['x7r', 'unit-conversion/capacitor-code'],
  ['filter', 'signal/filter-designer'],
  ['rc time constant', 'general/rc-time-constant'],
  ['wheatstone', 'sensor/wheatstone-bridge'],
  ['thermal noise', 'signal/johnson-noise'],
  ['phase noise', 'rf/phase-noise-to-jitter'],
  ['lm317', 'general/lm317-resistors'],
  ['led', 'power/led-resistor'],
  ['heatsink', 'thermal/junction-heatsink'],
  ['junction temperature', 'thermal/junction-heatsink'],
  ['battery life', 'power/battery-life'],
  ['skin depth', 'rf/skin-effect'],
  ['current divider', 'general/resistor-network'],
  ['trace resistance', 'pcb/trace-width-resistance'],
  ['track width', 'pcb/trace-width-resistance'],
  ['ipc 2221', 'pcb/trace-width-resistance'],
  ['trace ohms', 'pcb/trace-width-resistance'],
  ['trace Ω', 'pcb/trace-width-resistance'],
  ['trace voltage drop', 'pcb/trace-width-resistance'],
  ['trace ampacity', 'pcb/trace-width-resistance'],
  ['circular waveguide', 'rf/waveguide'],
  ['line of sight', 'rf/radio-path'],
  ['free space path loss', 'rf/link-budget'],
  ['stripline', 'pcb/trace-impedance'],
  // niche calculators come straight up when the words fit
  ['vibration', 'rf/vibration-phase-noise'],
  ['g sensitivity', 'rf/vibration-phase-noise'],
  ['steinmetz', 'motor/steinmetz-connection'],
  ['backdrill', 'pcb/via-stub-resonance'],
  ['lvdt', 'sensor/lvdt-sensitivity'],
  ['rt60', 'audio/rt60-reverberation'],
  // typos
  ['wheatsone', 'sensor/wheatstone-bridge'],
  ['capcitor code', 'unit-conversion/capacitor-code'],
  ['smith chrat', 'rf/smith-chart'],
];

const TOP: [string, number, string[]][] = [
  ['resistor', 3, ['general/resistor-network', 'power/voltage-divider', 'power/led-resistor']],
  ['resistor', 8, ['pcb/trace-width-resistance', 'sensor/wheatstone-bridge', 'general/resistor-color-code']],
  ['resist', 4, ['general/resistor-network', 'power/voltage-divider', 'power/led-resistor']],
  ['resi', 4, ['general/resistor-network', 'power/voltage-divider']],
  ['resitor', 4, ['general/resistor-network', 'power/led-resistor']],
  // while typing "resistor divider"
  ['resistor d', 1, ['power/voltage-divider']],
  ['resistor div', 1, ['power/voltage-divider']],
  ['smith c', 1, ['rf/smith-chart']],
  ['op a', 1, ['general/opamp-gain']],
  ['capacitor', 4, ['general/rc-time-constant', 'unit-conversion/capacitor-code', 'general/capacitor-energy', 'pcb/decoupling-capacitor']],
  ['cap', 3, ['general/rc-time-constant', 'unit-conversion/capacitor-code']],
  ['discharge', 3, ['general/rc-time-constant']],
  ['capcitor', 4, ['unit-conversion/capacitor-code', 'general/capacitor-energy']],
  ['inductnce', 4, ['unit-conversion/inductance-units', 'pcb/pcb-trace-inductance']],
  ['coax', 2, ['rf/coax-impedance', 'rf/coax-loss']],
  ['5g', 2, ['rf/5g-nr-band-lookup', 'rf/5g-nr-link-budget']],
  ['z0', 3, ['pcb/trace-impedance']],
  ['Z₀', 3, ['pcb/trace-impedance']],
  ['bridge', 3, ['sensor/wheatstone-bridge']],
  ['power supply', 5, ['power/buck-converter']],
  ['transmission line', 4, ['pcb/trace-impedance', 'pcb/critical-trace-length']],
  // words run together or split apart
  ['wave guide', 3, ['rf/waveguide', 'rf/coplanar-waveguide']],
  ['heat sink', 2, ['thermal/junction-heatsink', 'thermal/heatsink-selection']],
  ['stack up', 1, ['pcb/stackup-builder']],
  ['pullup', 1, ['protocol/i2c-pullup']],
  ['crosstalk', 1, ['pcb/pcb-crosstalk']],
  ['cross talk', 1, ['pcb/pcb-crosstalk']],
  // part of a longer word
  ['guide', 5, ['rf/waveguide']],
  ['sink', 3, ['thermal/junction-heatsink']],
  // words that mean the same
  ['gap', 3, ['pcb/minimum-conductor-spacing']],
  ['clearance', 2, ['pcb/minimum-conductor-spacing']],
  ['spacing', 2, ['pcb/minimum-conductor-spacing']],
  ['coil', 6, ['general/inductor-energy', 'pcb/planar-spiral-inductor']],
  ['heat', 4, ['thermal/junction-heatsink']],
  ['splitter', 2, ['rf/wilkinson-power-divider']],
];

describe('ranking', () => {
  it.each(FIRST)('"%s" → %s first', (q, id) => {
    expect(ids(q)[0]).toBe(id);
  });

  it.each(TOP)('"%s": top %i has %j', (q, n, want) => {
    const got = ids(q).slice(0, n);
    for (const id of want) expect(got, `${q}: ${got.join(', ')}`).toContain(id);
  });

  it('a category name lists every calculator of the category', () => {
    for (const cat of CATEGORIES) {
      const got = ids(cat.short);
      const missing = cat.calcs.filter((c) => !c.aliasOf && !got.includes(c.id)).map((c) => c.id);
      expect(missing, cat.short).toEqual([]);
    }
  });

  it('broad words list many calculators', () => {
    for (const q of ['resistor', 'capacitor', 'voltage', 'current', 'frequency', 'noise', 'temperature', 'impedance', 'trace']) {
      expect(ids(q).length, q).toBeGreaterThanOrEqual(25);
    }
  });

  it('popular, broader calculators outrank trivial ones for a broad word', () => {
    expect(rank('resistor', 'power/voltage-divider')).toBeLessThan(rank('resistor', 'general/ohms-law') || 99);
    expect(rank('resistor', 'power/voltage-divider')).toBeLessThan(rank('resistor', 'unit-conversion/resistance-units') || 99);
  });

  it('ranks stray matches low', () => {
    expect(ids('resistor').slice(0, 20)).not.toContain('antenna/patch-antenna');
    expect(ids('inductor').slice(0, 5)).not.toContain('motor/induction-motor-slip');
    expect(ids('inductor')).not.toContain('pcb/minimum-conductor-spacing');
  });

  it('lists each calculator once, without link entries', () => {
    const got = ids('pt100');
    expect(got).not.toContain('sensor/pt100-resistance');
    expect(new Set(got).size).toBe(got.length);
  });

  it('a recent calculator moves up a little, not past a much better match', () => {
    const before = rank('resistor', 'general/ohms-law');
    const after = ids('resistor', ['general/ohms-law']).indexOf('general/ohms-law') + 1;
    expect(after).toBeLessThanOrEqual(before);
    expect(after).toBeGreaterThan(5);
  });

  it('an empty or filler-only query finds nothing', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
  });

  it('marks the matched words of the title', () => {
    const hit = searchCalcs('led resistor')[0];
    expect(hit.id).toBe('power/led-resistor');
    expect(hit.marks).toEqual([[0, 3], [4, 12]]);
  });
});
