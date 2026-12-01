/** Writes src/app/search-terms.ts (see search-terms-lib.ts). Run: npx vite-node scripts/gen-search-terms.ts */
import { writeFileSync } from 'node:fs';
import { collectTerms, termsFile, TERMS_FILE } from './search-terms-lib';

const terms = await collectTerms();
writeFileSync(TERMS_FILE, termsFile(terms));
console.log(`${TERMS_FILE}: ${Object.keys(terms).length} calculators, ${Object.values(terms).reduce((n, s) => n + s.split(' ').length, 0)} words`);
