import { describe, expect, it } from 'vitest';
import { def } from '@/calculators/ble-link-budget/def';
import { SENS, airtime, powerClass, pduBytes } from '@/calculators/ble-link-budget/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Record<string, unknown>) => def.compute({ ...def.defaults(), ...p } as any);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const us = (t: number) => Math.round(t * 1e9) / 1e3;

describe('BLE link budget — sources', () => {
  it('Core 5.4 Vol 6 Part B §2.1 and §2.2 Table 2.1: packets take 44–2128 µs uncoded and 462–17040 µs coded', () => {
    expect(us(airtime('2m', 2))).toBe(44);
    expect(us(airtime('1m', 258))).toBe(2128);
    expect(us(airtime('s2', 2))).toBe(462);
    expect(us(airtime('s8', 257))).toBe(17040); // 2056 PDU bits, the table's maximum
    // Table 2.1 field durations: S=8 PDU 16 bits = 128 µs, S=2 = 32 µs; CRC 192 / 48 µs; TERM2 24 / 6 µs
    expect(us(airtime('s8', 3) - airtime('s8', 2))).toBe(64);
    expect(us(airtime('s2', 2))).toBe(80 + 256 + 16 + 24 + 32 + 48 + 6);
    expect(us(airtime('s8', 2))).toBe(80 + 256 + 16 + 24 + 128 + 192 + 24);
  });

  it('Core 5.4 Vol 6 Part A Table 4.2 sensitivities, Table 3.1 power classes; Part B §2.4 MIC; chip data (nRF52840 PB 2.0, CC2652R SWRS207J §8.10)', () => {
    expect(SENS.spec).toEqual({ '1m': -70, '2m': -70, s2: -75, s8: -82 });
    expect(SENS.nrf52840).toEqual({ '1m': -96, '2m': -92, s2: -99, s8: -103 });
    expect(SENS.cc2652r).toEqual({ '1m': -97, '2m': -91, s2: -100, s8: -105 });
    expect([20, 10.5, 10, 4.1, 4, 0.1, 0, -20, 20.1, -20.1].map(powerClass)).toEqual(['1', '1', '1.5', '1.5', '1.5', '2', '3', '3', null, null]);
    expect([pduBytes(27, false), pduBytes(27, true), pduBytes(0, true), pduBytes(251, true)]).toEqual([29, 33, 2, 257]);
  });

  it('matches the independent Python reference (scratchpad L2/py/ble_ref.py)', () => {
    const r = run({});
    expect(res(r, 'margin')).toBeCloseTo(16.7735203814226, 9);
    expect(res(r, 'tPkt')).toBeCloseTo(0.000296, 12);
    expect(res(r, 'thr')).toBeCloseTo(319526.62721893494, 5);
    const r2 = run(ex('range-coded'));
    expect(res(r2, 'd')).toBeCloseTo(39.2175695163682, 8);
    expect(res(r2, 'thr')).toBeCloseTo(62283.73702422146, 5);
    const r3 = run(ex('wearable-pt'));
    expect(res(r3, 'pt')).toBeCloseTo(-1.8044202513420373, 9);
    expect(res(r3, 'tPkt')).toBeCloseTo(0.001036, 12);
    expect(res(run(ex('outdoor-cc2652')), 'margin')).toBeCloseTo(12.902459451056899, 9);
  });
});

describe('BLE link budget — solve round trips', () => {
  it('range for a 12 dB margin, fed back, gives 12 dB (every path model and PHY)', () => {
    for (const model of ['fs', 'res', 'office', 'logd']) for (const phy of ['1m', '2m', 's2', 's8']) {
      const st = { ...def.defaults(), model, phy, solveFor: 'd', margin: 12 } as any;
      const r = run(st);
      expect(r.ok).toBe(true);
      expect(Math.abs(res(run({ ...st, solveFor: 'margin', d: res(r, 'd') }), 'margin') - 12)).toBeLessThan(1e-6);
    }
  });

  it('Tx power for a margin, fed back, gives the margin', () => {
    for (const d of [3, 30, 300]) {
      const st = { ...def.defaults(), solveFor: 'pt', d, margin: 8 } as any;
      const r = run(st);
      expect(Math.abs(res(run({ ...st, solveFor: 'margin', pt: res(r, 'pt') }), 'margin') - 8)).toBeLessThan(1e-6);
    }
  });
});

describe('BLE link budget — errors and warnings', () => {
  it('each failure path has its own message', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ d: 0 }, 'Distance must be more than 0.'],
      [{ f: 0 }, 'Frequency must be more than 0.'],
      [{ model: 'logd', d0: 0 }, 'Reference distance must be more than 0.'],
      [{ payload: 252 }, 'Payload must be a whole number from 0 to 251 bytes.'],
      [{ payload: 2.5 }, 'Payload must be a whole number from 0 to 251 bytes.'],
      [{ pt: NaN }, 'Transmit power is not a number.'],
      [{ solveFor: 'd', margin: 100 }, 'Even at 1 m the fade margin would be only 55.8 dB, below the target (100 dB).'],
      [{ solveFor: 'd', margin: -300 }, 'The link keeps more than the target fade margin (−300 dB) beyond 10 000 km.'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(1);
    }
  });

  it('warnings: power outside the specification, above the chip, out of band, near field, no link, low margin, spec-minimum note', () => {
    const has = (p: Record<string, unknown>, s: string) => run(p).warnings.some((w) => w.includes(s));
    expect(has({ pt: 22 }, 'above the +20 dBm (100 mW)')).toBe(true);
    expect(has({ pt: 10 }, 'transmits at most +8 dBm')).toBe(true);
    expect(has({ pt: 10, radio: 'spec' }, 'at most')).toBe(false);
    expect(has({ f: 2.5e9 }, 'outside that band')).toBe(true);
    expect(has({ d: 1, model: 'fs' }, 'wavelengths')).toBe(true);
    expect(has({ model: 'logd', d0: 5, d: 3 }, 'inside the reference distance')).toBe(true);
    expect(run(ex('spec-floor')).status?.text).toBe('NO LINK');
    expect(has({ d: 40 }, 'leaves little')).toBe(true);
    expect(run({ d: 40 }).status?.text).toBe('LOW MARGIN');
    expect(run({ radio: 'spec' }).notes.some((n) => n.includes('minimum a qualified receiver'))).toBe(true);
    expect(run({ d: 200 }).notes.some((n) => n.includes('one building'))).toBe(true);
    expect(run({ solveFor: 'pt', d: 300, margin: 20 }).results.find((x) => x.key === 'pt')?.tone).toBe('fail');
  });

  it('physics: 1 dB per dB of power and loss; coded PHYs reach further; 30 dB per decade in offices; air time rises with payload', () => {
    const m = (p: Record<string, unknown>) => res(run(p), 'margin');
    expect(m({ pt: 3 }) - m({})).toBeCloseTo(3, 9);
    expect(m({ lb: 5 }) - m({})).toBeCloseTo(-5, 9);
    expect(m({ d: 200 }) - m({})).toBeCloseTo(-30, 9);
    expect(m({ d: 200, model: 'res' }) - m({ model: 'res' })).toBeCloseTo(-28, 9);
    expect(m({ d: 200, model: 'fs' }) - m({ model: 'fs' })).toBeCloseTo(-20, 9);
    const d = (phy: string) => res(run({ solveFor: 'd', phy, margin: 10 }), 'd');
    expect(d('s8')).toBeGreaterThan(d('s2'));
    expect(d('s2')).toBeGreaterThan(d('1m'));
    expect(d('1m')).toBeGreaterThan(d('2m'));
    for (const phy of ['1m', '2m', 's2', 's8'] as const) expect(airtime(phy, 100)).toBeGreaterThan(airtime(phy, 50));
    expect(res(run({ mic: true }), 'tPkt')).toBeCloseTo(res(run({}), 'tPkt') + 32e-6, 12);
  });
});

describe('BLE link budget — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    expect(res(run({}), 'margin')).toBeCloseTo(def.defaults().margin, 2);
    for (const e of def.examples!) {
      const r = runCompute(def, normalizeState(def, { ...def.defaults(), ...e.state }));
      expect(r.ok, e.id).toBe(true);
      expect(r.tables[0].rows.length).toBe(4);
      expect(r.graphs.length).toBe(2);
    }
  });

  it('custom receiver: one PHY in the graph and table', () => {
    const r = run({ radio: 'custom', sens: -90, phy: 's2' });
    expect(res(r, 'sens')).toBe(-90);
    expect(r.graphs[0]?.series?.length).toBe(1);
  });

  it('fuzz: 400 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 400, 4343, (st, rnd) => {
      st.margin = -10 + 50 * rnd();
      st.payload = Math.floor(rnd() * 252);
    });
    expect(ok).toBeGreaterThan(200);
  });

  it('compute stays fast (< 50 ms)', () => {
    const t0 = performance.now();
    for (const e of def.examples!) run(e.state);
    expect((performance.now() - t0) / def.examples!.length).toBeLessThan(50);
  });
});

describe('BLE link budget — review 2026-11-30 regressions', () => {
  it('1: a low Tx power is a legal reduced setting, not an error (solve pt at 1 m; pt −30 dBm)', () => {
    const r = run({ solveFor: 'pt', d: 1, margin: 10 });
    expect(res(r, 'pt')).toBeLessThan(-40);
    expect(r.results.find((x) => x.key === 'pt')?.tone).toBe('');
    expect(r.results.find((x) => x.key === 'pc')?.tone).toBe('');
    expect(r.warnings.some((w) => w.includes('dBm') && w.includes('Specification'))).toBe(false);
    expect(run({ pt: -30 }).warnings.some((w) => w.includes('+20 dBm'))).toBe(false);
    expect((run({ solveFor: 'pt', d: 300, margin: 20 }).details as any).ptFail).toBe(true);
  });

  it('2: power classes by mW per Table 3.1 (2.5 mW = +3.98 dBm)', () => {
    expect([4, 3.99, 3.97, 10, 10.01].map(powerClass)).toEqual(['1.5', '1.5', '2', '1.5', '1']);
    expect(run({ pt: 4 }).results.find((x) => x.key === 'pc')?.display).toBe('Class 1.5');
  });

  it('3: the range error explains that the page does not answer below 1 m', () => {
    const r = run({ solveFor: 'd', margin: 100 });
    expect(r.errorDetail!.some((x) => typeof x === 'string' && x.includes('does not answer below 1 m'))).toBe(true);
  });

  it('5: negative numbers use the typographic minus in results and the waterfall', () => {
    const r = run(ex('spec-floor'));
    expect(r.results.find((x) => x.key === 'margin')?.display).toBe('−19.48 dB');
    expect(r.results.find((x) => x.key === 'pr')?.display.startsWith('−')).toBe(true);
    for (const row of r.tables[1].display!) expect(Object.values(row).join(' ')).not.toMatch(/-\d/);
  });
});
