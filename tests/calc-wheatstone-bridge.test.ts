import { describe, expect, it } from 'vitest';
import { def, type WheatstoneState } from '@/calculators/wheatstone-bridge/def';
import { balanceValue, bridge, dVo, hexCode, nonlinearity, readout, rOutput } from '@/calculators/wheatstone-bridge/model';
import { runCompute } from '@/core/calc/page';
import { BAD, fuzz, rel, res } from './r4-helpers';

const run = (p: Partial<WheatstoneState>) => def.compute({ ...def.defaults(), ...p });
const G120 = { r1: 123.6, r2: 120, r3: 120, r4: 120 };

describe('wheatstone-bridge: published examples', () => {
  it('Vishay TN-507 Table 1 case 1: one active arm, E_o/E = x/(4 + 2x), η = x/(2 + x) (GF 2, 15 000 µε → x = 0.03)', () => {
    const r = run({ ...G120, vex: 5 });
    expect(res(r, 'vout') / 5).toBeCloseTo(0.03 / 4.06, 14);
    expect(res(r, 'eta')).toBeCloseTo(0.03 / 2.03, 12);
  });
  it('TN-507 rule of thumb: about 0.1 % nonlinearity at 1000 µε (GF 2)', () => {
    expect(res(run({ r1: 1002, r2: 1000, r3: 1000, r4: 1000 }), 'eta')).toBeCloseTo(0.002 / 2.002, 12);
  });
  it('Wheatstone null measurement: R₁ = R₂R₄/R₃ (1 k × 10 k / 4.7 k = 2127.66 Ω)', () => {
    const r = run({ solveFor: 'r1', vout: 0, r2: 1e3, r3: 4.7e3, r4: 10e3 });
    expect(res(r, 'r1')).toBeCloseTo(1e7 / 4.7e3, 6);
  });
});

describe('wheatstone-bridge: Python nodal-analysis reference', () => {
  it('voltage drive, 123.6/120/120/120 Ω at 5 V: 36.94581280788 mV', () => {
    expect(rel(res(run({ ...G120, vex: 5 }), 'vout'), 0.03694581280788123)).toBeLessThan(1e-12);
  });
  it('current drive, same arms at 10 mA: 8.933002481389 mV', () => {
    expect(rel(res(run({ ...G120, excKind: 'i', iex: 10e-3 }), 'vout'), 0.008933002481389507)).toBeLessThan(1e-12);
  });
  it('1.1 k / 1 k / 1 k / 1 k at 5 V into a 10 kΩ load: 107.99136 mV', () => {
    expect(rel(res(run({ r1: 1100, r2: 1e3, r3: 1e3, r4: 1e3, vex: 5, rl: 10e3 }), 'vout'), 0.10799136069114512)).toBeLessThan(1e-12);
  });
});

describe('wheatstone-bridge: model', () => {
  it('current drive halves the single-arm nonlinearity of an equal-arm bridge: η = x/(4 + x)', () => {
    const x = 0.1;
    expect(nonlinearity([1 + x, 1, 1, 1], 'i', 1, 0).eta).toBeCloseTo(x / (4 + x), 12);
    expect(nonlinearity([1 + x, 1, 1, 1], 'v', 1, 0).eta).toBeCloseTo(x / (2 + x), 12);
  });
  it('Thévenin resistance: R₁∥R₄ + R₂∥R₃ (voltage), (R₁+R₂)∥(R₃+R₄) (current)', () => {
    expect(rOutput([1, 2, 3, 4], 'v')).toBeCloseTo(0.8 + 1.2, 12);
    expect(rOutput([1, 2, 3, 4], 'i')).toBeCloseTo((3 * 7) / 10, 12);
  });
  it('analytic slope matches a finite difference for every arm and both drives', () => {
    const a: [number, number, number, number] = [1100, 950, 1200, 870];
    for (const kind of ['v', 'i'] as const)
      for (let k = 0; k < 4; k++) {
        const h = 1e-3;
        const up = [...a] as typeof a;
        const dn = [...a] as typeof a;
        up[k] += h;
        dn[k] -= h;
        const fd = (bridge(up, kind, 2).vo - bridge(dn, kind, 2).vo) / (2 * h);
        expect(rel(dVo(a, kind, 2, k), fd)).toBeLessThan(1e-7);
      }
  });
  it('balance value zeroes the output for every arm', () => {
    const a: [number, number, number, number] = [1100, 950, 1200, 870];
    for (let k = 0; k < 4; k++) {
      const b = [...a] as typeof a;
      b[k] = balanceValue(a, k);
      expect(Math.abs(bridge(b, 'v', 5).vo)).toBeLessThan(1e-14);
    }
  });
  it('ADC readout: floor, clamping and two’s-complement hex', () => {
    const u = readout(1.2345, 1, 2.5, 12, 'uni');
    expect(u.code).toBe(Math.floor((1.2345 / 2.5) * 4096));
    expect(readout(3, 1, 2.5, 12, 'uni')).toMatchObject({ code: 4095, clipped: true });
    expect(readout(-1, 1, 2.5, 12, 'bi').code).toBe(-820);
    expect(hexCode(-1, 16)).toBe('0xFFFF');
  });
});

describe('wheatstone-bridge: solve round trips', () => {
  for (const kind of ['v', 'i'] as const)
    for (const rl of [null, 5e3])
      for (const k of ['r1', 'r2', 'r3', 'r4'] as const)
        it(`${kind}, load ${rl}: solve ${k} for the analysed output`, () => {
          const base: Partial<WheatstoneState> = { r1: 1210, r2: 980, r3: 1030, r4: 1105, excKind: kind, iex: 2e-3, rl };
          const v = res(run(base), 'vout');
          const back = run({ ...base, solveFor: k, vout: v, [k]: 1 });
          expect(back.ok).toBe(true);
          expect(rel(res(back, k), base[k] as number)).toBeLessThan(1e-6);
          const again = run({ ...base, [k]: res(back, k) });
          expect(Math.abs(res(again, 'vout') - v)).toBeLessThan(1e-6 * Math.abs(v));
        });
});

describe('wheatstone-bridge: errors and warnings', () => {
  it('unreachable target', () => {
    expect(run({ solveFor: 'r1', vout: 4 }).error).toBe('No value of arm R1 gives an output of 4 V: with these arms it can only reach −2.5 V to 2.5 V.');
  });
  it('zero excitation, zero arm, zero load, bad solve key', () => {
    expect(run({ vex: 0 }).error).toBe('Excitation voltage must be more than 0.');
    expect(run({ excKind: 'i', iex: 0 }).error).toBe('Excitation current must be more than 0.');
    expect(run({ r2: 0 }).error).toBe('Arm R2 (top right) must be more than 0.');
    expect(run({ rl: 0 }).error).toBe('Load resistance must be more than 0.');
    expect(run({ solveFor: 'zz' as never }).error).toBe('Unknown solve-for choice "zz".');
  });
  it('loading, nonlinearity, arm power and ADC clipping warn', () => {
    expect(run({ rl: 1000 }).warnings.join(' ')).toMatch(/The load takes/);
    expect(run({ r1: 1385 }).warnings.join(' ')).toMatch(/off the straight line/);
    expect(run({ vex: 100, r1: 100, r2: 100, r3: 100, r4: 100 }).warnings.join(' ')).toMatch(/dissipates 25 W/);
    expect(run({ readout: true, gain: 1000 }).warnings.join(' ')).toMatch(/clipped/);
    expect(run({}).warnings).toEqual([]);
  });
});

describe('wheatstone-bridge: examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = runCompute(def, { ...def.defaults(), ...structuredClone(e.state) });
      expect(r.ok, e.id).toBe(true);
      expect(JSON.stringify(r.results)).not.toMatch(BAD);
    }
  });
  it('360 random states through runCompute', () => {
    const ok = fuzz(def, 360, 7, (s, rnd) => {
      s.active = Math.floor(rnd() * 4);
      s.rl = rnd() < 0.4 ? null : s.rl;
      // half the arm solves ask for a target inside the reachable range (a fraction of the excitation)
      if (rnd() < 0.5) s.vout = (rnd() - 0.5) * 0.4 * s.vex;
    });
    // the rest: unreachable random targets (NO SOLUTION) or outputs beyond ±10 kV with huge currents (OUT OF RANGE)
    expect(ok).toBeGreaterThan(110);
  });
  it('computes well under 50 ms', () => {
    const t = performance.now();
    for (let i = 0; i < 10; i++) run({ readout: true, rl: 2e3 });
    expect((performance.now() - t) / 10).toBeLessThan(50);
  });
});

describe('wheatstone-bridge: review 1 regressions (0.1.1)', () => {
  it('unreachable target under current drive explains with the current-drive equation', () => {
    const r = run({ excKind: 'i', solveFor: 'r1', vout: 10 });
    expect(r.ok).toBe(false);
    expect(r.errorDetail).toContainEqual({ eq: 'V_o = I × (R₁R₃ − R₂R₄) / (R₁ + R₂ + R₃ + R₄)' });
  });
  it('switching the drive while solving an arm for a non-zero target returns to analysis; a balance (0 V) solve is kept', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [])).find((x) => x.kind === 'select' && x.key === 'excKind') as unknown as { apply: (v: string, s: Record<string, unknown>, root: Record<string, unknown>) => void };
    const s: Record<string, unknown> = { ...def.defaults(), solveFor: 'r2', vout: 0.0369 };
    f.apply('i', s, s);
    expect(s.solveFor).toBe('vout');
    const b: Record<string, unknown> = { ...def.defaults(), solveFor: 'r2', vout: 0 };
    f.apply('i', b, b);
    expect(b.solveFor).toBe('r2');
  });
  it('the linear prediction uses the load factor at balance, like the graph tangent', () => {
    const r = run({ r1: 1385, rl: 1000 });
    const tangent = r.graphs.find((g) => g.id === 'output-vs-arm')!.series![1];
    const i = tangent.x.findIndex((x) => x >= 1385);
    const slope = (tangent.y[i] - tangent.y[i - 1]) / (tangent.x[i] - tangent.x[i - 1]);
    expect(res(r, 'vLin') / (slope * 385)).toBeCloseTo(1, 9);
  });
});
