/**
 * Shared test suite for the linear converter pages built on src/calculators/resistance-units/kit.ts.
 * Each calc-<dir>.test.ts calls `converterSuite(spec, def)` and adds its own published values and errors.
 */
import { describe, expect, it } from 'vitest';
import type { CalcDef } from '@/core/calc/types';
import { runCompute } from '@/core/calc/page';
import { type ConverterSpec, type ConvState, convertUnit, unitOf } from '@/calculators/resistance-units/kit';

export type Rep = ReturnType<CalcDef<ConvState>['compute']>;
export const val = (r: Rep, k: string) => r.results.find((x) => x.key === k)?.value as number | null;

/** mulberry32: small seeded PRNG so the fuzz run is reproducible */
export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fieldsOf(def: CalcDef<ConvState>): any[] {
  return def.fields.flatMap((f: any) => (f.kind === 'section' ? f.fields : [f]));
}

/** A published conversion line: 1 `from` = `factor` `to` (exact: equal to the last bit; else to `digits` significant digits). */
export interface PublishedLine {
  source: string;
  from: string;
  to: string;
  factor: number;
  exact?: boolean;
  digits?: number;
}

export function converterSuite(spec: ConverterSpec, def: CalcDef<ConvState>, published: PublishedLine[] = []): void {
  const run = (given: string, x: number) => def.compute({ ...def.defaults(), given, [given]: x });
  const fields = fieldsOf(def);

  describe(`${spec.id}: converter kit checks`, () => {
    it('every example computes; the first equals the defaults', () => {
      const ex = def.examples!;
      expect(ex[0].id).toBe('default');
      expect(def.compute({ ...def.defaults(), ...ex[0].state } as ConvState)).toEqual(def.compute(def.defaults()));
      for (const e of ex) {
        const r = def.compute({ ...def.defaults(), ...e.state } as ConvState);
        expect(r.ok, e.id).toBe(true);
        expect(r.warnings, e.id).toEqual([]);
      }
    });

    it('every unit is a ◎ row with 12 digits and a limitNote; every unit appears in exactly one section', () => {
      expect(fields.map((f) => f.key).sort()).toEqual(spec.units.map((u) => u.key).sort());
      for (const f of fields) {
        expect(f.solvable && f.digits === 12 && !!f.limitNote && !!f.help, f.key).toBe(true);
        expect(f.label.length, f.key).toBeLessThanOrEqual(22);
      }
    });

    it('round trip: each row fed back as the input reproduces the value (1e-12)', () => {
      const g = rng(7);
      for (let i = 0; i < 12; i++) {
        const base = def.compute(def.defaults());
        // a random typed value in the default row, then every other row back
        const u0 = def.defaults().given;
        const x = (def.defaults()[u0] as number) * 10 ** (g() * 4 - 2);
        const r0 = run(u0, x);
        expect(r0.ok).toBe(true);
        for (const u of spec.units) {
          const v = val(r0, u.key);
          if (v === null) continue;
          const back = run(u.key, v);
          expect(back.ok, `${u.key}`).toBe(true);
          expect(Math.abs((val(back, u0) as number) / x - 1), `${x} via ${u.key}`).toBeLessThan(1e-12);
        }
        expect(base.ok).toBe(true);
      }
    });

    it('the ◎ handover: clicking the input row’s own ◎ moves the input to another row', () => {
      const s: any = def.defaults();
      const f = fields.find((x) => x.key === s.given);
      f.onSolve(s, s);
      expect(s.given).not.toBe(def.defaults().given);
      expect(spec.handover).toContain(s.given);
    });

    it('physics sanity: rows of the same dimension scale with the input, reciprocal rows scale inversely', () => {
      const u0 = def.defaults().given;
      const a = run(u0, 2);
      const b = run(u0, 6);
      const d0 = unitOf(spec, u0)!.dim ?? 'main';
      for (const u of spec.units) {
        const ratio = (val(b, u.key) as number) / (val(a, u.key) as number);
        expect(ratio, u.key).toBeCloseTo((u.dim ?? 'main') === d0 ? 3 : 1 / 3, 12);
      }
      for (const u of spec.units) expect(convertUnit(1, u, u)).toBe(1);
    });

    it('fuzz: 400 random states through runCompute never throw, stay finite or null, and recompute stably', () => {
      const g = rng(4242);
      for (let i = 0; i < 400; i++) {
        const f = fields[Math.floor(g() * fields.length)];
        const pick = g();
        let x: number;
        if (pick < 0.05) x = 0;
        else if (pick < 0.1) x = f.max;
        else if (pick < 0.15) x = f.min;
        else {
          const top = Math.log10(f.max);
          x = 10 ** (top - g() * 30);
          if (spec.negative && g() < 0.4) x = -x;
        }
        const st: any = { ...def.defaults(), given: f.key, [f.key]: x };
        let r!: Rep;
        expect(() => (r = runCompute(def as any, st)), `${f.key}=${x}`).not.toThrow();
        if (!r.ok) {
          expect(r.errorDetail?.length, `${f.key}=${x}: ${r.error}`).toBeGreaterThan(0);
          continue;
        }
        for (const it of r.results) {
          if (typeof it.value === 'number') expect(Number.isFinite(it.value), `${f.key}=${x} ${it.key}`).toBe(true);
          expect(/NaN|undefined|Infinity|\[object/.test(it.display), `${f.key}=${x} ${it.key}: ${it.display}`).toBe(false);
          expect(/\d-|e-|^-/.test(it.display), `ASCII minus in ${it.display}`).toBe(false);
          // solved values written back stay inside their field's limits
          const ff = fields.find((q) => q.key === it.key);
          if (ff && it.solved && typeof it.value === 'number') expect(it.value >= ff.min - 1e-9 * Math.abs(it.value) && it.value <= ff.max + 1e-9 * Math.abs(it.value), `${it.key} = ${it.value}`).toBe(true); // the core's tolerance
        }
        expect(/NaN|undefined|Infinity/.test(r.summary ?? '')).toBe(false);
        for (const gr of r.graphs) for (const s of gr.series ?? []) expect(s.y.every((v) => Number.isFinite(v)), gr.id).toBe(true);
        const again = runCompute(def as any, { ...st });
        expect(again.results.map((q) => q.display)).toEqual(r.results.map((q) => q.display));
      }
    });

    it('errors: not a number, unknown unit, out of range', () => {
      const u = spec.units.find((q) => q.key === def.defaults().given)!;
      const r1 = run(u.key, Number.NaN);
      expect(r1.ok).toBe(false);
      expect(r1.error).toBe(`${u.name} is not a number.`);
      const r2 = def.compute({ ...def.defaults(), given: 'furlong' });
      expect(r2.error).toBe('Unknown input unit "furlong".');
      expect(r2.errorDetail?.length).toBeGreaterThan(0);
      const f = fields.find((q) => q.key === u.key);
      const r3 = run(u.key, f.max * 10);
      expect(r3.ok).toBe(false);
      expect(r3.error).toMatch(/^.+ \(.+\) (is more than the largest value|is beyond the largest size) this page converts \(.+\)\.$/);
      // review 2026-11-30: no plain 10-digit runs, no doubled brackets, a unit on the value, a 3-item explanation
      expect(r3.error).not.toMatch(/\d{7}|\)\s*\(/);
      expect(r3.error).toContain(` ${u.sym})`);
      expect(r3.errorDetail).toHaveLength(3);
      if (!spec.negative) {
        const r4 = run(u.key, -2);
        expect(r4.error).toBe(`${(u.dim ?? 'main') === 'recip' ? spec.recip!.quantity : spec.quantity} cannot be negative (−2 ${u.sym}).`);
        expect(r4.errorDetail).toHaveLength(3);
      }
    });

    it('summary keeps the input row’s label as written (capitals and the bracketed part)', () => {
      for (const u of spec.units) expect(run(u.key, 1).summary?.endsWith(` · input in ${u.name}`), u.key).toBe(true);
    });

    if (published.length)
      it('published conversion factors (independent of the page’s own unit table)', () => {
        for (const p of published) {
          const v = val(run(p.from, 1), p.to) as number;
          if (p.exact) expect(v, `${p.source}: ${p.from} → ${p.to}`).toBe(p.factor);
          else expect(Math.abs(v / p.factor - 1), `${p.source}: ${p.from} → ${p.to} = ${v}`).toBeLessThan(0.5 * 10 ** (1 - (p.digits ?? 7)));
        }
      });

    it('the diagram scale and ticks are consistent', () => {
      expect(spec.scale[1]).toBeGreaterThan(spec.scale[0]);
      for (const [v] of spec.ticks) expect(Math.log10(v) >= spec.scale[0] - 1e-9 && Math.log10(v) <= spec.scale[1] + 1e-9, String(v)).toBe(true);
    });
  });
}
