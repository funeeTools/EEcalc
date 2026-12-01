import { describe, expect, it } from 'vitest';
import { def, type EqState } from '@/calculators/equalizer-q-factor/def';
import { bellDb, isoBands, nFromQ, peakingBiquad, qFromN, threeDbEdges } from '@/calculators/equalizer-q-factor/model';
import { runCompute } from '@/core/calc/page';
import type { FieldSpec, NumberField, SelectField } from '@/core/form/form';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<EqState>) => def.compute({ ...def.defaults(), ...p });

describe('equalizer-q-factor: published values', () => {
  it('Bohn, RaneNote 170 (2008) Table 1: Q for 2, 1, 2/3, 1/2, 1/3, 1/6, 1/10, 1/30 octave', () => {
    const table: [number, number][] = [[2, 0.667], [1, 1.414], [2 / 3, 2.145], [1 / 2, 2.871], [1 / 3, 4.318], [1 / 6, 8.651], [1 / 10, 14.424], [1 / 30, 43.28]];
    for (const [n, q] of table) expect(qFromN(n)).toBeCloseTo(q, 3);
  });
  it('RBJ Audio EQ Cookbook: the analog peaking EQ has half its dB gain at the band edges of 1/Q = 2 sinh(ln2/2·BW)', () => {
    for (const [q, g] of [[2, 6], [0.7, -12], [10, 18]] as const) {
      const n = nFromQ(q);
      const f1 = 1000 * 2 ** (-n / 2);
      expect(bellDb(f1, 1000, q, g)).toBeCloseTo(g / 2, 10);
      expect(bellDb(1000, 1000, q, g)).toBeCloseTo(g, 10);
    }
  });
  it('RBJ cookbook biquad coefficients (Python reference: 15 kHz, Q 1.41, +9 dB, 48 kHz)', () => {
    const c = peakingBiquad(15000, 1.41, 9, 48000);
    expect(c.b0).toBeCloseTo(1.2969132278617304, 12);
    expect(c.b1).toBeCloseTo(0.6403945377256425, 12);
    expect(c.b2).toBeCloseTo(0.3765183439411737, 12);
    expect(c.a2).toBeCloseTo(0.673431571802904, 12);
    const r = run({ given: 'q', f0: 15000, q: 1.41, gain: 9, realisation: 'digital', fs: 48000 });
    expect(res(r, 'f1Digital')).toBeCloseTo(12424.764241801196, 4);
    expect(res(r, 'f2Digital')).toBeCloseTo(17262.009040367248, 4);
    expect(res(r, 'gainF0Digital')).toBeCloseTo(9, 9);
  });
});

describe('equalizer-q-factor: Python reference values', () => {
  it('Q = 2 is 0.714037 octaves; 3 dB-from-peak edges of +6 dB at 1 kHz are 780.100 and 1281.887 Hz', () => {
    const r = run({});
    expect(res(r, 'n')).toBeCloseTo(0.7140372737211527, 12);
    expect(res(r, 'f1x3')).toBeCloseTo(780.0997573727444, 6);
    expect(res(r, 'f2x3')).toBeCloseTo(1281.8873362656154, 6);
    expect(res(r, 'gainEdge')).toBeCloseTo(3, 10);
  });
  it('1/3-octave band at 1 kHz: Q 4.318473, edges 890.9 / 1122.5 Hz', () => {
    const r = run({ given: 'n', n: 1 / 3 });
    expect(res(r, 'q')).toBeCloseTo(4.318473046963146, 12);
    expect(res(r, 'f1')).toBeCloseTo(1000 * 2 ** (-1 / 6), 9);
    expect(res(r, 'f2')).toBeCloseTo(1000 * 2 ** (1 / 6), 9);
  });
  it('ISO 266: 31 third-octave, 15 two-thirds and 10 octave centres from 20/25/31.5 Hz', () => {
    expect(isoBands('1/3').length).toBe(31);
    expect(isoBands('2/3').map((b) => b.nominal)).toEqual([25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000]);
    expect(isoBands('1').map((b) => b.nominal)).toEqual([31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
    for (const b of isoBands('1/3')) expect(Math.abs(b.exact / b.nominal - 1)).toBeLessThan(0.03);
  });
});

describe('equalizer-q-factor: linked inputs round trip', () => {
  it('Q → octaves → Q, Q → Hz → Q', () => {
    for (const q of [0.3, 1, 4.318, 50]) {
      const n = res(run({ given: 'q', q }), 'n');
      expect(res(run({ given: 'n', n }), 'q') / q).toBeCloseTo(1, 9);
      const bw = res(run({ given: 'q', q }), 'bw');
      expect(res(run({ given: 'bw', bw }), 'q') / q).toBeCloseTo(1, 12);
    }
  });
  it('3 dB-from-peak edges do not exist at |G| ≤ 3.01 dB and narrow to Q·A for a large boost', () => {
    expect(threeDbEdges(1000, 2, 3)).toBeNull();
    expect(threeDbEdges(1000, 2, -3)).toBeNull();
    const e = threeDbEdges(1000, 2, 60)!;
    expect(e.q3 / (2 * 10 ** (60 / 40))).toBeCloseTo(1, 3);
    expect(threeDbEdges(1000, 2, 6)!.q3 / 2).toBeCloseTo(1, 2); // ≈ the cookbook Q near 6 dB
  });
  it('cut and boost are mirror images in dB', () => {
    for (const f of [300, 900, 2500]) expect(bellDb(f, 1000, 1.5, -9)).toBeCloseTo(-bellDb(f, 1000, 1.5, 9), 10);
  });
});

describe('equalizer-q-factor: warnings and notes', () => {
  it('digital bell near Nyquist warns that it is narrower than the analog one', () => {
    const r = run({ given: 'q', f0: 15000, q: 1.41, gain: 9, realisation: 'digital', fs: 48000 });
    expect(r.warnings.join(' ')).toMatch(/Near the Nyquist frequency/);
  });
  it('the width difference has no doubled sign (review 2026-11-30)', () => {
    const r = run({ given: 'q', f0: 15000, q: 1.41, gain: 9, realisation: 'digital', fs: 48000 });
    expect(r.warnings.join(' ')).toMatch(/is 52\.7 % narrower/);
    expect(r.warnings.join(' ')).toMatch(/approximation/);
  });
  it('upper edge above Nyquist warns', () => {
    const r = run({ given: 'q', f0: 20000, q: 0.5, gain: 6, realisation: 'digital', fs: 44100 });
    expect(r.warnings.join(' ')).toMatch(/above F_s\/2/);
  });
  it('0 dB gain notes a flat bell; small gain notes no 3 dB edges', () => {
    expect(run({ gain: 0 }).notes.join(' ')).toMatch(/flat/);
    expect(run({ gain: 2 }).notes.join(' ')).toMatch(/no “3 dB from the peak” edges/);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = def.compute({ ...def.defaults(), ...structuredClone(ex.state) } as EqState);
      expect(r.ok, ex.id).toBe(true);
      expect(JSON.stringify(r), ex.id).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('equalizer-q-factor: mode switches', () => {
  it('switching to digital with f₀ above F_s/2 raises the sample rate instead of failing (harness regression)', () => {
    const flat = (fs: FieldSpec[]): FieldSpec[] => fs.flatMap((f) => (f.kind === 'section' ? flat(f.fields) : [f]));
    const sel = flat(def.fields).find((f) => f.kind === 'select' && f.key === 'realisation') as SelectField;
    const st = { ...def.defaults(), f0: 30e3, fs: 48000 };
    st.realisation = 'digital';
    sel.apply!('digital', st as never, st as never);
    expect(st.fs).toBe(96000);
    expect(def.compute(st).ok).toBe(true);
    const hi = { ...def.defaults(), f0: 1e6, realisation: 'digital' as const };
    sel.apply!('digital', hi as never, hi as never);
    expect(def.compute(hi).ok).toBe(true);
  });
});

describe('equalizer-q-factor: errors (style guide §5b)', () => {
  const cases: [Partial<EqState>, string][] = [
    [{ f0: 0 }, 'Centre frequency must be more than 0.'],
    [{ f0: Number.NaN }, 'Centre frequency is not a number.'],
    [{ given: 'q', q: 0 }, 'Quality factor must be more than 0.'],
    [{ given: 'n', n: -1 }, 'Bandwidth in octaves must be more than 0.'],
    [{ given: 'bw', bw: 0 }, 'Bandwidth must be more than 0.'],
    [{ given: 'bw', f0: 1000, bw: 200e3 }, 'The bandwidth (200 kHz) is more than 100 times the centre frequency (1 kHz).'],
    [{ given: 'bw', f0: 1e6, bw: 1 }, 'The bandwidth (1 Hz) is too narrow for a 1 MHz centre frequency.'],
    [{ realisation: 'digital', fs: 48000, f0: 30000 }, 'The centre frequency (30 kHz) must be below half the sample rate (24 kHz).'],
    [{ realisation: 'digital', fs: 0 }, 'Sample rate must be more than 0.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(1);
    });
});

describe('equalizer-q-factor: fuzz through runCompute', () => {
  const flat = (fs: FieldSpec[]): FieldSpec[] => fs.flatMap((f) => (f.kind === 'section' ? flat(f.fields) : [f]));
  const all = flat(def.fields);
  const nums = all.filter((f): f is NumberField => f.kind === 'number');
  const sels = all.filter((f): f is SelectField => f.kind === 'select');
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  it('400 random states: no throw, finite values, no NaN text, errors explained, recompute stable', () => {
    for (let i = 0; i < 400; i++) {
      const st: any = def.defaults();
      st.given = (['q', 'n', 'bw'] as const)[i % 3];
      for (const s of sels) {
        const o = s.options[Math.floor(rnd() * s.options.length)];
        st[s.key] = typeof o === 'string' ? o : o.value;
      }
      for (const f of nums) {
        const lo = Math.max(f.min ?? 1e-6, 1e-6);
        const hi = f.max ?? 1e6;
        st[f.key] = lo * (hi / lo) ** rnd();
      }
      if (rnd() < 0.3) st.f0 = 20 + 20e3 * rnd();
      const r = runCompute(def, st);
      const txt = JSON.stringify([r.results.map((x) => x.display), r.warnings, r.notes, r.error ?? '']);
      expect(txt).not.toMatch(/NaN|undefined|Infinity|\[object/);
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
      else {
        for (const x of r.results) if (x.value != null && typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
        const again = runCompute(def, { ...st });
        expect(again.results.map((x) => x.value)).toEqual(r.results.map((x) => x.value));
      }
      // valid inputs are never refused: an analog band with a centre in the audio range and Q in range always works
      if (st.realisation === 'analog' && st.given === 'q') expect(r.ok).toBe(true);
    }
  });
});
