import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every .ts file under src/calculators (including versions/<key>/ folders) */
function calcFiles(dir = 'src/calculators'): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? calcFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('style guide rules that can be checked in the source', () => {
  it('§7a: a drawing with thermal resistances (°C/W, K/W) draws its thermal circuit with thermalLadder', () => {
    const thermal = calcFiles().filter((f) => {
      const src = readFileSync(f, 'utf8');
      return /resistor\(|thermalLadder\(/.test(src) && /°C\/W|K\/W/.test(src) && /Schematic/.test(src);
    });
    expect(thermal.length).toBeGreaterThanOrEqual(4);
    for (const f of thermal) expect(readFileSync(f, 'utf8'), f).toContain('thermalLadder(');
  });
});
