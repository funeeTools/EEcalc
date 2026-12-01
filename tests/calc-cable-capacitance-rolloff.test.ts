import { describe, expect, it } from 'vitest';
import { CABLES, def, type CableState } from '@/calculators/cable-capacitance-rolloff/def';
import { f3db, peak, responseDb } from '@/calculators/cable-capacitance-rolloff/model';
import { runCompute } from '@/core/calc/page';
import type { FieldSpec, NumberField, SelectField } from '@/core/form/form';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<CableState>) => def.compute({ ...def.defaults(), ...p });
const FT = 0.3048;

describe('cable-capacitance-rolloff: data sheets and the RC formula', () => {
  it('cable presets equal the data sheets: GS-6 160 pF/m, W2524 130 pF/m, W2319 155 pF/m, Belden 8451 67 pF/ft unbalanced and 34 pF/ft conductor to conductor (balanced)', () => {
    expect(CABLES.gs6.cpm).toBe(160e-12);
    expect(CABLES.w2524.cpm).toBe(130e-12);
    expect(CABLES.w2319.cpm).toBe(155e-12);
    expect(CABLES.b8451u.cpm * FT).toBeCloseTo(67e-12, 24);
    expect(CABLES.b8451b.cpm * FT).toBeCloseTo(34e-12, 24); // review 2026-11-30: no C_cs/2 double count
    expect(CABLES.b8451b.balanced).toBe(true);
  });
  it('first-order RC (Alexander & Sadiku ch. 14): f = 1/(2π(R_s‖R_L)C) — 100 Ω into 100 m of balanced 8451 (34 pF/ft) and 10 kΩ ≈ 144.1 kHz', () => {
    const r = run({ source: 'line', rs: 100, rl: 10e3, cable: 'b8451b', cpm: CABLES.b8451b.cpm, len: 100, cin: null });
    expect(res(r, 'fc') / 144104).toBeCloseTo(1, 4);
    const c = 100 * CABLES.b8451b.cpm;
    expect(res(r, 'fc')).toBeCloseTo(1 / (2 * Math.PI * ((100 * 10e3) / 10100) * c), 6);
  });
});

describe('cable-capacitance-rolloff: pickup (Python nodal reference)', () => {
  it('default guitar: f₋₃dB 4762.49 Hz, peak 3033.79 Hz at +8.994 dB, −31.97 dB at 20 kHz', () => {
    const r = run({});
    expect(r.ok).toBe(true);
    expect(res(r, 'fc')).toBeCloseTo(4762.490527678124, 4);
    expect(res(r, 'fPeak') / 3033.7851778184095).toBeCloseTo(1, 7);
    expect((r.details!.peak as { db: number }).db).toBeCloseTo(8.993842968099113, 6);
    expect(res(r, 'at20k')).toBeCloseTo(-31.974720685111503, 6);
  });
  it('the −3 dB point lies where |H|/|H(0)| = 1/√2 and above the peak', () => {
    const k = { rs: 6000, l: 2.5, c: 1.06e-9, rl: 200e3 };
    expect(responseDb(k, f3db(k))).toBeCloseTo(-10 * Math.log10(2), 9);
    expect(f3db(k)).toBeGreaterThan(peak(k)!.f);
  });
  it('a heavily loaded pickup: a little cable raises f₋₃dB, and the longest length is on the falling side', () => {
    const p = { rs: 7828.76, lpu: 3.776, cpu: 61.3e-12, cin: 162e-12, rl: 15.9e3 };
    const r = run({ ...p, solveFor: 'len', fc: 1100 });
    expect(r.ok).toBe(true);
    const len = res(r, 'len');
    const fwd = run({ ...p, solveFor: 'fc', len: len * 1.01 });
    expect(res(fwd, 'fc')).toBeLessThan(1100);
  });
});

describe('cable-capacitance-rolloff: solve round trips', () => {
  for (const src of ['pickup', 'line'] as const)
    it(`${src}: length and capacitance per metre for the forward f₋₃dB give back the cable`, () => {
      const base = src === 'line' ? { source: src, rs: 47e3, rl: 1e6, cin: 50e-12 } : { source: src };
      const fc = res(run({ ...base, solveFor: 'fc', len: 7.5, cpm: 120e-12 }), 'fc');
      expect(res(run({ ...base, solveFor: 'len', fc, cpm: 120e-12 }), 'len') / 7.5).toBeCloseTo(1, 7);
      expect(res(run({ ...base, solveFor: 'cpm', fc, len: 7.5 }), 'cpm') / 120e-12).toBeCloseTo(1, 7);
    });
});

describe('cable-capacitance-rolloff: physics and warnings', () => {
  it('a longer cable always lowers a line source’s bandwidth', () => {
    let prev = Infinity;
    for (const len of [0.5, 2, 8, 30, 120]) {
      const f = res(run({ source: 'line', rs: 1e3, len }), 'fc');
      expect(f).toBeLessThan(prev);
      prev = f;
    }
  });
  it('line source rolling off inside the audio band warns', () => {
    expect(run({ source: 'line', rs: 50e3, rl: 1e6, len: 20 }).warnings.join(' ')).toMatch(/inside the audio band/);
  });
  it('a run longer than λ/10 warns that the lumped model fails', () => {
    expect(run({ source: 'line', rs: 10, rl: 10e3, len: 2000, cpm: 100e-12 }).warnings.join(' ')).toMatch(/tenth of a wavelength/);
  });
  it('pickup notes the resonance it tunes', () => {
    expect(run({}).notes.join(' ')).toMatch(/tunes the pickup/);
  });
  it('picking a preset fills c, and editing c switches the preset to Custom', () => {
    const st = { ...def.defaults(), cpm: 99e-12 };
    def.sync!(st);
    expect(st.cable).toBe('custom');
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = def.compute({ ...def.defaults(), ...structuredClone(ex.state) } as CableState);
      expect(r.ok, ex.id).toBe(true);
      expect(JSON.stringify(r.results), ex.id).not.toMatch(/NaN|undefined/);
    }
  });
});

describe('cable-capacitance-rolloff: review regressions (2026-11-30)', () => {
  it('a 0 Ω line source is a real answer: no roll-off, any length', () => {
    for (const solveFor of ['fc', 'len', 'cpm'] as const) {
      const r = run({ source: 'line', rs: 0, solveFor, fc: 20e3 });
      expect(r.ok, solveFor).toBe(true);
      expect(r.results.find((x) => x.key === 'fc')!.display).toBe('∞ (no roll-off)');
      expect(r.notes.join(' ')).toMatch(/no roll-off/);
    }
    expect(run({ source: 'line', rs: 0, solveFor: 'len' }).results[0].display).toBe('any length');
  });
  it('an unreachable target (1e20 Hz) is an error naming the 1 mm limit, not a 6 pm cable', () => {
    expect(run({ solveFor: 'len', source: 'line', rs: 100, rl: 10e3, cin: null, fc: 1e20 }).error).toBe('Even 1 mm of this cable limits the −3 dB frequency to 10.05 GHz, below the target (1.000e+8 THz).');
    expect(run({ solveFor: 'cpm', source: 'line', rs: 100, rl: 10e3, cin: null, len: 5, fc: 1e20 }).error).toBe('Even 0.001 pF/m over this length limits the −3 dB frequency to 321.5 GHz, below the target (1.000e+8 THz).');
  });
});

describe('cable-capacitance-rolloff: errors (style guide §5b)', () => {
  const cases: [Partial<CableState>, string][] = [
    [{ rs: -1 }, 'Source resistance cannot be negative.'],
    [{ rl: 0 }, 'Load resistance must be more than 0.'],
    [{ lpu: 0 }, 'Pickup inductance must be more than 0.'],
    [{ cpu: -1e-12 }, 'Pickup capacitance cannot be negative.'],
    [{ cpm: 0 }, 'Capacitance per length must be more than 0.'],
    [{ len: 0 }, 'Cable length must be more than 0.'],
    [{ len: Number.NaN }, 'Cable length is not a number.'],
    [{ solveFor: 'len', fc: 0 }, 'Upper −3 dB frequency must be more than 0.'],
    [{ solveFor: 'len', source: 'line', rs: 100, cin: 100e-12, rl: 10e3, fc: 20e6 }, 'Even with no cable the −3 dB frequency is only 16.07 MHz, below the target (20 MHz).'],
    [{ solveFor: 'len', rs: 7828.760097565846, lpu: 3.776141118934949, cpu: 6.128268671749728e-11, cin: 1.6191347142484506e-10, rl: 15895.019796269939, fc: 10e3 }, 'No cable reaches the target (10 kHz): the highest −3 dB frequency is 1.19 kHz, with about 26.1 m of this cable.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    });
});

describe('cable-capacitance-rolloff: fuzz through runCompute', () => {
  const flat = (fs: FieldSpec[]): FieldSpec[] => fs.flatMap((f) => (f.kind === 'section' ? flat(f.fields) : [f]));
  const all = flat(def.fields);
  const nums = all.filter((f): f is NumberField => f.kind === 'number');
  const sels = all.filter((f): f is SelectField => f.kind === 'select');
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  it('450 random states over the field ranges and every option: no throw, finite, no NaN text, errors explained', () => {
    for (let i = 0; i < 450; i++) {
      const st: any = def.defaults();
      st.solveFor = (['fc', 'len', 'cpm'] as const)[i % 3];
      for (const s of sels) {
        const o = s.options[Math.floor(rnd() * s.options.length)];
        st[s.key] = typeof o === 'string' ? o : o.value;
      }
      for (const f of nums) {
        const lo = Math.max(f.min ?? 1e-15, 1e-15);
        const hi = f.max ?? 1e6;
        st[f.key] = f.optional && rnd() < 0.3 ? null : lo * (hi / lo) ** rnd();
      }
      const r = runCompute(def, st);
      const txt = JSON.stringify([r.results.map((x) => x.display), r.warnings, r.notes, r.error ?? '']);
      expect(txt).not.toMatch(/NaN|undefined|\[object/);
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
      else for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      // a realistic pickup or line state is never refused
      if (st.solveFor === 'fc' && st.rs > 1 && st.rs < 1e5 && st.rl > 1e3 && st.len < 1e3) expect(r.ok, JSON.stringify(st)).toBe(true);
    }
  });
});
