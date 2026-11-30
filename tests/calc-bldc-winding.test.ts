import { describe, expect, it } from 'vitest';
import { def, type WindingState } from '@/calculators/bldc-winding/def';
import { cogging, layout } from '@/calculators/bldc-winding/model';
import { RPM } from '@/calculators/dc-motor-speed/model';
import { runCompute } from '@/core/calc/page';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const D = def.defaults;
const run = (p: Partial<WindingState>) => def.compute({ ...D(), ...p });

describe('BLDC winding: published winding factors (El-Refaie 2010 tables; Hendershot & Miller)', () => {
  const table: [number, number, 'double' | 'single', number][] = [
    [9, 6, 'double', 0.866], [12, 8, 'double', 0.866], [12, 10, 'double', 0.933], [12, 14, 'double', 0.933],
    [9, 8, 'double', 0.945], [9, 10, 'double', 0.945], [18, 16, 'double', 0.945], [24, 22, 'double', 0.949], [12, 10, 'single', 0.966], [12, 14, 'single', 0.966],
  ];
  for (const [Q, P, L, kw] of table)
    it(`${Q} slots / ${P} poles, ${L} layer: k_w = ${kw}`, () => {
      const l = layout(Q, P / 2, L);
      expect(l.balanced).toBe(true);
      expect(l.kw).toBeCloseTo(kw, 3);
    });
  it('closed forms: 12/10 double = (2+√3)/4 · … = 0.93301, single = sin 75° = 0.96593', () => {
    expect(layout(12, 5, 'double').kw).toBeCloseTo(0.9330127019, 9);
    expect(layout(12, 5, 'single').kw).toBeCloseTo(Math.sin((75 * Math.PI) / 180), 12);
  });
  it('12 slots with 12 poles is unbalanced; cogging LCM 60 and C_T 2 for 12/10, 72 and 1 for 9/8 (Zhu & Howe)', () => {
    expect(layout(12, 6, 'double').balanced).toBe(false);
    expect(cogging(12, 10)).toMatchObject({ lcm: 60, ct: 2, ump: false });
    expect(cogging(9, 8)).toMatchObject({ lcm: 72, ct: 1, ump: true });
  });
});

describe('BLDC winding: independent Python reference (time-domain flux linkage, belt search, AWG table)', () => {
  it('defaults: K_v 98.2751 rpm/V, AWG 18, R_ph 90.496 mΩ', () => {
    const r = def.compute(D());
    // Python: B1 = 4/π·0.85·sin(0.83·π/2), Φ = B1·D·L/p, K = √3·p·48·0.93301·Φ
    expect(res(r, 'kv') / RPM).toBeCloseTo(98.275120529, 7);
    expect(res(r, 'wire')).toBeCloseTo(0.127e-3 * 92 ** (18 / 39), 12);
    expect(res(r, 'rPh')).toBeCloseTo(0.0904963795, 9);
  });
  it('delta gives √3 × the wye K_v; two parallel paths double it', () => {
    const y = res(run({}), 'kv');
    expect(res(run({ conn: 'delta' }), 'kv') / y).toBeCloseTo(Math.sqrt(3), 12);
    expect(res(run({ paths: 2 }), 'kv') / y).toBeCloseTo(2, 12);
  });
});

describe('BLDC winding: solve round trips', () => {
  it('turns for the K_v of a 17-turn winding return 17; stack length round trip exact', () => {
    const kv = res(run({ nc: 17 }), 'kv');
    const n = run({ solveFor: 'nc', kv, nc: 1 });
    expect(res(n, 'nc')).toBe(17);
    expect(res(n, 'kvActual')).toBeCloseTo(kv, 12);
    const l = run({ solveFor: 'len', kv: res(run({ len: 47e-3 }), 'kv'), len: 1 });
    expect(res(l, 'len')).toBeCloseTo(47e-3, 12);
    expect(res(run({ len: res(l, 'len') }), 'kv')).toBeCloseTo(res(l, 'kvActual'), 9);
  });
  it('a target between whole turns rounds and says so', () => {
    const r = run({ solveFor: 'nc', kv: 150 * RPM });
    expect(r.notes.some((n) => n.startsWith('Turns rounded from'))).toBe(true);
  });
});

describe('BLDC winding: errors (§5b)', () => {
  const cases: [Partial<WindingState>, string | RegExp][] = [
    [{ len: NaN }, 'Stack length is not a number.'],
    [{ d: 0 }, 'Air-gap diameter must be more than 0.'],
    [{ poles: 7 }, 'The pole count (7) must be even.'],
    [{ paths: 3 }, '3 parallel paths cannot split this winding into equal groups (possible: 1, 2).'],
    [{ solveFor: 'nc', kv: 1e5 * RPM }, /^The target speed constant \(1\.000e\+5 rpm\/V\) is too high: even one turn per coil gives only [\d.]+ rpm\/V\.$/],
  ];
  for (const [p, msg] of cases)
    it(String(msg), () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      if (typeof msg === 'string') expect(r.error).toBe(msg);
      else expect(r.error).toMatch(msg);
      expect(r.errorDetail!.length).toBeGreaterThan(1);
    });
  it('unbuildable combinations give status UNBALANCED with the reason, not an error (harness: layer switch)', () => {
    const u = run({ poles: 12 });
    expect(u.ok).toBe(true);
    expect(u.status?.text).toBe('UNBALANCED');
    expect(u.warnings[0]).toMatch(/^12 slots with 12 poles cannot make a balanced three-phase winding/);
    expect(u.warnings[1]).toContain('8, 10, 14, 16');
    expect(u.results.find((x) => x.key === 'kv')!.value).toBeNull();
    const odd = run({ slots: 9, poles: 8, layers: 'single' });
    expect(odd.status?.text).toBe('UNBALANCED');
    expect(odd.warnings[0]).toBe('A single-layer winding needs an even slot count (9 slots): every slot holds one coil side and each coil takes two slots.');
  });
});

describe('BLDC winding: warnings and physics', () => {
  it('q above 1/2, q below 1/4, unbalanced pull, high B_g, wire thinner than AWG 56', () => {
    expect(run({ slots: 9, poles: 4 }).warnings.some((w) => w.includes('above 1/2'))).toBe(true);
    expect(run({ slots: 9, poles: 14 }).warnings.some((w) => w.includes('below 1/4'))).toBe(true);
    expect(run({ slots: 9, poles: 8 }).warnings.some((w) => w.includes('unbalanced magnetic pull'))).toBe(true);
    expect(run({ bg: 1.3 }).warnings.some((w) => w.includes('saturates'))).toBe(true);
    expect(run({ aSlot: 1e-8, nc: 500 }).warnings.some((w) => w.includes('thinner than AWG 56'))).toBe(true);
    expect(run({ bgForm: 'magnet' }).notes.some((n) => n.includes('Carter'))).toBe(true);
  });
  it('K_v falls as 1/turns and 1/length; the magnet estimate follows B_r/(1 + μ g/l_m)', () => {
    expect(res(run({ nc: 24 }), 'kv') / res(run({ nc: 12 }), 'kv')).toBeCloseTo(0.5, 12);
    expect(res(run({ len: 60e-3 }), 'kv') / res(run({ len: 30e-3 }), 'kv')).toBeCloseTo(0.5, 12);
    expect(res(run({ bgForm: 'magnet', br: 1.2, murec: 1.05, gap: 1e-3, lm: 4e-3 }), 'bg')).toBeCloseTo(1.2 / (1 + 1.05 / 4), 12);
  });
});

describe('BLDC winding: review regressions (2026-11-30)', () => {
  it('the fundamental-only note says the flat-top EMF is lower and the block K_v higher', () => {
    const n = run({}).notes.find((x) => x.startsWith('Fundamental back-EMF only'))!;
    expect(n).toContain('flat-top EMF is somewhat lower than this fundamental peak, so its block-commutation K_v is somewhat higher');
  });
});

describe('BLDC winding: examples', () => {
  it('the first example equals the defaults; every example computes', () => {
    expect({ ...D(), ...def.examples![0].state }).toEqual(D());
    for (const ex of def.examples!) {
      const r = run(ex.state);
      expect(r.ok, ex.id).toBe(true);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), `${ex.id} ${g.id}`).toBe(true);
    }
  });
});

describe('BLDC winding: fuzz through runCompute', () => {
  it('300+ random states never throw, stay finite and explain every failure', () => {
    let seed = 777;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const lg = (a: number, b: number) => 10 ** (Math.log10(a) + rnd() * (Math.log10(b) - Math.log10(a)));
    let okCount = 0;
    for (let i = 0; i < 400; i++) {
      const Q = 3 + Math.floor(rnd() * 70);
      const st: any = {
        ...D(), solveFor: pick(['kv', 'nc', 'len']), slots: Q, poles: 2 + 2 * Math.floor(rnd() * 39), layers: pick(['double', 'single']), conn: pick(['wye', 'delta']), paths: pick([1, 1, 2, 4]),
        d: lg(1e-3, 2), len: lg(1e-4, 2), bgForm: pick(['entered', 'magnet']), bg: lg(1e-3, 3), br: lg(0.05, 1.6), murec: 1 + rnd(), lm: lg(1e-5, 0.2), gap: lg(1e-6, 0.1), arc: 1 + rnd() * 99,
        kv: lg(1e-3, 1e7), nc: 1 + Math.floor(lg(1, 1e5)), aSlot: lg(1e-8, 0.1), fill: 1 + rnd() * 89, strands: 1 + Math.floor(rnd() * 20), iPh: rnd() < 0.5 ? null : lg(1e-3, 1e5), mlt: rnd() < 0.5 ? null : lg(1e-4, 10),
      };
      if (rnd() < 0.6) { st.slots = 3 * (1 + Math.floor(rnd() * 24)); st.poles = 2 * Math.max(1, Math.round(st.slots / (3 * 2 * (0.25 + rnd() * 0.25)))); st.paths = 1; }
      const r = runCompute(def as any, st);
      if (r.ok) okCount++;
      const txt = JSON.stringify([r.results.map((x) => [x.display, x.note]), r.warnings, r.notes, r.summary, r.error]);
      expect(txt, JSON.stringify(st)).not.toMatch(/NaN|undefined|Infinity/);
      for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
      for (const g of r.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
    }
    expect(okCount).toBeGreaterThan(40);
  });
});
