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

  it('§4: section notes never explain ◎ / solving and stay one short sentence', () => {
    const defs = import.meta.glob<Record<string, unknown>>('/src/calculators/*/def.ts', { eager: true });
    const notes: string[] = [];
    const walk = (fields: unknown, at: string) => {
      for (const f of (fields as { kind?: string; title?: string; note?: string; fields?: unknown }[]) ?? []) {
        if (f.kind === 'section' && f.note) notes.push(`${at} · ${f.title}: ${f.note}`);
        if (f.fields) walk(f.fields, at);
      }
    };
    for (const [path, mod] of Object.entries(defs)) {
      const def = Object.values(mod).find((v) => (v as { fields?: unknown })?.fields) as { fields: unknown; defaults: () => unknown } | undefined;
      if (!def) continue;
      walk(typeof def.fields === 'function' ? def.fields(def.defaults()) : def.fields, path.split('/')[3]);
    }
    expect(notes.length).toBeGreaterThan(10);
    expect(notes.length).toBeLessThan(40);
    for (const n of notes) {
      expect(n, n).not.toMatch(/◎|\bclick|unknown/i);
      expect(n.split(': ').slice(1).join(': ').length, n).toBeLessThanOrEqual(140);
    }
  });
});
