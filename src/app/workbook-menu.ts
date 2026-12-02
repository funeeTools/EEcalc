/**
 * The Workbook menu (header, right): save the open calculation, reopen, rename, download or delete
 * saved ones, reopen recent calculators, and download / upload the whole workbook. The same file
 * actions are in Settings → Workbook. Storage and file formats live in workbook.ts.
 *
 * Saved groups (all the open tabs, saved by the Save group button at the end of the tab strip) sit in
 * the same list as single calculations, drawn as a stack of cards that unfolds to show its tabs.
 */

import { h, clear, downloadFile, pickTextFile } from '@/core/ui/dom';
import { settings } from '@/core/settings';
import { APP_VERSION } from './version';
import { askChoice, askName } from './dialog';
import {
  addGroup, addSaved, calcFile, fileNameFor, mergeWorkbooks, onWorkbook, parseFile, removeGroup, removeSaved, renameGroup, renameGroupTab, renameSaved, setWorkbook, workbook, workbookFile,
  type GroupTab, type SavedCalc, type SavedGroup, type Workbook,
} from './workbook';

export interface WorkbookHost {
  /** The open calculator, or null on a planned page */
  current(): { calc: string; title: string; version: string; inputs: Record<string, unknown> } | null;
  /** Open a calculator and give it these inputs */
  load(calc: string, inputs: Record<string, unknown>): Promise<void>;
  /** "Voltage Divider" / "Voltage Divider (Basic)", or null if this site has no such calculator */
  titleOf(calc: string): string | null;
  /** The category icon of a calculator */
  iconOf(calc: string): string;
  /** How many calculator tabs are open (the app's own pages not counted) */
  openCount(): number;
  /** The open calculator tabs in strip order, each with its inputs, graph and name, and the label it shows */
  openTabs(): Promise<{ label: string; tab: Omit<GroupTab, 'id'> }[]>;
  /** Open these tabs (after closing the open calculator tabs when `replace`); resolves with how many opened */
  loadGroup(tabs: GroupTab[], replace: boolean): Promise<number>;
}

/** A deleted entry and where it was in its list */
type Undo = { kind: 'calc'; entry: SavedCalc; at: number } | { kind: 'group'; entry: SavedGroup; at: number };

const SHOW_SAVED = 6;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "2 Dec, 11:30", for default names */
const stamp = () => new Date().toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const SHOW_RECENT = 6;

export function downloadWorkbook(): void {
  const wb = workbook();
  downloadFile(fileNameFor(wb.name, '.eecalc.json'), workbookFile(wb, APP_VERSION), 'application/json');
}

/**
 * Ask for a workbook or calculation file and add it. A workbook is merged in (nothing is overwritten);
 * a single calculation is added to the saved list and opened. Resolves with a message for the user.
 */
export async function uploadFile(host: WorkbookHost): Promise<string | null> {
  const f = await pickTextFile('.json,application/json');
  if (!f) return null;
  if (!f.text) return `“${f.name}” is too large to be an EEcalc file.`;
  try {
    const p = parseFile(f.text);
    if (p.kind === 'calculation') {
      const { wb, saved } = addSaved(workbook(), p.saved);
      const stored = setWorkbook(wb);
      if (host.titleOf(saved.calc)) await host.load(saved.calc, saved.inputs);
      return `Added “${saved.name}”${host.titleOf(saved.calc) ? ' and opened it' : ', but this site has no calculator with its id'}.${stored ? '' : STORE_FAIL}`;
    }
    const { wb, added, addedGroups } = mergeWorkbooks(workbook(), p.wb);
    const stored = setWorkbook(wb);
    const same = p.wb.saved.length + p.wb.groups.length - added - addedGroups;
    return `Merged “${p.wb.name}”: ${plural(added, 'saved calculation')}${addedGroups ? ` and ${plural(addedGroups, 'group')}` : ''} added${same ? `, ${same} already here` : ''}${p.skipped ? `, ${p.skipped} damaged skipped` : ''}.${stored ? '' : STORE_FAIL}`;
  } catch (e) {
    return (e as Error).message;
  }
}

const STORE_FAIL = ' This browser did not let EEcalc store it, so it will be lost when the page closes: download the workbook to keep it.';

/** "just now", "5 min ago", "3 h ago", "yesterday", "12 Nov" */
export function ago(iso: string, now = Date.now()): string {
  const s = (now - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return 'yesterday';
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

/**
 * A small workbook token flies in an arc from `from` to `to`, then `to` pulses. With reduced motion
 * (or when `to` is hidden) only the pulse plays. A group flies as a stack of tokens.
 */
function flyTo(from: HTMLElement, to: HTMLElement, group = false): void {
  const pulse = () => {
    to.classList.remove('wb-got');
    void to.offsetWidth; // restart the CSS animation
    to.classList.add('wb-got');
  };
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!b.width || matchMedia('(prefers-reduced-motion: reduce)').matches || typeof document.body.animate !== 'function') return pulse();
  const token = h('div', { class: `wb-fly${group ? ' wb-fly-group' : ''}`, 'aria-hidden': 'true' }, '▤');
  document.body.appendChild(token);
  const [sx, sy, ex, ey] = [a.left + a.width / 2, a.top + a.height / 2, b.left + b.width / 2, b.top + b.height / 2];
  const at = (x: number, y: number, k: number) => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${k})`;
  const anim = token.animate(
    [
      { transform: at(sx, sy, 0.7), opacity: 0.4 },
      { transform: at(sx, sy, 1.15), opacity: 1, offset: 0.12 },
      { transform: at((sx + ex) / 2, Math.max(8, Math.min(sy, ey) - 40), 1.05), opacity: 1, offset: 0.55 },
      { transform: at(ex, ey, 0.55), opacity: 0.85 },
    ],
    { duration: group ? 850 : 700, easing: 'cubic-bezier(0.45, 0, 0.35, 1)' },
  );
  anim.onfinish = anim.oncancel = () => {
    token.remove();
    pulse();
  };
}

export class WorkbookMenu {
  readonly button: HTMLButtonElement;
  readonly el: HTMLElement;
  private status = '';
  /** Saved entry whose name is being edited ("groupId/tabId" for a tab of a group) */
  private editing = '';
  /** Saved entry waiting for its delete to be confirmed */
  private confirming = '';
  private showAll = false;
  /** Groups unfolded to show their tabs */
  private expanded = new Set<string>();
  /** Last deleted entry and where it was, for Undo */
  private undo: Undo | null = null;

  constructor(private host: WorkbookHost) {
    this.button = h(
      'button',
      { class: 'wb-btn', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: 'Saved calculations and recent calculators', onclick: () => (this.el.hidden ? this.open() : this.close()) },
      h('span', { class: 'wb-icon', 'aria-hidden': 'true' }, '▤'),
      h('span', { class: 'wb-label' }, 'Workbook'),
      h('span', { class: 'wb-caret', 'aria-hidden': 'true' }, '▾'),
    );
    this.el = h('div', { class: 'wb-menu', role: 'dialog', 'aria-label': 'Workbook', hidden: true });
    document.addEventListener('click', (e) => {
      const t = e.target as Node;
      if (!this.el.hidden && t.isConnected && !this.el.contains(t) && !this.button.contains(t)) this.close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.el.hidden || this.editing) return;
      if (this.confirming) {
        this.confirming = '';
        this.render();
      } else this.close();
    });
    onWorkbook(() => !this.el.hidden && !this.editing && this.render());
  }

  open(): void {
    this.status = '';
    this.undo = null;
    this.render();
    this.el.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
  }

  close(): void {
    this.el.hidden = true;
    this.editing = '';
    this.confirming = '';
    this.showAll = false;
    this.button.setAttribute('aria-expanded', 'false');
  }

  /** Save the open calculation under a default name; returns it and whether the browser stored it. */
  private save(): { saved: SavedCalc; stored: boolean } | null {
    const cur = this.host.current();
    if (!cur) return null;
    const { wb, saved } = addSaved(workbook(), { name: `${cur.title} · ${stamp()}`, calc: cur.calc, calcVersion: cur.version, inputs: cur.inputs });
    return { saved, stored: setWorkbook(wb) };
  }

  /** The menu's Save button: save, then start renaming it in place. */
  saveCurrent(): void {
    const r = this.save();
    if (!r) return;
    this.status = r.stored ? '' : STORE_FAIL.trim();
    this.editing = r.saved.id;
    this.render();
  }

  /** The page title's Save button: save, and fly a token from the button to the Workbook button. */
  saveFrom(from: HTMLElement): void {
    const r = this.save();
    if (!r) return;
    flyTo(from, this.button);
    if (!r.stored) {
      this.open();
      this.say(STORE_FAIL.trim());
    }
  }

  /**
   * The tab strip's Save group button: name the group in a dialog, save every open calculator tab
   * into it, and fly a stack of tokens from the button to the Workbook button.
   */
  async saveGroupFrom(from: HTMLElement): Promise<void> {
    const tabs = await this.host.openTabs();
    if (!tabs.length) return;
    const fallback = `Tab group · ${stamp()}`;
    const name = await askName({
      title: 'Save these tabs as a group',
      body: [
        h('p', { class: 'dlg-text' }, `The ${plural(tabs.length, 'calculator tab')} open now go into the workbook together, each with its inputs:`),
        h('ul', { class: 'dlg-tabs' }, ...tabs.map((t) => h('li', null, h('span', { class: 'dlg-tab-icon', 'aria-hidden': 'true' }, this.host.iconOf(t.tab.calc)), t.label))),
      ],
      label: 'Group name',
      value: fallback,
      ok: 'Save group',
    });
    if (name == null) return;
    const stored = setWorkbook(addGroup(workbook(), name || fallback, tabs.map((t) => t.tab)).wb);
    flyTo(from, this.button, true);
    if (!stored) {
      this.open();
      this.say(STORE_FAIL.trim());
    }
  }

  /** Open a saved group, asking first whether it joins the open tabs or takes their place. */
  private async openGroup(g: SavedGroup): Promise<void> {
    this.close();
    const have = this.host.openCount();
    let replace = false;
    if (have) {
      const pick = await askChoice({
        title: `Open “${g.name}”`,
        body: [h('p', { class: 'dlg-text' }, `This group holds ${plural(g.tabs.length, 'tab')}, and you have ${plural(have, 'calculator tab')} open.`)],
        choices: [
          { value: 'add', label: 'Open alongside my tabs', detail: `Your ${plural(have, 'tab')} stay open and the group’s ${g.tabs.length} join them.` },
          { value: 'replace', label: 'Open in place of my tabs', detail: `Your ${plural(have, 'tab')} close first. Save them as a group if you want them back.` },
        ],
      });
      if (!pick) return;
      replace = pick === 'replace';
    }
    const opened = await this.host.loadGroup(g.tabs, replace);
    if (opened < g.tabs.length) {
      this.open();
      this.say(`${plural(g.tabs.length - opened, 'tab')} of “${g.name}” left out: this site has no such calculator.`);
    }
  }

  private render(): void {
    const wb = workbook();
    clear(this.el);
    const cur = this.host.current();

    // ── name
    const name = h('input', { class: 'wb-name', value: wb.name, 'aria-label': 'Workbook name', maxlength: 120, title: 'Rename the workbook' });
    const commitName = () => name.value.trim() && name.value !== wb.name && setWorkbook({ ...workbook(), name: name.value.trim() });
    name.addEventListener('change', commitName);
    name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
    this.el.append(h('div', { class: 'wb-head' }, name));

    // ── save
    this.el.append(
      h('button', { class: 'btn btn-small wb-save', type: 'button', disabled: !cur, title: cur ? `Save the inputs of ${cur.title}` : 'Open a calculator to save it', onclick: () => this.saveCurrent() }, '＋ Save this calculation'),
    );

    // ── saved: single calculations and groups, newest first
    const items = [...wb.saved.map((s) => ({ at: s.savedAt, row: () => this.savedRow(s) })), ...wb.groups.map((g) => ({ at: g.savedAt, row: () => this.groupRow(g) }))].sort((a, b) => b.at.localeCompare(a.at));
    this.el.append(h('div', { class: 'wb-section' }, `Saved${items.length ? ` (${items.length})` : ''}`));
    if (!items.length) this.el.append(h('p', { class: 'wb-empty' }, 'Nothing saved yet. Saved calculations keep their inputs until you delete them. Save group, at the end of the tab strip, saves all your open tabs at once.'));
    for (const it of this.showAll ? items : items.slice(0, SHOW_SAVED)) this.el.append(it.row());
    if (items.length > SHOW_SAVED) {
      this.el.append(h('button', { class: 'wb-more', type: 'button', onclick: () => ((this.showAll = !this.showAll), this.render()) }, this.showAll ? 'Show fewer' : `Show all ${items.length}`));
    }

    // ── recent
    const recent = wb.recent.filter((r) => this.host.titleOf(r.calc)).slice(0, SHOW_RECENT);
    this.el.append(h('div', { class: 'wb-section' }, 'Recent'));
    if (!settings().history) this.el.append(h('p', { class: 'wb-empty' }, 'History is off (Settings → Workbook).'));
    else if (!recent.length) this.el.append(h('p', { class: 'wb-empty' }, 'Calculators you use appear here.'));
    for (const r of recent) {
      this.el.append(
        h('a', { class: `wb-recent${cur?.calc === r.calc ? ' here' : ''}`, href: `#/${r.calc}`, onclick: (e: MouseEvent) => (e.preventDefault(), this.close(), void this.host.load(r.calc, r.inputs)) },
          h('span', { class: 'wb-title' }, this.host.titleOf(r.calc)),
          h('span', { class: 'wb-when' }, ago(r.at))),
      );
    }

    // ── files
    this.el.append(
      h(
        'div',
        { class: 'wb-foot' },
        h('button', { class: 'btn btn-small btn-ghost', type: 'button', title: 'Add a workbook or calculation file (merges, never overwrites)', onclick: async () => this.say(await uploadFile(this.host)) }, '⤒ Upload…'),
        h('button', { class: 'btn btn-small btn-ghost', type: 'button', title: 'Save the whole workbook as a file', onclick: () => downloadWorkbook() }, '⤓ Download workbook'),
      ),
    );
    if (this.status || this.undo) {
      const undo = this.undo;
      this.el.append(
        h('p', { class: 'wb-status', role: 'status' }, this.status, undo ? h('button', { class: 'wb-link', type: 'button', onclick: () => this.restore() }, 'Undo') : null),
      );
    }
    const input = this.el.querySelector<HTMLInputElement>('.wb-rename');
    if (input) {
      input.focus();
      input.select();
    }
    this.el.querySelector<HTMLButtonElement>('.wb-cancel')?.focus();
  }

  private savedRow(s: SavedCalc): HTMLElement {
    const title = this.host.titleOf(s.calc);
    const meta = h('span', { class: 'wb-meta' }, `${title ?? `${s.calc} (not on this site)`} · ${ago(s.savedAt)}`);
    if (this.editing === s.id) return h('div', { class: 'wb-row editing' }, h('div', { class: 'wb-main' }, this.renameBox(s.id, s.name, 120, (v) => renameSaved(workbook(), s.id, v)), meta));
    if (this.confirming === s.id) return this.confirmRow(s.name, '', () => this.remove({ kind: 'calc', entry: s, at: workbook().saved.findIndex((x) => x.id === s.id) }));
    return h(
      'div',
      { class: 'wb-row' },
      h(
        'button',
        { class: 'wb-main', type: 'button', disabled: !title, title: title ? `Open ${title} with these inputs` : 'This site has no calculator with this id', onclick: () => (this.close(), void this.host.load(s.calc, s.inputs)) },
        h('span', { class: 'wb-title' }, s.name),
        meta,
      ),
      iconBtn('Rename', '✎', () => ((this.editing = s.id), this.render())),
      iconBtn('Download this calculation', '⤓', () => downloadFile(fileNameFor(s.name, '.eecalc.json'), calcFile(s, APP_VERSION), 'application/json')),
      iconBtn('Delete', '✕', () => ((this.confirming = s.id), (this.editing = ''), this.render()), 'wb-del'),
    );
  }

  /** A saved group: a stack of cards with a fold-out list of its tabs. Clicking the group opens all of them. */
  private groupRow(g: SavedGroup): HTMLElement {
    if (this.confirming === g.id) return this.confirmRow(g.name, ` (${plural(g.tabs.length, 'tab')})`, () => this.remove({ kind: 'group', entry: g, at: workbook().groups.findIndex((x) => x.id === g.id) }));
    const open = this.expanded.has(g.id);
    const toggle = () => {
      if (open) this.expanded.delete(g.id);
      else this.expanded.add(g.id);
      this.render();
    };
    const icons = [...new Set(g.tabs.map((t) => this.host.iconOf(t.calc)))].slice(0, 5).join(' ');
    const meta = h('span', { class: 'wb-meta' }, h('span', { class: 'wb-group-count' }, plural(g.tabs.length, 'tab')), ` ${icons} · ${ago(g.savedAt)}`);
    const twisty = h('button', { class: 'wb-twisty', type: 'button', 'aria-expanded': String(open), title: open ? 'Hide its tabs' : 'Show its tabs', 'aria-label': open ? 'Hide its tabs' : 'Show its tabs', onclick: toggle }, '▸');
    const head =
      this.editing === g.id
        ? h('div', { class: 'wb-row editing' }, twisty, h('div', { class: 'wb-main' }, this.renameBox(g.id, g.name, 120, (v) => renameGroup(workbook(), g.id, v)), meta))
        : h(
            'div',
            { class: 'wb-row' },
            twisty,
            h('button', { class: 'wb-main', type: 'button', title: `Open all ${plural(g.tabs.length, 'tab')} of this group`, onclick: () => void this.openGroup(g) }, h('span', { class: 'wb-title' }, g.name), meta),
            iconBtn('Rename', '✎', () => ((this.editing = g.id), this.render())),
            iconBtn('Delete', '✕', () => ((this.confirming = g.id), (this.editing = ''), this.render()), 'wb-del'),
          );
    // Unnamed copies of one calculator are numbered as in the tab strip: "Microstrip", "Microstrip 2".
    const count = new Map<string, number>();
    for (const t of g.tabs) if (!t.name) count.set(t.calc, (count.get(t.calc) ?? 0) + 1);
    const seen = new Map<string, number>();
    const label = (t: GroupTab) => {
      const title = this.host.titleOf(t.calc) ?? t.calc;
      if (t.name) return t.name;
      const n = (seen.get(t.calc) ?? 0) + 1;
      seen.set(t.calc, n);
      return (count.get(t.calc) ?? 0) > 1 && n > 1 ? `${title} ${n}` : title;
    };
    return h('div', { class: `wb-group${open ? ' open' : ''}` }, head, open ? h('div', { class: 'wb-gtabs' }, ...g.tabs.map((t) => this.groupTabRow(g, t, label(t)))) : null);
  }

  /** One tab inside an unfolded group: opens on its own, can be renamed. */
  private groupTabRow(g: SavedGroup, t: GroupTab, label: string): HTMLElement {
    const title = this.host.titleOf(t.calc);
    const key = `${g.id}/${t.id}`;
    const icon = h('span', { class: 'wb-gtab-icon', 'aria-hidden': 'true' }, this.host.iconOf(t.calc));
    const meta = t.name && title ? h('span', { class: 'wb-meta' }, title) : !title ? h('span', { class: 'wb-meta' }, `${t.calc} (not on this site)`) : null;
    if (this.editing === key) return h('div', { class: 'wb-row wb-gtab editing' }, h('div', { class: 'wb-main' }, icon, this.renameBox(key, label, 60, (v) => renameGroupTab(workbook(), g.id, t.id, v)), meta));
    return h(
      'div',
      { class: 'wb-row wb-gtab' },
      h('button', { class: 'wb-main', type: 'button', disabled: !title, title: title ? 'Open just this tab' : 'This site has no calculator with this id', onclick: () => (this.close(), void this.host.loadGroup([t], false)) }, icon, h('span', { class: 'wb-title' }, label), meta),
      iconBtn('Rename this tab', '✎', () => ((this.editing = key), this.render())),
    );
  }

  /** In-place name box: Enter or leaving it keeps the name, Escape cancels. */
  private renameBox(key: string, value: string, max: number, commit: (name: string) => Workbook): HTMLInputElement {
    const input = h('input', { class: 'wb-rename', value, maxlength: max, 'aria-label': 'Name' });
    const done = (keep: boolean) => {
      if (this.editing !== key) return;
      this.editing = '';
      if (keep) setWorkbook(commit(input.value));
      else this.render();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
    });
    input.addEventListener('blur', () => done(true));
    return input;
  }

  private confirmRow(name: string, extra: string, del: () => void): HTMLElement {
    const cancel = () => ((this.confirming = ''), this.render());
    return h(
      'div',
      { class: 'wb-row confirming', role: 'alertdialog', 'aria-label': `Delete ${name}?` },
      h('span', { class: 'wb-confirm-text' }, 'Delete ', h('b', null, `“${name}”`), `${extra} from the workbook?`),
      h(
        'div',
        { class: 'wb-confirm-btns' },
        h('button', { class: 'btn btn-small wb-cancel', type: 'button', onclick: cancel }, 'Cancel'),
        h('button', { class: 'btn btn-small btn-danger', type: 'button', onclick: () => ((this.confirming = ''), del()) }, 'Delete'),
      ),
    );
  }

  private remove(u: Undo): void {
    this.undo = u;
    this.status = `Deleted “${u.entry.name}”.`;
    setWorkbook(u.kind === 'calc' ? removeSaved(workbook(), u.entry.id) : removeGroup(workbook(), u.entry.id));
    this.render();
  }

  private restore(): void {
    const u = this.undo;
    if (!u) return;
    const wb = workbook();
    const put = <T,>(list: T[], x: T) => [...list.slice(0, Math.max(0, u.at)), x, ...list.slice(Math.max(0, u.at))];
    this.status = `Restored “${u.entry.name}”.`;
    this.undo = null;
    setWorkbook(u.kind === 'calc' ? { ...wb, saved: put(wb.saved, u.entry) } : { ...wb, groups: put(wb.groups, u.entry) });
    this.render();
  }

  private say(msg: string | null): void {
    if (msg == null) return;
    this.status = msg;
    this.undo = null;
    if (!this.el.hidden) this.render();
  }
}

const iconBtn = (label: string, text: string, fn: () => void, cls = '') =>
  h('button', { class: `wb-icon-btn ${cls}`.trim(), type: 'button', title: label, 'aria-label': label, onclick: (e: MouseEvent) => (e.stopPropagation(), fn()) }, text);
