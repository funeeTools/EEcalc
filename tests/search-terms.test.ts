import { describe, expect, it } from 'vitest';
import { TERMS } from '@/app/search-terms';
import { collectTerms } from '../scripts/search-terms-lib';

describe('src/app/search-terms.ts (the words on each calculator\'s page, for Find)', () => {
  it('is up to date: run `npm run gen:search` after adding or changing a calculator', async () => {
    const fresh = await collectTerms();
    expect(Object.keys(TERMS).sort()).toEqual(Object.keys(fresh).sort());
    for (const [id, words] of Object.entries(fresh)) expect(TERMS[id], id).toBe(words);
  }, 120_000);
});
