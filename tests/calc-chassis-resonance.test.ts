import { describe, expect, it } from 'vitest';
import { def, type CrState } from '@/calculators/chassis-resonance/def';
import { countModes, firstMode, lowestModes, modeFreq, weylCount } from '@/calculators/chassis-resonance/model';
import { C_LIGHT } from '@/physics/constants';
import { checkReport, fuzz, res } from './fuzz-gen3';

const run = (p: Partial<CrState>) => def.compute({ ...def.defaults(), ...p });

describe('Chassis resonance — published values', () => {
  it('Pozar ex. 6.3: polyethylene-filled (εr 2.25) WR-187 cavity, TE₁₀₁ at 5 GHz for d = 2.20 cm and TE₁₀₂ for d = 4.40 cm', () => {
    const a = 4.755e-2;
    const b = 2.215e-2;
    const m1 = lowestModes(a, b, 2.203e-2, 2.25, 12).find((m) => m.m === 1 && m.n === 0 && m.p === 1)!;
    expect(m1.te && !m1.tm).toBe(true);
    expect(m1.f / 5e9).toBeCloseTo(1, 3);
    const m2 = lowestModes(a, b, 4.406e-2, 2.25, 12).find((m) => m.m === 1 && m.n === 0 && m.p === 2)!;
    expect(m2.f / 5e9).toBeCloseTo(1, 3);
  });
  it('Python reference (brute-force enumeration) — first mode and exact counts', () => {
    const cases: [number, number, number, number, number, number, number][] = [
      [0.43, 0.3, 0.044, 1, 1e9, 609239940.2875544, 2],
      [0.6, 0.5, 0.4, 1, 1e9, 390242324.6556266, 33],
      [0.16, 0.1, 0.04, 4, 3e9, 883823872.5952725, 39],
    ];
    for (const [a, b, d, er, fMax, f1, n] of cases) {
      const r = run({ a, b, d, er, fMax });
      expect(res(r, 'f1') / f1).toBeCloseTo(1, 12);
      expect(res(r, 'nModes')).toBe(n);
    }
    const s = run({ solveFor: 'b', a: 0.03870637444, d: 0.2782941349, er: 1, f1: 2234944217.0 });
    expect(Math.abs(res(s, 'b') / 0.06910626496 - 1)).toBeLessThan(1e-9);
  });
  it('index rules: TE needs p ≥ 1, TM needs m, n ≥ 1; two zero indices is no mode', () => {
    const modes = lowestModes(0.6, 0.5, 0.4, 1, 12);
    expect(modes[0]).toMatchObject({ m: 1, n: 1, p: 0, te: false, tm: true });
    expect(modes[1]).toMatchObject({ m: 1, n: 0, p: 1, te: true, tm: false });
    expect(modes.find((m) => m.m === 1 && m.n === 1 && m.p === 1)).toMatchObject({ te: true, tm: true });
    expect(modes.some((m) => [m.m, m.n, m.p].filter((x) => x === 0).length >= 2)).toBe(false);
  });
  it('first mode uses the two largest dimensions, whichever axis they are on', () => {
    for (const [a, b, d] of [[0.3, 0.2, 0.1], [0.1, 0.3, 0.2], [0.2, 0.1, 0.3]]) {
      const big = [a, b, d].sort((x, y) => y - x);
      expect(firstMode(a, b, d, 1).f).toBeCloseTo((C_LIGHT / 2) * Math.hypot(1 / big[0], 1 / big[1]), 3);
      expect(firstMode(a, b, d, 1).f).toBeCloseTo(lowestModes(a, b, d, 1, 1)[0].f, 3);
    }
  });
  it('mode count approaches Weyl’s law for an electrically large box (reverberation chamber)', () => {
    const n = countModes(3, 2.5, 2, 1, 1e9)!;
    const w = weylCount(3, 2.5, 2, 1, 1e9);
    expect(Math.abs(n / w - 1)).toBeLessThan(0.03);
  });
  it('dielectric filling scales every resonance by 1/√εr', () => {
    expect(modeFreq(1, 1, 0, 0.2, 0.1, 0.05, 4) / modeFreq(1, 1, 0, 0.2, 0.1, 0.05, 1)).toBeCloseTo(0.5, 14);
  });
  it('λ/20 stitch spacing is 15 mm at 1 GHz; slot resonates at c/2L', () => {
    const r = run({ slot: 0.1 });
    expect(res(r, 'sMax')).toBeCloseTo(C_LIGHT / 2e10, 12);
    expect(res(r, 'fSlot')).toBeCloseTo(C_LIGHT / 0.2, 3);
  });
});

describe('Chassis resonance — solve round trips', () => {
  for (const k of ['a', 'b', 'd'] as const) {
    it(`${k} → f₁ → ${k}`, () => {
      const base: Partial<CrState> = { a: 0.2, b: 0.15, d: 0.12 };
      const r = run({ ...base, solveFor: k, f1: 1.2e9 });
      expect(r.ok, r.error).toBe(true);
      const back = run({ ...base, solveFor: 'f1', [k]: res(r, k) });
      expect(res(back, 'f1') / 1.2e9).toBeCloseTo(1, 9);
    });
  }
});

describe('Chassis resonance — review regressions', () => {
  it('defaults store the exact f₁, so ◎ on the height from the defaults solves headless', () => {
    expect(def.defaults().f1).toBe(res(run({}), 'f1'));
    expect(run({ solveFor: 'd' }).ok).toBe(true);
  });
  it('near-equal frequencies print with enough digits to differ', () => {
    const r = run({ solveFor: 'd', f1: res(run({}), 'f1') * (1 + 1e-6) });
    expect(r.error).toMatch(/already resonate at 1\.7676\d* GHz, below the target 1\.7676\d* GHz/);
    const m = r.error!.match(/at ([\d.]+) GHz, below the target ([\d.]+) GHz/)!;
    expect(m[1]).not.toBe(m[2]);
  });
});

describe('Chassis resonance — mode-switch regressions', () => {
  it('◎ on the height from the defaults: the height does not set f₁, so the largest height is the depth (100 mm), not an error', () => {
    const r = run({ solveFor: 'd', f1: res(run({}), 'f1') });
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'd')).toBeCloseTo(0.1, 9);
    expect(r.notes.some((n) => /not one of the two largest/.test(n))).toBe(true);
  });
  it('◎ on a too-small width returns the size where it starts to matter (40 mm), not the lower limit', () => {
    const r = run({ a: 0.016, solveFor: 'a', f1: res(run({ a: 0.016 }), 'f1') });
    expect(res(r, 'a')).toBeCloseTo(0.04, 9);
  });
});

describe('Chassis resonance — errors (§5b)', () => {
  const cases: [Partial<CrState>, string][] = [
    [{ a: NaN }, 'Width is not a number.'],
    [{ a: 0 }, 'Width must be more than 0.'],
    [{ er: 0.5 }, 'Filling permittivity (0.5) must be at least 1.'],
    [{ fMax: 0 }, 'Highest frequency must be more than 0.'],
    [{ slot: 0 }, 'Longest slot or seam must be more than 0.'],
    [{ stitch: 0 }, 'Stitch spacing must be more than 0.'],
    [{ solveFor: 'a', f1: 0 }, 'First resonance must be more than 0 to solve for a dimension.'],
    [{ solveFor: 'a', f1: 5e9 }, 'The other two dimensions (100 mm × 40 mm) already resonate at 4.036 GHz, below the target 5 GHz.'],
    [{ solveFor: 'd', f1: 5e8 }, 'The height can be any length up to 100 m: the first resonance stays above 500 MHz.'],
  ];
  for (const [p, msg] of cases)
    it(msg, () => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    });
});

describe('Chassis resonance — warnings, status and table', () => {
  const has = (r: ReturnType<typeof run>, re: RegExp) => [...r.warnings, ...r.notes].some((w) => re.test(w));
  it('each warning fires', () => {
    const big = run(def.examples!.find((e) => e.id === '1u-chassis')!.state);
    expect(has(big, /resonates below f_max: 2 cavity modes/)).toBe(true);
    expect(has(run({ slot: 0.2 }), /resonates at 749\.5 MHz, below f_max/)).toBe(true);
    expect(has(run({ slot: 0.05 }), /longer than λ\/20 at f_max/)).toBe(true);
    expect(has(run({ stitch: 0.05 }), /wider than λ\/20 at f_max/)).toBe(true);
    expect(has(run({ a: 50, b: 50, d: 50, fMax: 1e10 }), /asymptotic \(Weyl\) estimate/)).toBe(true);
    expect(has(run({ er: 4 }), /Filled completely/)).toBe(true);
    expect(big.status?.tone).toBe('fail');
    expect(run({}).status?.tone).toBe('pass');
  });
  it('mode table flags modes below f_max red and within 20 % yellow', () => {
    const r = run({ a: 0.43, b: 0.3, d: 0.044, fMax: 1e9 });
    const t = r.tables[0];
    t.rows.forEach((row, i) => expect(t.rowTones![i]).toBe((row.f as number) <= 1e9 ? 'fail' : (row.f as number) <= 1.2e9 ? 'warn' : ''));
  });
  it('defaults raise no warnings', () => expect(run({}).warnings).toEqual([]));
});

describe('Chassis resonance — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      checkReport(r);
    }
  });
  it('compute stays fast for a huge box', () => {
    const t0 = performance.now();
    run({ a: 100, b: 100, d: 100, fMax: 1e12 });
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it('fuzz: 400 random states through runCompute', () => {
    const ok = fuzz(def, 400, 99, (st, rnd) => {
      if (rnd() < 0.5) st.f1 = 10 ** (8 + 2 * rnd());
    });
    expect(ok).toBeGreaterThan(150);
  });
});
