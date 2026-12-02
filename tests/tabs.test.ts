import { describe, expect, it } from 'vitest';
import { addTab, closeTab, groupStarts, insertIndex, renameTab, retarget, tabLabels, type TabSet } from '@/app/tabs';

const empty: TabSet = { tabs: [], active: '' };
const open = (...calcs: string[]): TabSet => calcs.reduce((s, c) => addTab(s, c).set, empty);
const calcs = (s: TabSet) => s.tabs.map((t) => t.calc);
const title = (id: string) => id.split('/')[1];

describe('open tabs: where a new tab goes', () => {
  it('copies of one calculator sit together, after the last copy', () => {
    const s = open('rf/a', 'pcb/x', 'rf/a');
    expect(calcs(s)).toEqual(['rf/a', 'rf/a', 'pcb/x']);
  });
  it('calculators of one category sit together, after the last of that category', () => {
    const s = open('rf/a', 'pcb/x', 'rf/b', 'power/p', 'pcb/y', 'rf/a');
    expect(calcs(s)).toEqual(['rf/a', 'rf/a', 'rf/b', 'pcb/x', 'pcb/y', 'power/p']);
  });
  it('a new category goes at the end; versions count as their own calculator', () => {
    expect(insertIndex(open('rf/a', 'pcb/x').tabs, 'audio/z')).toBe(2);
    expect(calcs(open('power/v', 'power/v@basic', 'power/v'))).toEqual(['power/v', 'power/v', 'power/v@basic']);
  });
  it('the app pages (Home, About) go first, in the order opened', () => {
    expect(calcs(open('rf/a', 'home', 'pcb/x', 'about'))).toEqual(['home', 'about', 'rf/a', 'pcb/x']);
  });
  it('the new tab is the one shown; keys are unique', () => {
    const s = open('rf/a', 'rf/a', 'rf/a');
    expect(s.active).toBe(s.tabs[2].key);
    expect(new Set(s.tabs.map((t) => t.key)).size).toBe(3);
  });
});

describe('open tabs: close, rename, retarget', () => {
  it('closing the tab on screen shows its right neighbour, else the left one, else nothing', () => {
    let s = open('rf/a', 'rf/b', 'rf/c');
    const [a, b, c] = s.tabs.map((t) => t.key);
    s = closeTab({ ...s, active: b }, b);
    expect(s.active).toBe(c);
    s = closeTab(s, c);
    expect(s.active).toBe(a);
    s = closeTab(s, a);
    expect(s).toEqual({ tabs: [], active: '' });
  });
  it('closing another tab keeps the one on screen', () => {
    const s = open('rf/a', 'rf/b');
    expect(closeTab(s, s.tabs[0].key).active).toBe(s.active);
  });
  it('rename trims and caps the name; an empty name restores the calculator name', () => {
    let s = open('rf/a');
    const k = s.tabs[0].key;
    s = renameTab(s, k, '  Front end  ');
    expect(s.tabs[0].name).toBe('Front end');
    expect(renameTab(s, k, 'x'.repeat(80)).tabs[0].name!.length).toBe(60);
    s = renameTab(s, k, '   ');
    expect(s.tabs[0]).toEqual({ key: k, calc: 'rf/a' });
  });
  it('retarget keeps the place, gives a new key and stays on screen', () => {
    const s = open('rf/a', 'pcb/x');
    const r = retarget(s, s.tabs[0].key, 'rf/b')!;
    expect(calcs(r.set)).toEqual(['rf/b', 'pcb/x']);
    expect(r.tab.key).not.toBe(s.tabs[0].key);
    expect(r.set.active).toBe(s.active);
    const on = retarget({ ...s, active: s.tabs[0].key }, s.tabs[0].key, 'rf/b')!;
    expect(on.set.active).toBe(on.tab.key);
    expect(retarget(s, 'nope', 'rf/b')).toBeNull();
  });
});

describe('open tabs: labels and groups', () => {
  it('copies without a name are numbered; named tabs keep their name', () => {
    let s = open('rf/a', 'rf/a', 'rf/a', 'rf/b');
    s = renameTab(s, s.tabs[1].key, 'LNA');
    expect([...tabLabels(s, title).values()]).toEqual(['a', 'LNA', 'a 2', 'b']);
  });
  it('a group starts at each change of category', () => {
    const s = open('rf/a', 'rf/b', 'pcb/x', 'power/p');
    const g = groupStarts(s);
    expect(s.tabs.map((t) => g.has(t.key))).toEqual([true, false, true, true]);
  });
});
