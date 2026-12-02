/**
 * The app's own pages, opened in tabs like calculators: Home (the front page) and About.
 * Their ids have no "/" (calculator ids always do), so tabs.ts keeps them at the front of the strip.
 */

import { renderHome } from './home';
import { renderAbout } from './about';

export const PAGES = {
  home: { title: 'Home', icon: '⌂' },
  about: { title: 'About', icon: 'ⓘ' },
} as const;

export type PageId = keyof typeof PAGES;

export const isPage = (id: string): id is PageId => Object.prototype.hasOwnProperty.call(PAGES, id);

/** What a page may ask of the app */
export interface PageCtx {
  /** Open the Find overlay */
  find(): void;
  /** Open a calculator in a new tab */
  openCalc(id: string): void;
  showPage(id: PageId): void;
}

export function renderPage(id: PageId, query: Record<string, string>, ctx: PageCtx): HTMLElement {
  return id === 'home' ? renderHome(ctx, query) : renderAbout(ctx);
}
