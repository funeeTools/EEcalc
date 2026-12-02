/**
 * App shell, four rows: the header (brand, find, workbook, settings) → category tabs, each opening a
 * menu of its calculators that lies over everything below it → the open calculator tabs → the page
 * of the tab on screen.
 *
 * Every calculator opened from a menu, Find or a link opens a fresh copy in a new tab (tabs.ts says
 * where it goes and keeps each tab's inputs), so one calculator can be open several times. The tabs
 * and their inputs are kept in this browser and come back on the next visit. Only one tab's page is
 * built at a time; switching tabs rebuilds the page from that tab's inputs.
 *
 * Besides calculators a tab can hold one of the app's own pages (home/: Home, About). A first visit,
 * and a click on the EEcalc name, shows Home.
 *
 * Save group, at the right end of the tab strip, saves all open calculator tabs to the workbook as
 * one group (workbook-menu.ts); loading a group opens its tabs again.
 *
 * The URL hash names the calculator on screen (#/rf/microstrip-impedance), so every page is
 * linkable; opening such a link opens a new tab. Inputs may be given in the hash query
 * (#/rf/microstrip-impedance?W=0.3mm&solveFor=W) — handy for links and for agents that can only
 * open URLs.
 */

import { CalcController, stateKeyFor, type PageInfo } from '@/core/calc/page';
import { h, clear, debounce, html, storage } from '@/core/ui/dom';
import { currentTheme } from '@/core/ui/theme';
import { settings, updateSettings } from '@/core/settings';
import { renderPlanned } from './planned';
import { SettingsPanel } from './settings-panel';
import { CalcPreview } from './preview';
import { CATEGORIES, type CalcEntry, type Category, findCalc, lookupCalc } from './registry';
import { APP_VERSION } from './version';
import { setWorkbook, touchRecent, workbook } from './workbook';
import { WorkbookMenu, type WorkbookHost } from './workbook-menu';
import { keyTarget } from './keynav';
import { Finder } from './finder';
import { isPage, PAGES, renderPage, type PageId } from './home/pages';
import { addTab, closeTab, groupStarts, loadTabs, pruneTabStores, renameTab, retarget, saveTabs, tabLabels, tabStore, type Tab, type TabSet } from './tabs';

const LAST_CALC_KEY = 'eecalc:lastCalcByCategory';
/** Save group's icon: two tabs stacked */
const GROUP_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M5.5 4.5v-2h4l1 1.5h3.5v7.5h-2"/><path d="M2 6.5h4l1 1.5h4.5v6H2z"/></svg>';
const TABS_KEY = 'eecalc:tabs';

/** The calculator a hash names (links resolved to what they open), with any inputs in its query; null for none. */
function parseHash(): { id: string; query: Record<string, string> } | null {
  // The slug may name another version of a calculator: #/power/voltage-divider@basic
  const m = location.hash.match(/^#\/([\w-]+)(?:\/([\w-]+(?:@[\w.-]+)?))?\/?(?:\?(.*))?$/);
  if (!m) return null;
  const query: Record<string, string> = {};
  if (m[3]) for (const [k, v] of new URLSearchParams(m[3])) query[k] = v;
  if (!m[2] && isPage(m[1])) return { id: m[1], query };
  const cat = CATEGORIES.find((c) => c.id === m[1]);
  if (!cat) return null;
  const hit = findCalc(cat.id, m[2] && findCalc(cat.id, m[2]) ? m[2] : firstCalcFor(cat));
  if (!hit) return null;
  return { id: hit.calc.aliasOf ?? hit.calc.id, query };
}

function firstCalcFor(cat: Category): string {
  const last = storage.get<Record<string, string>>(LAST_CALC_KEY, {})[cat.id];
  if (last && cat.calcs.some((c) => c.slug === last && !c.aliasOf)) return last;
  return (cat.calcs.find((c) => c.load && !c.aliasOf) ?? cat.calcs[0]).slug;
}

/** Registry entry of a calculator id ("cat/slug" or "cat/slug@version") */
function entryOf(id: string): { cat: Category; calc: CalcEntry } | null {
  const i = id.indexOf('/');
  return i > 0 ? findCalc(id.slice(0, i), id.slice(i + 1)) : null;
}

export class Shell {
  private catBar!: HTMLElement;
  /** The drop-down menu of one category's calculators (lies over the tabs and the page) */
  private calcBar!: HTMLElement;
  /** Category whose menu is open, or '' */
  private menuCat = '';
  /** The strip of open calculator tabs */
  private tabBar!: HTMLElement;
  /** Save group, at the right end of the strip */
  private groupBtn!: HTMLButtonElement;
  private tabs: TabSet = { tabs: [], active: '' };
  /** Key of the tab being renamed, or '' */
  private renaming = '';
  /** Inputs of tabs switched away from, so switching back is instant and works with Remember inputs off */
  private tabState = new Map<string, Record<string, any>>();
  /** Key of the tab whose page is built */
  private mountedKey = '';
  private content!: HTMLElement;
  private crumb!: HTMLElement;
  private finder!: Finder;
  private settingsPanel!: SettingsPanel;
  workbookMenu!: WorkbookMenu;
  private preview = new CalcPreview();
  private mountToken = 0;
  /** The running calculator page (null on placeholder pages and with no tab open) */
  controller: CalcController | null = null;
  currentId = '';
  private mounted: Promise<void> = Promise.resolve();

  constructor(private root: HTMLElement) {}

  start(): void {
    this.build();
    const saved = loadTabs(known);
    if (saved) this.tabs = saved;
    pruneTabStores(this.tabs);
    const r = parseHash();
    // A link to a calculator other than the tab on screen opens it in a new tab; a first visit shows Home.
    if (r && isPage(r.id)) this.showPage(r.id, r.query);
    else if (r && (r.id !== this.activeTab()?.calc || Object.keys(r.query).length)) this.openNew(r.id, { query: r.query });
    else if (!saved && !r) this.showPage('home');
    else this.showActive();

    window.addEventListener('hashchange', () => {
      const to = parseHash();
      if (to && isPage(to.id)) this.showPage(to.id, to.query);
      else if (to && (to.id !== this.activeTab()?.calc || Object.keys(to.query).length)) this.openNew(to.id, { query: to.query });
      else this.syncHash();
    });
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.closeMenu();
        this.finder.open();
      }
      if (e.key === 'Escape' && this.menuCat) this.closeMenu();
      // Debug mode: Ctrl+arrows switch the open tab through the calculators (keynav.ts).
      const to = settings().debug ? keyTarget(e, this.currentId) : null;
      if (to) {
        e.preventDefault();
        this.stepTab(to);
      }
    });
    // Another browser window changed the tabs: take its list, keeping this window's tab on screen if still open.
    window.addEventListener('storage', (e) => {
      if (e.key !== TABS_KEY) return;
      const other = loadTabs(known);
      if (!other) return;
      const keep = other.tabs.some((t) => t.key === this.tabs.active);
      this.tabs = { tabs: other.tabs, active: keep ? this.tabs.active : other.active };
      if (keep) this.renderStrip();
      else this.showActive();
    });
    // History: the last calculators used, with their inputs as last left (one entry per calculator).
    const record = debounce((calcId: string) => {
      const ctl = this.controller;
      if (!settings().history || !ctl || ctl.calcId !== calcId) return;
      setWorkbook(touchRecent(workbook(), calcId, ctl.def.version, ctl.state));
    }, 1000);
    window.addEventListener('ee:report', (e) => record((e as CustomEvent<{ calcId: string }>).detail.calcId));
  }

  /** What the workbook needs from the app: the open calculation, and a way to reopen one. */
  readonly workbookHost: WorkbookHost = {
    current: () => {
      const ctl = this.controller;
      if (!ctl) return null;
      return { calc: ctl.calcId, title: displayTitle(lookupCalc(ctl.calcId)?.calc) ?? ctl.title, version: ctl.def.version, inputs: ctl.state };
    },
    // A saved calculation opens as a fresh tab of its own.
    load: async (calc, inputs) => {
      const hit = lookupCalc(calc);
      if (!hit) return;
      this.openNew(hit.calc.id, { state: structuredClone(inputs) });
      await this.mounted;
    },
    titleOf: (calc) => {
      const hit = lookupCalc(calc);
      return hit?.calc.id === calc && hit.calc.load ? displayTitle(hit.calc) : null;
    },
    iconOf: (calc) => entryOf(calc)?.cat.icon ?? '·',
    openCount: () => this.calcTabs().length,
    openTabs: () => {
      const labels = tabLabels(this.tabs, tabTitle);
      return Promise.all(
        this.calcTabs().map(async (t) => {
          const calc = entryOf(t.calc)!.calc;
          const inputs = t.key === this.mountedKey && this.controller ? this.controller.state : this.tabState.get(t.key) ?? storage.get<Record<string, any> | null>(`${tabStore(t.key)}:state`, null) ?? {};
          const graph = storage.get<string>(`${tabStore(t.key)}:graph`, '');
          const calcVersion = (await calc.load!()).default.def.version;
          return { label: labels.get(t.key) ?? t.calc, tab: { calc: t.calc, calcVersion, inputs: structuredClone(inputs), ...(t.name ? { name: t.name } : {}), ...(graph ? { graph } : {}) } };
        }),
      );
    },
    // A group's tabs open after the open ones, by the usual placing rules; the first of them shows.
    loadGroup: async (tabs, replace) => {
      if (replace) {
        for (const t of this.calcTabs()) this.closeStores(t.key);
        const pages = this.tabs.tabs.filter((t) => isPage(t.calc));
        this.tabs = { tabs: pages, active: pages.some((t) => t.key === this.tabs.active) ? this.tabs.active : pages[0]?.key ?? '' };
      }
      let first = '';
      let opened = 0;
      for (const g of tabs) {
        const hit = lookupCalc(g.calc);
        if (!hit?.calc.load) continue;
        const { set, tab } = addTab(this.tabs, hit.calc.id, g.name);
        this.tabs = set;
        this.seed(tab.key, structuredClone(g.inputs) as Record<string, any>);
        if (g.graph) storage.set(`${tabStore(tab.key)}:graph`, g.graph);
        first ||= tab.key;
        opened++;
      }
      if (first) this.tabs = { ...this.tabs, active: first };
      this.showActive();
      await this.mounted;
      return opened;
    },
  };

  /** Open tabs that hold a calculator (not one of the app's pages, nor a planned page) */
  private calcTabs(): Tab[] {
    return this.tabs.tabs.filter((t) => !!entryOf(t.calc)?.calc.load);
  }

  /**
   * Show a calculator and resolve once it is mounted (the API): the tab on screen if it holds that
   * calculator, else its first open tab, else a new tab starting from the calculator's last-used inputs.
   */
  async open(id: string): Promise<void> {
    if (this.activeTab()?.calc !== id) {
      const t = this.tabs.tabs.find((x) => x.calc === id);
      if (t) this.activate(t.key);
      else this.openNew(id, { state: (settings().remember ? storage.get<Record<string, any> | null>(stateKeyFor(id), null) : null) ?? undefined });
    }
    await this.mounted;
  }

  /** Show one of the app's pages: its open tab, else a new one. */
  showPage(id: PageId, query: Record<string, string> = {}): void {
    const t = this.tabs.tabs.find((x) => x.calc === id);
    if (!t) return this.openNew(id, { query });
    this.tabs = { ...this.tabs, active: t.key };
    this.showActive(query);
  }

  /** Open a calculator in a new tab (fresh inputs unless `state` is given; `query` applies URL inputs). */
  openNew(id: string, o: { query?: Record<string, string>; state?: Record<string, any>; name?: string } = {}): void {
    const { set, tab } = addTab(this.tabs, id, o.name);
    this.tabs = set;
    if (o.state) this.seed(tab.key, o.state);
    this.showActive(o.query);
  }

  /** Give a new tab its starting inputs, stored at once so they survive a reload before any edit. */
  private seed(key: string, state: Record<string, any>): void {
    this.tabState.set(key, state);
    if (settings().remember) storage.set(`${tabStore(key)}:state`, state);
  }

  private activeTab(): Tab | undefined {
    return this.tabs.tabs.find((t) => t.key === this.tabs.active);
  }

  private activate(key: string): void {
    if (key === this.tabs.active && this.mountedKey === key) return;
    this.tabs = { ...this.tabs, active: key };
    this.showActive();
  }

  private closeTabKey(key: string): void {
    this.closeStores(key);
    const wasActive = key === this.tabs.active;
    this.tabs = closeTab(this.tabs, key);
    if (wasActive) this.showActive();
    else this.saveAndRenderStrip();
  }

  /** Copy the tab on screen: same calculator, same inputs and graph, placed after its other copies. */
  private copyTab(key: string): void {
    const src = this.tabs.tabs.find((t) => t.key === key);
    if (!src) return;
    const state = key === this.mountedKey && this.controller ? this.controller.state : this.tabState.get(key);
    const { set, tab } = addTab(this.tabs, src.calc, src.name ? `${src.name} (copy)` : undefined);
    this.tabs = set;
    if (state) this.seed(tab.key, structuredClone(state));
    const graph = storage.get<string>(`${tabStore(key)}:graph`, '');
    if (graph) storage.set(`${tabStore(tab.key)}:graph`, graph);
    this.showActive();
  }

  /** Debug stepping: the tab on screen switches to another calculator, with fresh inputs. */
  private stepTab(id: string): void {
    const step = retarget(this.tabs, this.tabs.active, id);
    if (!step) return this.openNew(id);
    this.closeStores(this.tabs.active);
    this.tabs = step.set;
    this.showActive();
  }

  /** Forget a tab's inputs and graph choice */
  private closeStores(key: string): void {
    this.tabState.delete(key);
    storage.remove(`${tabStore(key)}:state`);
    storage.remove(`${tabStore(key)}:graph`);
  }

  /** Bring the page in line with the active tab: strip, menu, hash, title, then build the page. */
  private showActive(query: Record<string, string> = {}): void {
    this.closeMenu();
    this.saveAndRenderStrip();
    this.syncHash();
    const hit = this.activeTab() && entryOf(this.activeTab()!.calc);
    if (hit) {
      const last = storage.get<Record<string, string>>(LAST_CALC_KEY, {});
      last[hit.cat.id] = hit.calc.slug;
      storage.set(LAST_CALC_KEY, last);
    }
    clear(this.crumb);
    const name = hit ? displayTitle(hit.calc)! : '';
    if (hit) this.crumb.append(h('span', { class: 'crumb-cat' }, `${hit.cat.title} › `), h('span', { class: 'crumb-calc' }, name));
    const page = this.activeTab()?.calc;
    const label = hit ? tabLabels(this.tabs, tabTitle).get(this.tabs.active) : page && isPage(page) && page !== 'home' ? PAGES[page].title : '';
    document.title = label ? `${label} · EEcalc` : 'EEcalc';
    this.mounted = this.mount(query);
  }

  /** The hash names the calculator on screen (replaced, so tab switches add no history). */
  private syncHash(): void {
    const t = this.activeTab();
    const want = t ? `#/${t.calc}` : '#/';
    if (location.hash !== want) history.replaceState(null, '', want);
  }

  private saveAndRenderStrip(): void {
    saveTabs(this.tabs);
    this.renderStrip();
  }

  private build(): void {
    this.catBar = h('nav', { class: 'cat-tabs', 'aria-label': 'Categories' });
    this.calcBar = h('nav', { class: 'calc-tabs', 'aria-label': 'Calculators', hidden: true });
    this.tabBar = h('div', { class: 'open-tabs', role: 'tablist', 'aria-label': 'Open calculators' });
    this.groupBtn = h(
      'button',
      { class: 'group-btn', type: 'button', onclick: () => void this.workbookMenu.saveGroupFrom(this.groupBtn) },
      h('span', { class: 'group-icon', 'aria-hidden': 'true' }, html(GROUP_ICON)),
      h('span', { class: 'group-label' }, 'Save group'),
    );
    this.content = h('main', { class: 'content' });
    this.crumb = h('span', { class: 'crumb' });
    this.finder = new Finder((id) => this.openNew(lookupCalc(id)?.calc.id ?? id));
    this.workbookMenu = new WorkbookMenu(this.workbookHost);
    this.settingsPanel = new SettingsPanel(this.workbookHost);
    const themeBtn = h('button', {
      class: 'hdr-icon-btn theme-btn',
      type: 'button',
      'aria-label': 'Toggle dark mode',
      onclick: () => updateSettings({ theme: currentTheme() === 'dark' ? 'light' : 'dark' }),
    });
    const syncThemeBtn = () => {
      const dark = currentTheme() === 'dark';
      themeBtn.textContent = dark ? '☀' : '☾';
      themeBtn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    };
    syncThemeBtn();
    window.addEventListener('ee:theme', syncThemeBtn);

    const header = h(
      'header',
      { class: 'app-header' },
      h(
        'div',
        { class: 'brand-row' },
        h('a', { class: 'brand', href: '#/home', title: 'Home', onclick: (e: MouseEvent) => { e.preventDefault(); this.showPage('home'); } }, h('span', { class: 'brand-mark' }, 'EE'), h('span', { class: 'brand-name' }, 'EEcalc'), h('span', { class: 'brand-version', title: `EEcalc version ${APP_VERSION} (calculators carry their own version)` }, `v${APP_VERSION}`)),
        this.crumb,
        themeBtn,
        h('a', { class: 'ai-btn', href: './ai.html', target: '_blank', title: 'How AI agents can drive EEcalc (window.eeCalc)' }, 'AI API'),
        h(
          'button',
          { class: 'finder-btn', type: 'button', onclick: () => this.finder.open(), title: 'Find a calculator (Ctrl+K); it opens in a new tab.' },
          h('span', { class: 'finder-icon' }, '⌕'),
          h('span', { class: 'finder-label' }, 'Find calculator…'),
          h('kbd', null, 'Ctrl K'),
        ),
        this.workbookMenu.button,
        h('button', { class: 'hdr-icon-btn settings-btn', type: 'button', title: 'Settings', 'aria-label': 'Settings', onclick: () => this.settingsPanel.open() }, '⚙'),
        this.workbookMenu.el,
      ),
      // The menu hangs from the category row, so it lies over the open tabs as well as the page.
      h('div', { class: 'cat-wrap' }, this.catBar, this.calcBar),
      h('div', { class: 'tabs-row' }, this.tabBar, h('div', { class: 'tabs-tools' }, this.groupBtn)),
    );
    this.root.append(header, this.content, this.finder.el, this.settingsPanel.el, this.preview.el);
    // Draw the hover cards' diagrams as soon as the mouse comes near the tab strip.
    this.calcBar.addEventListener('pointerenter', () => this.preview.warm(CATEGORIES.find((c) => c.id === this.menuCat)?.calcs ?? []));

    for (const cat of CATEGORIES) {
      const ready = cat.calcs.filter((c) => c.load).length;
      this.catBar.appendChild(
        h(
          'a',
          {
            class: 'cat-tab',
            href: `#/${cat.id}`,
            dataset: { cat: cat.id },
            title: `${cat.title} · ${ready} ready / ${cat.calcs.length}`,
            'aria-haspopup': 'true',
            'aria-expanded': 'false',
            // A plain click opens the menu; ctrl/middle-click still follows the link.
            onclick: (e: MouseEvent) => {
              if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (this.menuCat === cat.id) this.closeMenu();
              else this.openMenu(cat.id);
            },
          },
          h('span', { class: 'cat-icon' }, cat.icon),
          h('span', { class: 'cat-label-long' }, cat.title),
          h('span', { class: 'cat-label-short' }, cat.short),
          h('span', { class: 'cat-caret', 'aria-hidden': 'true' }, '▾'),
        ),
      );
    }
    // Close the menu on a click anywhere outside it and the category tabs.
    document.addEventListener('click', (e) => {
      const t = e.target as Node;
      if (this.menuCat && !this.calcBar.contains(t) && !this.catBar.contains(t)) this.closeMenu();
    });
  }

  /** The strip of open tabs. Only the tab on screen shows its rename / copy / close buttons. */
  private renderStrip(): void {
    clear(this.tabBar);
    const n = this.calcTabs().length;
    this.groupBtn.disabled = !n;
    this.groupBtn.title = n ? `Save the ${n} open calculator tab${n === 1 ? '' : 's'} to the workbook as one group` : 'Open some calculators to save them as a group';
    if (!this.tabs.tabs.length) {
      this.tabBar.appendChild(h('span', { class: 'otab-empty' }, 'No calculator open. Pick one from a category above.'));
      return;
    }
    const labels = tabLabels(this.tabs, tabTitle);
    const starts = groupStarts(this.tabs);
    let activeEl: HTMLElement | null = null;
    for (const t of this.tabs.tabs) {
      const hit = entryOf(t.calc);
      const page = isPage(t.calc) ? PAGES[t.calc] : null;
      const on = t.key === this.tabs.active;
      const label = labels.get(t.key)!;
      const btn = (icon: string, title: string, fn: () => void) =>
        h('button', { class: 'otab-btn', type: 'button', title, 'aria-label': title, onclick: (e: MouseEvent) => { e.stopPropagation(); fn(); } }, icon);
      const text = this.renaming === t.key ? this.renameBox(t, label) : h('span', { class: 'otab-label' }, label);
      const el = h(
        'div',
        {
          class: `otab${on ? ' active' : ''}${starts.has(t.key) ? ' group-start' : ''}`,
          role: 'tab',
          tabindex: on ? 0 : -1,
          'aria-selected': String(on),
          title: hit ? `${hit.cat.title} › ${displayTitle(hit.calc)}${t.name ? ` (“${t.name}”)` : ''}` : page?.title ?? t.calc,
          onclick: () => this.activate(t.key),
          ondblclick: () => !page && this.startRename(t.key),
          onkeydown: (e: KeyboardEvent) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') this.focusNeighbour(e.currentTarget as HTMLElement, e.key === 'ArrowRight' ? 1 : -1);
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              this.activate(t.key);
            }
            if (e.key === 'F2' && on) this.startRename(t.key);
            if (e.key === 'Delete' && on) this.closeTabKey(t.key);
          },
          // Middle-click closes, as in a browser.
          onauxclick: (e: MouseEvent) => e.button === 1 && this.closeTabKey(t.key),
          onmousedown: (e: MouseEvent) => e.button === 1 && e.preventDefault(),
        },
        hit || page ? h('span', { class: 'otab-cat', 'aria-hidden': 'true' }, hit?.cat.icon ?? page!.icon) : null,
        text,
        on && this.renaming !== t.key
          ? page
            ? h('span', { class: 'otab-btns' }, btn('✕', 'Close this tab', () => this.closeTabKey(t.key)))
            : h('span', { class: 'otab-btns' }, btn('✎', 'Rename this tab', () => this.startRename(t.key)), btn('⧉', 'Copy this tab (same inputs)', () => this.copyTab(t.key)), btn('✕', 'Close this tab', () => this.closeTabKey(t.key)))
          : null,
      );
      if (on) activeEl = el;
      this.tabBar.appendChild(el);
    }
    if (activeEl) requestAnimationFrame(() => revealInStrip(this.tabBar, activeEl!));
  }

  private focusNeighbour(el: HTMLElement, dir: 1 | -1): void {
    const next = (dir > 0 ? el.nextElementSibling : el.previousElementSibling) as HTMLElement | null;
    if (!next) return;
    el.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }

  private startRename(key: string): void {
    if (key !== this.tabs.active) return;
    this.renaming = key;
    this.renderStrip();
  }

  /** In-place name box: Enter or leaving it keeps the name, Escape cancels, an empty name restores the calculator's. */
  private renameBox(t: Tab, label: string): HTMLInputElement {
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      this.renaming = '';
      if (keep) this.tabs = renameTab(this.tabs, t.key, box.value);
      this.saveAndRenderStrip();
      if (t.key === this.mountedKey) this.controller?.setTabName(this.activeTab()?.name);
      const l = tabLabels(this.tabs, tabTitle).get(this.tabs.active);
      if (l) document.title = `${l} · EEcalc`;
    };
    const box = h('input', {
      class: 'otab-rename',
      value: label,
      maxlength: 60,
      'aria-label': 'Tab name',
      onkeydown: (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      },
      onblur: () => finish(true),
      onclick: (e: MouseEvent) => e.stopPropagation(),
      ondblclick: (e: MouseEvent) => e.stopPropagation(),
    });
    requestAnimationFrame(() => {
      box.focus();
      box.select();
    });
    return box;
  }

  private openMenu(catId: string): void {
    this.menuCat = catId;
    this.renderMenu();
    this.calcBar.hidden = false;
    this.syncCatTabs();
  }

  private closeMenu(): void {
    if (!this.menuCat) return;
    this.menuCat = '';
    this.calcBar.hidden = true;
    this.preview.hide();
    this.syncCatTabs();
  }

  private syncCatTabs(): void {
    for (const a of this.catBar.querySelectorAll<HTMLElement>('.cat-tab')) {
      const open = a.dataset.cat === this.menuCat;
      a.classList.toggle('open', open);
      a.setAttribute('aria-expanded', String(open));
    }
  }

  /** Fill the menu with the open category's calculators: ready ones as buttons, planned ones folded away. Each opens a new tab. */
  private renderMenu(): void {
    const cat = CATEGORIES.find((c) => c.id === this.menuCat);
    clear(this.calcBar);
    this.preview.hide();
    if (!cat) return;
    // The calculator on screen is marked (another version marks its default).
    const cur = this.activeTab()?.calc.split('@')[0] ?? '';
    const ready = cat.calcs.filter((c) => c.load);
    const planned = cat.calcs.filter((c) => !c.load);
    // A plain click opens a new tab here; ctrl/middle-click still follows the link (a new browser tab).
    const pick = (id: string) => (e: MouseEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      this.closeMenu();
      this.openNew(id);
    };
    const tab = (c: CalcEntry) => {
      const a = h('a', { class: `calc-tab${c.load ? '' : ' planned'}${c.id === cur ? ' active' : ''}`, href: `#/${c.aliasOf ?? c.id}`, 'aria-label': c.title, title: c.aliasOf ? c.blurb : '', onclick: pick(c.aliasOf ?? c.id) }, c.tab ?? c.title, c.aliasOf ? h('span', { class: 'calc-tab-link', 'aria-hidden': 'true' }, ' ↗') : null);
      this.preview.attach(a, c);
      return a;
    };
    for (const c of ready) this.calcBar.appendChild(tab(c));
    if (planned.length) {
      const list = h('div', { class: 'planned-list', hidden: true });
      for (const c of planned) list.appendChild(h('a', { class: `planned-item${c.id === cur ? ' active' : ''}`, href: `#/${c.id}`, onclick: pick(c.id) }, c.title));
      const sum = h('button', {
        class: 'calc-tab planned-sum',
        type: 'button',
        'aria-expanded': 'false',
        onclick: () => {
          list.hidden = !list.hidden;
          sum.setAttribute('aria-expanded', String(!list.hidden));
          sum.textContent = `Planned (${planned.length}) ${list.hidden ? '▾' : '▴'}`;
        },
      }, `Planned (${planned.length}) ▾`);
      this.calcBar.append(sum, list);
    }
  }

  private async mount(query: Record<string, string> = {}): Promise<void> {
    const token = ++this.mountToken;
    // Keep the inputs of the tab being left, for switching back.
    if (this.controller && this.mountedKey && this.tabs.tabs.some((t) => t.key === this.mountedKey)) this.tabState.set(this.mountedKey, structuredClone(this.controller.state));
    this.controller?.destroy();
    this.controller = null;
    const tab = this.activeTab();
    this.mountedKey = tab?.key ?? '';
    const found = tab && entryOf(tab.calc);
    this.currentId = found ? found.calc.id : '';
    if (tab && isPage(tab.calc)) {
      clear(this.content);
      this.content.appendChild(
        renderPage(tab.calc, query, {
          find: () => this.finder.open(),
          openCalc: (id) => this.openNew(lookupCalc(id)?.calc.id ?? id),
          showPage: (id) => this.showPage(id),
        }),
      );
      return;
    }
    if (!tab || !found) {
      clear(this.content);
      this.content.appendChild(renderEmpty(() => this.finder.open()));
      return;
    }
    const { cat, calc } = found;
    if (!calc.load) {
      clear(this.content);
      this.content.appendChild(renderPlanned(cat, calc));
      return;
    }
    this.content.classList.add('loading');
    try {
      const mod = (await calc.load()).default;
      if (token !== this.mountToken) return;
      this.controller = new CalcController(this.content, calc.id, calc.title, mod, query, {
        ...pageInfo(calc),
        onSave: (from) => this.workbookMenu.saveFrom(from),
        store: tabStore(tab.key),
        state: this.tabState.get(tab.key),
        tabName: tab.name,
      });
      // Inputs given in a link become the tab's own (stored now, as the hash drops them).
      if (Object.keys(query).length) this.controller.replaceState(this.controller.state);
    } catch (err) {
      clear(this.content);
      this.content.appendChild(h('div', { class: 'error-card' }, h('h2', null, 'Could not load this calculator'), h('pre', null, String(err))));
      console.error(err);
    } finally {
      if (token === this.mountToken) this.content.classList.remove('loading');
    }
  }
}

/** The page with no tab open */
function renderEmpty(find: () => void): HTMLElement {
  return h(
    'div',
    { class: 'tabs-empty' },
    h('h2', null, 'No calculator open'),
    h('p', null, 'Pick a category above to open one of its calculators in a new tab, or find one by name.'),
    h('button', { class: 'btn', type: 'button', onclick: find }, '⌕ Find calculator…'),
  );
}

/** Tabs may hold a calculator or one of the app's pages */
const known = (id: string): boolean => isPage(id) || !!entryOf(id);

/** A tab's name: the calculator's short menu label, with the version for a non-default version */
function tabTitle(id: string): string {
  if (isPage(id)) return PAGES[id].title;
  const c = entryOf(id)?.calc;
  if (!c) return id;
  return c.baseId ? `${c.tab ?? c.title} (${c.versionLabel})` : c.tab ?? c.title;
}

/** "Voltage Divider", or "Voltage Divider (Basic)" for a version other than the default */
function displayTitle(calc: CalcEntry | undefined): string | null {
  if (!calc) return null;
  return calc.baseId ? `${calc.title} (${calc.versionLabel})` : calc.title;
}

/** What the title bar's version menu needs: this version's name and the other versions. */
function pageInfo(calc: CalcEntry): PageInfo {
  if (!calc.versions?.length) return {};
  return {
    versionLabel: calc.versionLabel,
    isDefault: !calc.baseId,
    versions: calc.versions.map((v) => ({ id: v.id, label: v.versionLabel ?? v.title, isDefault: !v.baseId, version: async () => (await v.load!()).default.def.version })),
  };
}

/** Horizontally scroll a tab strip so `el` is visible — without scrolling the page. */
function revealInStrip(strip: HTMLElement, el: HTMLElement): void {
  if (strip.scrollWidth <= strip.clientWidth) return;
  const left = el.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
  if (left < strip.scrollLeft || left + el.offsetWidth > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = left - (strip.clientWidth - el.offsetWidth) / 2;
  }
}
