import { describe, expect, it } from 'vitest';
import { type IsmState, def } from '@/calculators/ism-coexistence/def';
import { bleFc, btFc, maskDb, wifiFc, zbFc } from '@/calculators/ism-coexistence/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value;
const run = (p: Partial<IsmState>) => def.compute({ ...def.defaults(), ...p } as IsmState);
const zbTones = (r: CalcReport) => r.tables.find((t) => t.id === 'zb')!.rowTones!;
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('ISM coexistence — channel plans from the standards', () => {
  it('IEEE 802.15.4-2006 §6.1.2: Fc = 2405 + 5(k − 11) MHz, k = 11…26', () => {
    expect(zbFc(11)).toBe(2405);
    expect(zbFc(26)).toBe(2480);
  });
  it('Bluetooth Core 5.4 Vol 6 Part B Table 1.3: LE index 37/0/10/38/11/36/39', () => {
    expect([37, 0, 10, 38, 11, 36, 39].map(bleFc)).toEqual([2402, 2404, 2424, 2426, 2428, 2478, 2480]);
    const all = Array.from({ length: 40 }, (_, i) => bleFc(i)).sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 40 }, (_, i) => 2402 + 2 * i));
  });
  it('Bluetooth Core 5.4 Vol 2 Part A Table 2.1: BR/EDR f = 2402 + k MHz, k = 0…78', () => {
    expect(btFc(0)).toBe(2402);
    expect(btFc(78)).toBe(2480);
  });
  it('802.11 channels 1/6/7/11/13 at 2412/2437/2442/2462/2472 MHz (802.15.4-2006 Fig. E.1), 14 at 2484', () => {
    expect([1, 6, 7, 11, 13, 14].map(wifiFc)).toEqual([2412, 2437, 2442, 2462, 2472, 2484]);
  });
  it('masks: 802.11b −30 dBr in 11…22 MHz and −50 beyond (Table E.1), 802.15.4 −20 dB beyond 3.5 MHz (Table 25)', () => {
    expect(maskDb('dsss', 15)).toBe(-30);
    expect(maskDb('dsss', 30)).toBe(-50);
    expect(maskDb('zb', 4)).toBe(-20);
    expect(maskDb('ofdm20', 11)).toBe(-20);
    expect(maskDb('ofdm20', 20)).toBe(-28);
    expect(maskDb('ble', 2)).toBe(-20);
  });
});

describe('ISM coexistence — published example and reference values', () => {
  it('IEEE 802.15.4-2006 Annex E, Fig. E.1: with 802.11b on 1/6/11 the 802.15.4 channels 15, 20, 25 and 26 are clear', () => {
    const r = run({ wifi: [{ ch: 1, width: 'dsss' }, { ch: 6, width: 'dsss' }, { ch: 11, width: 'dsss' }], zbOn: true, zbCh: 15 });
    expect(val(r, 'zbBest')).toBe('15, 20, 25, 26');
  });
  it('OFDM 1/6/11 gives the same clear set; channel 18 sits inside Wi-Fi 6', () => {
    expect(val(run({}), 'zbBest')).toBe('15, 20, 25, 26');
    const r = run({ zbCh: 18 });
    expect(r.results.find((x) => x.key === 'zbGuard')!.display).toBe('inside Wi-Fi 6');
    expect(r.warnings[0]).toMatch(/^802\.15\.4 channel 18 \(2440 MHz\) lies inside Wi-Fi 6\./);
  });
  it('Python reference: 1/6/11 OFDM — BLE data overlapped 28 of 37, Classic 57 of 79, hop estimate 0.3·57/79', () => {
    const r = run({ btOn: true, zbOn: false });
    expect(val(r, 'bleHit')).toBe(28);
    expect(val(r, 'btHit')).toBe(57);
    expect(val(r, 'pBt') as number).toBeCloseTo((0.3 * 57) / 79, 14);
    expect(val(r, 'advClear')).toBe(3);
  });
  it('Python reference: Zigbee 15 overlaps BLE advertising 38', () => {
    const r = run(def.examples!.find((e) => e.id === 'zb15-adv38')!.state);
    expect(val(r, 'advClear')).toBe(2);
    expect(r.warnings.some((w) => w.startsWith('BLE advertising channel 38 (2426 MHz) lies inside 802.15.4 ch 15'))).toBe(true);
  });
  it('40 MHz on channel 6: 40+ spans 2428–2466 MHz and clears BLE 38, 40− spans 2408–2446 MHz and covers it', () => {
    const p = run({ wifi: [{ ch: 6, width: 'ht40p' }], zbOn: false });
    expect(p.results.find((x) => x.key === 'wifi.0.fc')!.display).toBe('2428 MHz – 2466 MHz');
    expect(val(p, 'advClear')).toBe(3);
    const m = run({ wifi: [{ ch: 6, width: 'ht40m' }], zbOn: false });
    expect(m.results.find((x) => x.key === 'wifi.0.fc')!.display).toBe('2408 MHz – 2446 MHz');
    expect(val(m, 'advClear')).toBe(2);
  });
});

describe('ISM coexistence — review regressions', () => {
  it('802.11g floor −40 dBr, n/ax 20 MHz −45 dBr at ±30 MHz, HT40 −45 dBr at ±60 MHz', () => {
    expect(maskDb('g20', 35)).toBe(-40);
    expect(maskDb('ofdm20', 35)).toBe(-45);
    expect(maskDb('ht40p', 70)).toBe(-45);
    expect(maskDb('ht40m', 40)).toBe(-28);
  });
  it('DSSS Wi-Fi 6 covering BLE 38 gets no “channels 2–5” hint; channel 14 OFDM warns Japan-only', () => {
    const r = run({ wifi: [{ ch: 6, width: 'dsss' }], zbOn: false });
    const w = r.warnings.find((x) => x.startsWith('BLE advertising channel 38'))!;
    expect(w).toMatch(/inside Wi-Fi 6 \(b\)/);
    expect(w).not.toMatch(/2–5/);
    expect(run({ wifi: [{ ch: 14, width: 'ofdm20' }] }).warnings).toContain('Channel 14 (2484 MHz) is defined for 802.11b DSSS only, and only in Japan.');
  });
  it('802.11g networks compute and are labelled', () => {
    const r = run({ wifi: [{ ch: 1, width: 'g20' }] });
    expect(r.ok).toBe(true);
    expect(r.results.find((x) => x.key === 'wifi.0.fc')!.label).toBe('Wi-Fi 1 (g)');
  });
});

describe('ISM coexistence — warnings, errors, examples, fuzz', () => {
  it('partly overlapping Wi-Fi warns; the band edge warns for 40+ on channel 11', () => {
    expect(run({ wifi: [{ ch: 1, width: 'ofdm20' }, { ch: 3, width: 'ofdm20' }] }).warnings[0]).toMatch(/^Wi-Fi 1 and Wi-Fi 3 partly overlap/);
    expect(run({ wifi: [{ ch: 11, width: 'ht40p' }] }).warnings[0]).toMatch(/past the 2400–2483\.5 MHz band edge/);
    expect(run({ wifi: [{ ch: 14, width: 'ofdm20' }] }).warnings.some((w) => w.startsWith('Channel 14 (2484 MHz) is defined for 802.11b DSSS only'))).toBe(true);
  });
  it('invalid channels from the API are input errors', () => {
    expect(run({ zbCh: 27 }).error).toBe('802.15.4 channel must be a whole number from 11 to 26.');
    expect(run({ wifi: [{ ch: 0, width: 'ofdm20' }] }).error).toBe('Wi-Fi network 1: channel must be a whole number from 1 to 14.');
    expect(run({ wifi: [{ ch: 6, width: 'x' as any }] }).error).toBe('Wi-Fi network 1: unknown mode “x”.');
    expect(run({ airtime: 120 }).error).toBe('Wi-Fi airtime must be from 0 to 100 %.');
  });
  it('nothing selected still computes', () => {
    const r = run({ wifi: [], zbOn: false, bleOn: false, btOn: false });
    expect(r.ok).toBe(true);
    expect(r.notes[0]).toMatch(/^Nothing is selected/);
  });
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(run(e.state).ok, e.id).toBe(true);
    expect(run({}).warnings).toEqual([]);
  });
  it('fuzz: 320 random plans through runCompute', () => {
    const r = rng(3);
    const modes = ['dsss', 'g20', 'ofdm20', 'ht40p', 'ht40m'] as const;
    for (let i = 0; i < 320; i++) {
      const st: any = {
        wifi: Array.from({ length: Math.floor(r() * 7) }, () => ({ ch: 1 + Math.floor(r() * 14), width: modes[Math.floor(r() * 5)] })),
        airtime: r() * 100,
        zbOn: r() < 0.7,
        zbCh: 11 + Math.floor(r() * 16),
        bleOn: r() < 0.7,
        btOn: r() < 0.5,
        rej: r() * 60,
      };
      let rep!: CalcReport;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      expect(rep.ok, JSON.stringify(st)).toBe(true);
      expect(zbTones(rep).length).toBe(16);
      for (const it of rep.results) expect(it.display).not.toMatch(/NaN|undefined|Infinity/);
      for (const t of rep.tables) for (const row of t.display ?? []) for (const c of Object.values(row)) expect(c).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite)).toBe(true);
    }
  });
});
