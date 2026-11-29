/** Shared fuzz helper for the R4 RF passive-structure tests (Wilkinson, coupler, balun, mitered bend). */

import { expect } from 'vitest';
import { runCompute } from '@/core/calc/page';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

type Num = { key: string; min: number; max: number; integer?: boolean };
type Sel = { key: string; options: unknown[] };

export function collect(fields: FieldSpec[], nums: Num[] = [], sels: Sel[] = []): { nums: Num[]; sels: Sel[] } {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') collect(f.fields, nums, sels);
    else if (f.kind === 'number' && !f.output) nums.push({ key: f.key, min: f.min ?? 0, max: f.max ?? 1, integer: f.integer });
    else if (f.kind === 'select') sels.push({ key: f.key, options: f.options.map((o: any) => (typeof o === 'object' ? o.value : o)) });
  }
  return { nums, sels };
}

export const BAD = /NaN|undefined|Infinity|\[object/;

/** n random states over each field's range and every option, through runCompute. Returns how many were ok. */
export function fuzz(def: CalcDef<any>, n: number, seed: number, tweak?: (s: Record<string, any>, rnd: () => number) => void): number {
  const { nums, sels } = collect(def.fields);
  let x = seed;
  const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const s: Record<string, any> = { ...def.defaults() };
    for (const f of nums) {
      let v = f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd() ** 3;
      if (f.integer) v = Math.round(v);
      s[f.key] = v;
    }
    for (const f of sels) s[f.key] = f.options[Math.floor(rnd() * f.options.length)];
    if (def.solve) s.solveFor = def.solve.options[i % def.solve.options.length].key;
    tweak?.(s, rnd);
    let r!: CalcReport;
    expect(() => (r = runCompute(def, s))).not.toThrow();
    if (!r.ok) {
      expect(r.error, JSON.stringify(s)).toBeTruthy();
      expect(r.error).not.toMatch(BAD);
      expect(r.errorDetail?.length ?? 0).toBeGreaterThan(0);
      expect(r.error).not.toMatch(/could not be calculated/);
      continue;
    }
    ok++;
    for (const it of r.results) {
      if (typeof it.value === 'number') expect(Number.isFinite(it.value), `${it.key} ${JSON.stringify(s)}`).toBe(true);
      expect(it.display, it.key).not.toMatch(BAD);
    }
    for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(BAD);
    for (const g of r.graphs) for (const se of g.series ?? []) for (const y of se.y) expect(Number.isFinite(y), `${g.id}/${se.label}`).toBe(true);
    const again = runCompute(def, { ...s });
    expect(again.ok).toBe(true);
  }
  return ok;
}

export const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
export const rel = (a: number, b: number) => Math.abs(a / b - 1);
