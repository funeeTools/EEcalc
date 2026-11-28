import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_CALCS } from '@/app/registry';

describe('public/llms.txt (the AI agents\' entry point)', () => {
  it('lists every ready calculator: run `python3 scripts/gen-llms.py` after adding one', () => {
    const txt = readFileSync('public/llms.txt', 'utf8');
    for (const { calc } of ALL_CALCS.filter((x) => x.calc.load)) expect(txt, calc.id).toContain(`- ${calc.id} — `);
  });
});
