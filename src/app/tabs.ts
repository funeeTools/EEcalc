/**
 * Open calculator tabs: which calculators are open, in what order, what they are called, and which one
 * is showing. Each tab keeps its own inputs (stored under `eecalc:tab:<key>:state`), so the same
 * calculator can be open several times with different numbers.
 *
 * Order: a new tab goes after the last open copy of the same calculator; failing that after the last
 * tab of the same category; failing that at the end. Copies therefore sit together, and so do the
 * calculators of one category. The app's own pages (Home, About: ids without a "/") go first.
 *
 * Pure functions on a TabSet (unit tested) plus load/save to localStorage.
 */

import { storage } from '@/core/ui/dom';

export interface Tab {
  /** Unique, stable id; names the tab's stored inputs */
  key: string;
  /** Calculator id, e.g. "rf/microstrip-impedance" or "power/voltage-divider@basic" */
  calc: string;
  /** Name given by the user; the calculator's own name when absent */
  name?: string;
}

export interface TabSet {
  tabs: Tab[];
  /** Key of the tab on screen ('' when none is open) */
  active: string;
}

const KEY = 'eecalc:tabs';

/** Storage prefix of a tab's inputs and graph choice */
export const tabStore = (key: string): string => `eecalc:tab:${key}`;

const catOf = (calc: string): string => calc.split('/')[0];

function newKey(tabs: Tab[]): string {
  let k: string;
  do k = Math.random().toString(36).slice(2, 8);
  while (tabs.some((t) => t.key === k));
  return k;
}

/** Where a new tab for `calc` goes: after its copies, else after its category, else at the end; app pages first. */
export function insertIndex(tabs: Tab[], calc: string): number {
  const lastWhere = (ok: (t: Tab) => boolean) => tabs.reduce((at, t, i) => (ok(t) ? i : at), -1);
  if (!calc.includes('/')) return lastWhere((t) => !t.calc.includes('/')) + 1;
  const same = lastWhere((t) => t.calc === calc);
  if (same >= 0) return same + 1;
  const cat = lastWhere((t) => catOf(t.calc) === catOf(calc));
  return cat >= 0 ? cat + 1 : tabs.length;
}

/** Open a new tab for `calc` and show it. */
export function addTab(set: TabSet, calc: string, name?: string): { set: TabSet; tab: Tab } {
  const tab: Tab = { key: newKey(set.tabs), calc, ...(name ? { name } : {}) };
  const tabs = [...set.tabs];
  tabs.splice(insertIndex(tabs, calc), 0, tab);
  return { set: { tabs, active: tab.key }, tab };
}

/** Close a tab; when it was showing, its right-hand neighbour (else the left one) shows instead. */
export function closeTab(set: TabSet, key: string): TabSet {
  const i = set.tabs.findIndex((t) => t.key === key);
  if (i < 0) return set;
  const tabs = set.tabs.filter((t) => t.key !== key);
  const active = set.active !== key ? set.active : (tabs[i] ?? tabs[i - 1])?.key ?? '';
  return { tabs, active };
}

/** Rename a tab; an empty name goes back to the calculator's own. */
export function renameTab(set: TabSet, key: string, name: string): TabSet {
  const n = name.trim().slice(0, 60);
  return { ...set, tabs: set.tabs.map((t) => (t.key !== key ? t : n ? { ...t, name: n } : { key: t.key, calc: t.calc })) };
}

/** Point a tab at another calculator (debug stepping); it keeps its place and gets a new key, so fresh inputs. */
export function retarget(set: TabSet, key: string, calc: string): { set: TabSet; tab: Tab } | null {
  const i = set.tabs.findIndex((t) => t.key === key);
  if (i < 0) return null;
  const tab: Tab = { key: newKey(set.tabs), calc };
  const tabs = [...set.tabs];
  tabs[i] = tab;
  return { set: { tabs, active: set.active === key ? tab.key : set.active }, tab };
}

/**
 * What each tab shows: its own name, or the calculator's with a copy number when the same calculator
 * is open more than once without a name ("Microstrip", "Microstrip 2").
 */
export function tabLabels(set: TabSet, titleOf: (calc: string) => string): Map<string, string> {
  const out = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const t of set.tabs) if (!t.name) counts.set(t.calc, (counts.get(t.calc) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const t of set.tabs) {
    if (t.name) {
      out.set(t.key, t.name);
      continue;
    }
    const n = (seen.get(t.calc) ?? 0) + 1;
    seen.set(t.calc, n);
    out.set(t.key, (counts.get(t.calc) ?? 0) > 1 && n > 1 ? `${titleOf(t.calc)} ${n}` : titleOf(t.calc));
  }
  return out;
}

/** True where a tab starts a new category group in the strip */
export function groupStarts(set: TabSet): Set<string> {
  return new Set(set.tabs.filter((t, i) => i === 0 || catOf(set.tabs[i - 1].calc) !== catOf(t.calc)).map((t) => t.key));
}

/** The saved tabs, or null on a first visit (nothing ever saved). Drops tabs whose calculator is gone. */
export function loadTabs(known: (calc: string) => boolean): TabSet | null {
  const raw = storage.get<TabSet | null>(KEY, null);
  if (!raw || !Array.isArray(raw.tabs)) return null;
  const tabs = raw.tabs.filter((t) => t && typeof t.key === 'string' && typeof t.calc === 'string' && known(t.calc));
  return { tabs, active: tabs.some((t) => t.key === raw.active) ? raw.active : tabs[0]?.key ?? '' };
}

export function saveTabs(set: TabSet): void {
  storage.set(KEY, set);
}

/** Remove the stored inputs of tabs that are no longer open. */
export function pruneTabStores(set: TabSet): void {
  try {
    const open = new Set(set.tabs.map((t) => t.key));
    for (const k of Object.keys(localStorage)) {
      const m = k.match(/^eecalc:tab:([^:]+):/);
      if (m && !open.has(m[1])) localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
}
