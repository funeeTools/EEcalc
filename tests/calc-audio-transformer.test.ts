import { describe, expect, it } from 'vitest';
import { def, type XfmrState } from '@/calculators/audio-transformer/def';
import { band, fLowEst, relDb } from '@/calculators/audio-transformer/model';
import { runCompute } from '@/core/calc/page';
import type { FieldSpec, NumberField, SelectField } from '@/core/form/form';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<XfmrState>) => def.compute({ ...def.defaults(), ...p });
const ex = (id: string) => ({ ...def.defaults(), ...structuredClone(def.examples!.find((e) => e.id === id)!.state) }) as XfmrState;

describe('audio-transformer: ideal relations (Fitzgerald §2.3; Whitlock in Ballou ch. 11)', () => {
  it('5 kΩ : 8 Ω needs 25 : 1 (impedance ratio n² = 625); 1 : 10 shows 15 kΩ as 150 Ω', () => {
    expect(res(run({}), 'n')).toBeCloseTo(25, 12);
    expect(res(def.compute(ex('mic-step-up')), 'z1')).toBeCloseTo(150, 9);
  });
  it('ideal windings: V₂ = V₁/n, I₂ = n·I₁, no insertion loss', () => {
    const r = run({ solveFor: 'z1', n: 4, z2: 8, r1: 0, r2: 0, v1: 10 });
    expect(res(r, 'v2')).toBeCloseTo(2.5, 12);
    expect(res(r, 'i2') / res(r, 'i1')).toBeCloseTo(4, 12);
    expect(res(r, 'il')).toBeCloseTo(0, 12);
  });
});

describe('audio-transformer: equivalent circuit (Python nodal reference)', () => {
  it('default valve OT: V₂ 5.5556 V, IL −0.48267 dB, −3 dB at 16.1845 Hz and 119.017 kHz', () => {
    const r = run({});
    expect(res(r, 'v2')).toBeCloseTo(5.555555555555555, 10);
    expect(res(r, 'il')).toBeCloseTo(-0.48267359433438717, 10);
    expect(res(r, 'fL') / 16.184519028263054).toBeCloseTo(1, 8);
    expect(res(r, 'fH') / 119017.23501119849).toBeCloseTo(1, 8);
  });
  it('1 : 1 line isolation into 10 kΩ: −3 dB at 9.5752 Hz and 108.973 kHz', () => {
    const r = def.compute(ex('line-isolation'));
    expect(res(r, 'fL') / 9.575197408681758).toBeCloseTo(1, 8);
    expect(res(r, 'fH') / 108973.39978784935).toBeCloseTo(1, 8);
  });
  it('without leakage or capacitance the low corner equals the first-order formula', () => {
    const k = { n: 3, rs: 600, r1: 30, r2: 2, rl: 100, lp: 4, llk: 0, c2: 0 };
    expect(band(k).fL! / fLowEst(k)).toBeCloseTo(1, 8);
    expect(band(k).fH).toBeNull();
    expect(relDb(k, 1e5)).toBeCloseTo(0, 6);
  });
  it('a lower source impedance extends the bass', () => {
    expect(res(run({ rs: 200 }), 'fL')).toBeLessThan(res(run({ rs: 2000 }), 'fL'));
  });
});

describe('audio-transformer: constant-voltage lines', () => {
  it('70.7 V, 5 W tap → 999.7 Ω; 8 taps load the amplifier with 124.96 Ω and 40 W', () => {
    const r = def.compute(ex('cv-70v'));
    expect(res(r, 'ztap')).toBeCloseTo((70.7 * 70.7) / 5, 9);
    expect(res(r, 'zTot')).toBeCloseTo((70.7 * 70.7) / 40, 9);
    expect(res(r, 'pTot')).toBe(40);
    expect(res(r, 'vSec')).toBeCloseTo(Math.sqrt(40), 12);
  });
  it('100 V line, 10 W tap is 1 kΩ; 20 of them overload a 120 W amplifier', () => {
    const r = def.compute(ex('cv-100v-over'));
    expect(res(r, 'ztap')).toBeCloseTo(1000, 9);
    expect(r.warnings.join(' ')).toMatch(/more than the amplifier/);
    expect(res(r, 'maxN')).toBe(12);
  });
});

describe('audio-transformer: solve round trips', () => {
  it('n, Z₁ and Z₂ each recover the forward state', () => {
    const z1 = res(run({ solveFor: 'z1', n: 7.3, z2: 47 }), 'z1');
    expect(res(run({ solveFor: 'n', z1, z2: 47 }), 'n') / 7.3).toBeCloseTo(1, 12);
    expect(res(run({ solveFor: 'z2', z1, n: 7.3 }), 'z2') / 47).toBeCloseTo(1, 12);
  });
  it('tap power ↔ tap impedance', () => {
    const z = res(run({ mode: 'cv', solveFor: 'ztap', vline: 100, ptap: 2.5 }), 'ztap');
    expect(res(run({ mode: 'cv', solveFor: 'ptap', vline: 100, ztap: z }), 'ptap')).toBeCloseTo(2.5, 12);
  });
  it('switching the application analyses the entered values (no stale target)', () => {
    const st = { ...def.defaults() };
    const sel = (def.fields[0] as { fields: SelectField[] }).fields[0];
    st.mode = 'cv';
    sel.apply!('cv', st as never, st as never);
    expect(st.solveFor).toBe('ztap');
    st.mode = 'line';
    sel.apply!('line', st as never, st as never);
    expect(st.solveFor).toBe('z1');
  });
});

describe('audio-transformer: harness regressions', () => {
  it('V₁ = 0 shows no −Infinity dBu', () => {
    const r = run({ v1: 0 });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.results)).not.toMatch(/Infinity|NaN/);
  });
});

describe('audio-transformer: review 2026-11-30', () => {
  it('band() refines the peak before deciding: the reviewer case has no passband (peak −5.533 dB, Python nodal)', () => {
    const k = { n: 0.4747556219005788, rl: 1783.0432655598647, rs: 6396.965531669181, r1: 1.0021687193431594, r2: 49.90246448622923, lp: 0.06470001030737238, llk: 0.061362797239092354, c2: 0 };
    const b = band(k);
    expect(b.noPassband).toBe(true);
    expect(b.peakDb).toBeCloseTo(-5.5333, 3);
    expect(relDb(k, 4140)).toBeCloseTo(-5.533356294696635, 6);
  });
  it('a sharp resonance peak between grid points is refined to its true height (Q ≈ 1000)', () => {
    const k = { n: 1, rl: 1e7, rs: 10, r1: 0, r2: 0, lp: 10, llk: 0.1, c2: 1e-9 };
    const b = band(k);
    let best = -Infinity;
    const f0 = 1 / (2 * Math.PI * Math.sqrt(0.1 * 1e-9));
    for (let i = 0; i <= 20000; i++) best = Math.max(best, relDb(k, f0 * (0.99 + (0.02 * i) / 20000)));
    expect(b.peakDb).toBeGreaterThan(50);
    expect(b.peakDb).toBeCloseTo(best, 3);
  });
});

describe('audio-transformer: warnings', () => {
  it('bass above 20 Hz and treble below 20 kHz warn', () => {
    const r = run({ lp: 2, llk: 0.2 });
    expect(r.warnings.join(' ')).toMatch(/bass is 3 dB down/);
    expect(r.warnings.join(' ')).toMatch(/treble is 3 dB down/);
  });
  it('an undamped leakage–capacitance resonance warns', () => {
    const r = def.compute({ ...ex('mic-step-up'), rs: 10, z2: 1e6, c2: 200e-12 } as XfmrState);
    expect(r.warnings.join(' ')).toMatch(/ring/);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = def.compute(ex(e.id));
      expect(r.ok, e.id).toBe(true);
      expect(JSON.stringify(r.results), e.id).not.toMatch(/NaN|undefined/);
    }
  });
});

describe('audio-transformer: errors (style guide §5b)', () => {
  const cases: [Partial<XfmrState>, string][] = [
    [{ solveFor: 'z1', n: 0 }, 'Turns ratio must be more than 0.'],
    [{ solveFor: 'n', z2: 0 }, 'Secondary load must be more than 0.'],
    [{ solveFor: 'n', z1: Number.NaN }, 'Primary impedance is not a number.'],
    [{ rs: -1 }, 'Source resistance cannot be negative.'],
    [{ lp: 0 }, 'Primary inductance must be more than 0.'],
    [{ llk: -1e-3 }, 'Leakage inductance cannot be negative.'],
    [{ mode: 'cv', solveFor: 'ztap', vline: 0 }, 'Line voltage must be more than 0.'],
    [{ mode: 'cv', solveFor: 'ztap', ptap: 0 }, 'Tap power must be more than 0.'],
    [{ mode: 'cv', solveFor: 'ptap', ztap: 0 }, 'Tap impedance must be more than 0.'],
    [{ mode: 'cv', pamp: 0 }, 'Amplifier rating must be more than 0.'],
    [{ mode: 'cv', solveFor: 'ptap', vline: 1, ztap: 1e5 }, 'A tap impedance of 100 kΩ on a 1 V line would draw only 10 µW, far less than any loudspeaker tap.'],
    [{ mode: 'cv', solveFor: 'ptap', vline: 100, ztap: 0.01 }, 'A tap impedance of 10 mΩ on a 100 V line would draw 1 MW, more than any loudspeaker tap.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    });
});

describe('audio-transformer: fuzz through runCompute', () => {
  const flat = (fs: FieldSpec[]): FieldSpec[] => fs.flatMap((f) => (f.kind === 'section' ? flat(f.fields) : [f]));
  const all = flat(def.fields);
  const nums = all.filter((f): f is NumberField => f.kind === 'number');
  const sels = all.filter((f): f is SelectField => f.kind === 'select');
  let seed = 777;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  it('500 random states over both applications and every solve option', () => {
    const opts = { line: ['n', 'z1', 'z2'], cv: ['ztap', 'ptap'] } as const;
    for (let i = 0; i < 500; i++) {
      const st: any = def.defaults();
      for (const s of sels) {
        const o = s.options[Math.floor(rnd() * s.options.length)];
        st[s.key] = typeof o === 'string' ? o : o.value;
      }
      st.solveFor = opts[st.mode as 'line' | 'cv'][i % opts[st.mode as 'line' | 'cv'].length];
      for (const f of nums) {
        const lo = Math.max(f.min ?? 1e-9, 1e-9);
        const hi = f.max ?? 1e6;
        st[f.key] = f.integer ? Math.round(lo + (Math.min(hi, 200) - lo) * rnd()) : f.optional && rnd() < 0.3 ? null : lo * (hi / lo) ** rnd();
      }
      const r = runCompute(def, st);
      const txt = JSON.stringify([r.results.map((x) => x.display), r.warnings, r.notes, r.error ?? '']);
      expect(txt).not.toMatch(/NaN|undefined|Infinity|\[object/);
      if (!r.ok) expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
      else for (const x of r.results) if (typeof x.value === 'number') expect(Number.isFinite(x.value)).toBe(true);
      if (st.mode === 'cv' && st.solveFor === 'ztap') expect(r.ok, JSON.stringify(st)).toBe(true);
    }
  });
});
