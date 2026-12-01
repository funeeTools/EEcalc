import { describe, expect, it } from 'vitest';
import { def, grp } from '@/calculators/lora-link-budget/def';
import { DS_SENS, SNR_LIMIT, modulation, sensitivity } from '@/calculators/lora-link-budget/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { fuzz, res } from './fuzz-gen3';

const run = (p: Record<string, unknown>) => def.compute({ ...def.defaults(), ...p } as any);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
const lora = (p: Partial<Parameters<typeof modulation>[0]>) => modulation({ sf: 9, bw: 125e3, cr: 1, pl: 20, preamble: 8, header: true, crc: true, ldro: 'auto', ...p });

describe('LoRa link budget — sources', () => {
  it('SX1276 data sheet Rev. 4 Tables 12 and 15: nominal bit rates 293, 586, 1172, 18 bit/s (SF12, 4/5) and 9380 bit/s (SF6, 125 kHz)', () => {
    expect(Math.round(lora({ sf: 12 }).rb)).toBe(293);
    expect(Math.round(lora({ sf: 12, bw: 250e3 }).rb)).toBe(586);
    expect(Math.round(lora({ sf: 12, bw: 500e3 }).rb)).toBe(1172);
    expect(Math.round(lora({ sf: 12, bw: 7.8e3 }).rb)).toBe(18);
    expect(Math.abs(lora({ sf: 6 }).rb - 9380)).toBeLessThan(10); // the table rounds 9375 to 9380
  });

  it('SX1276 data sheet Table 13 SNR limits and §2.5.5 sensitivities: NF = 6 dB lands within 2.5 dB of every 125/250/500 kHz figure', () => {
    expect([7, 8, 9, 10, 11, 12].map((sf) => SNR_LIMIT[sf])).toEqual([-7.5, -10, -12.5, -15, -17.5, -20]);
    for (const bw of [125e3, 250e3, 500e3]) for (let sf = 7; sf <= 12; sf++) expect(Math.abs(sensitivity(sf, bw, 6) - DS_SENS[bw][sf])).toBeLessThan(2.51);
  });

  it('SX1276 §4.1.1.6–7: LDRO mandated above 16 ms symbols (SF11/SF12 at 125 kHz, SF12 at 250 kHz), preamble n + 4.25 symbols', () => {
    expect([lora({ sf: 10 }).de, lora({ sf: 11 }).de, lora({ sf: 12 }).de, lora({ sf: 11, bw: 250e3 }).de, lora({ sf: 12, bw: 250e3 }).de]).toEqual([0, 1, 1, 0, 1]);
    const m = lora({ sf: 9 });
    expect(m.tPreamble).toBeCloseTo(12.25 * 4.096e-3, 12);
    expect(m.nPayload).toBe(33); // 8 + ceil((160 − 36 + 28 + 16)/36)·5
  });

  it('matches the independent Python reference (SX126x form of the time-on-air formula; scratchpad L1/py/lora_ref.py)', () => {
    const r = run({});
    expect(res(r, 'toa')).toBeCloseTo(0.185344, 9);
    expect(res(r, 'margin')).toBeCloseTo(17.97295856608227, 8);
    expect(res(r, 'pr')).toBeCloseTo(-111.53312849806525, 8);
    expect(res(r, 'perHour')).toBe(194);
    const r2 = run(ex('range-sf12'));
    expect(res(r2, 'd')).toBeCloseTo(9958.579436260232, 4);
    expect(res(r2, 'toa')).toBeCloseTo(1.318912, 9);
    expect(res(run(ex('hilltop-fs')), 'margin')).toBeCloseTo(25.394483623449688, 8);
    expect(res(run(ex('hilltop-fs')), 'toa')).toBeCloseTo(0.056576, 9);
  });
});

describe('LoRa link budget — solve round trips', () => {
  it('range for a 12 dB margin, fed back, gives 12 dB (both path models, every SF)', () => {
    for (const model of ['fs', 'logd']) for (let sf = 7; sf <= 12; sf++) {
      const st = { ...def.defaults(), model, sf, solveFor: 'd', margin: 12 } as any;
      const r = run(st);
      expect(r.ok).toBe(true);
      const back = run({ ...st, solveFor: 'margin', d: res(r, 'd') });
      expect(Math.abs(res(back, 'margin') - 12)).toBeLessThan(1e-6);
    }
  });

  it('SF solve: fed back, the margin meets the target and the next lower SF does not', () => {
    for (const d of [1000, 3000, 6000, 12000]) {
      const st = { ...def.defaults(), solveFor: 'sf', d, margin: 10 } as any;
      const r = run(st);
      if (!r.ok) continue;
      const sf = res(r, 'sf');
      expect(res(run({ ...st, solveFor: 'margin', sf }), 'margin')).toBeGreaterThanOrEqual(10 - 1e-9);
      if (sf > 7) expect(res(run({ ...st, solveFor: 'margin', sf: sf - 1 }), 'margin')).toBeLessThan(10);
    }
  });
});

describe('LoRa link budget — errors and warnings', () => {
  it('each failure path has its own message', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ d: 0 }, 'Distance must be more than 0.'],
      [{ f: 0 }, 'Frequency must be more than 0.'],
      [{ model: 'logd', d0: 0 }, 'Reference distance must be more than 0.'],
      [{ band: 'custom', dc: 0 }, 'Duty-cycle limit must be more than 0.'],
      [{ bw: 100e3 }, 'Bandwidth must be 125, 250 or 500 kHz.'],
      [{ sf: 6 }, 'Spreading factor must be a whole number from 7 to 12.'],
      [{ pt: NaN }, 'Transmit power is not a number.'],
      [{ solveFor: 'd', margin: 400 }, 'Even at 1 m the fade margin would be only 117.4 dB, below the target (400 dB).'],
      [{ solveFor: 'd', margin: -300 }, 'The link keeps more than the target fade margin (−300 dB) beyond 10 000 km.'],
      [{ solveFor: 'sf', d: 2000, lx: 25, gt: -3, margin: 10 }, 'Even SF12 leaves only 9.3 dB of fade margin at 2 km, below the target (10 dB).'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(1);
    }
  });

  it('warnings: LDRO off on long symbols, duty cycle exceeded, e.r.p. over the band limit, inside d₀, near field, no link, low margin', () => {
    const has = (p: Record<string, unknown>, s: string) => run(p).warnings.some((w) => w.includes(s));
    expect(has({ sf: 12, ldro: 'off' }, 'mandates it above 16 ms')).toBe(true);
    expect(has({ sf: 12, ldro: 'auto' }, 'mandates')).toBe(false);
    expect(has({ sf: 12, pl: 255, band: 'N' }, 'longer than the 3.6 s of air time')).toBe(true);
    expect(has({ pt: 20, band: 'M' }, 'exceeds the 25 mW')).toBe(true);
    expect(has({ pt: 20, band: 'P' }, 'exceeds')).toBe(false);
    expect(has({ d: 50 }, 'inside the reference distance')).toBe(true);
    expect(has({ d: 1, f: 433e6, model: 'fs' }, 'wavelengths')).toBe(true);
    const nl = run({ d: 40e3 });
    expect(nl.status?.text).toBe('NO LINK');
    expect(nl.warnings.some((w) => w.includes('does not close'))).toBe(true);
    expect(run({ d: 10000 }).status?.text).toBe('LOW MARGIN');
  });

  it('physics: +1 SF = +2.5 dB margin and about twice the air time; BW ×2 = −3 dB; 1 dB per dB of power; 10·n dB per decade', () => {
    const m = (p: Record<string, unknown>) => res(run(p), 'margin');
    expect(m({ sf: 10 }) - m({ sf: 9 })).toBeCloseTo(2.5, 9);
    expect(m({ bw: 250e3 }) - m({})).toBeCloseTo(-3.0103, 3);
    expect(m({ pt: 15 }) - m({})).toBeCloseTo(1, 9);
    expect(m({ d: 50000 }) - m({ d: 5000 })).toBeCloseTo(-35, 9);
    const t = (p: Record<string, unknown>) => res(run(p), 'toa');
    for (let sf = 7; sf < 12; sf++) expect(t({ sf: sf + 1 }) / t({ sf })).toBeGreaterThan(1.5);
    expect(t({ pl: 50 })).toBeGreaterThan(t({ pl: 20 }));
    expect(t({ sf: 7, header: false })).toBeLessThan(t({ sf: 7 }));
    expect(res(run({ band: 'P' }), 'perHour')).toBeGreaterThan(res(run({ band: 'M' }), 'perHour'));
  });
});

describe('LoRa link budget — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    expect(res(run({}), 'margin')).toBeCloseTo(def.defaults().margin, 2);
    for (const e of def.examples!) {
      const r = runCompute(def, normalizeState(def, { ...def.defaults(), ...e.state }));
      expect(r.ok, e.id).toBe(true);
      expect(r.tables[0].rows.length).toBe(6);
      expect(r.graphs.length).toBe(2);
    }
    expect(res(run(ex('sf-basement')), 'sf')).toBe(11);
  });

  it('fuzz: 400 random states never throw, stay finite and in range', () => {
    const ok = fuzz(def, 400, 4242, (st, rnd) => {
      st.margin = -10 + 50 * rnd();
      st.bw = [125e3, 250e3, 500e3][Math.floor(rnd() * 3)];
    });
    expect(ok).toBeGreaterThan(200);
  });

  it('compute stays fast (< 50 ms)', () => {
    const t0 = performance.now();
    for (const e of def.examples!) run(e.state);
    expect((performance.now() - t0) / def.examples!.length).toBeLessThan(50);
  });
});

describe('LoRa link budget — harness regressions (2026-11-30)', () => {
  it('◎ SF from an analysed link rounds the margin down, so the entered SF still meets it', () => {
    const f = (def.fields[0] as any).fields.find((x: any) => x.key === 'sf');
    const st: any = { ...def.defaults(), ...ex('sf12-dutycycle') };
    st.margin = res(run(st), 'margin'); // 33.2376…
    f.onSolve(st, st);
    expect(st.margin).toBe(33.23);
    const r = run(st);
    expect(r.ok).toBe(true);
    expect(res(r, 'sf')).toBe(12);
  });
});

describe('LoRa link budget — review fixes (0.1.1, 2026-11-30)', () => {
  it('published time on air (Semtech LoRa Calculator / TTN airtime calculator): 46.336 ms SF7 13 B, 2465.79 ms SF12 51 B', () => {
    // 125 kHz, CR 4/5, 8-symbol preamble, explicit header, CRC on, LDRO auto (on at SF12)
    expect(lora({ sf: 7, pl: 13 }).toa * 1e3).toBeCloseTo(46.336, 3);
    expect(lora({ sf: 12, pl: 51 }).toa * 1e3).toBeCloseTo(2465.79, 2);
    expect(res(run({ sf: 12, pl: 51 }), 'toa') * 1e3).toBeCloseTo(2465.79, 2);
  });

  it('compute validates ranges the form enforces (API path)', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ pl: 300 }, 'Payload must be a whole number from 1 to 255 bytes (not 300).'],
      [{ pl: 20.5 }, 'Payload must be a whole number from 1 to 255 bytes (not 20.5).'],
      [{ preamble: -20 }, 'Preamble length must be a whole number from 6 to 65535 symbols (not -20).'],
      [{ nf: -5 }, 'Noise figure cannot be below 0 dB (not −5 dB).'],
      [{ ltx: -10 }, 'Tx cable loss cannot be below 0 dB (not −10 dB).'],
      [{ lx: -1 }, 'Extra losses cannot be below 0 dB (not −1 dB).'],
      [{ band: 'custom', dc: 2 }, 'Duty-cycle limit cannot be more than 100 %.'],
    ];
    for (const [p, msg] of cases) {
      const r = run(p);
      expect(r.ok, msg).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(1);
    }
  });

  it('warns when the frequency is outside the chosen EU868 sub-band, and outside the SX127x range', () => {
    const w = (p: Record<string, unknown>) => run(p).warnings.join(' ');
    expect(w({})).not.toMatch(/outside the chosen EU868 sub-band/);
    expect(w({ f: 915e6 })).toMatch(/outside the chosen EU868 sub-band/);
    expect(w({ f: 869.5e6, band: 'P' })).not.toMatch(/outside the chosen/);
    expect(w({ f: 915e6, band: 'none' })).not.toMatch(/outside the chosen/);
    expect(w({ f: 2.44e9, band: 'none' })).toMatch(/those of the SX127x/);
    expect(w({ f: 915e6, band: 'none' })).not.toMatch(/SX127x/);
  });

  it('band 56a (869.7–870 MHz, 5 mW): no duty-cycle limit, e.r.p. checked against 5 mW', () => {
    const r = run({ band: 'Q5', f: 869.85e6 });
    expect(res(r, 'dc')).toBe(1);
    expect(r.warnings.some((x) => x.includes('exceeds the 5 mW'))).toBe(true);
    expect(run({ band: 'Q5', f: 869.85e6, pt: 5 }).warnings.some((x) => x.includes('exceeds'))).toBe(false);
  });

  it('SF error text is precise about SF5/SF6; distances from 10 000 km are grouped with a space', () => {
    expect(run({ sf: 6 }).errorDetail?.[0]).toContain('on the SX127x SF6 works only with an implicit header');
    expect([grp(10000), grp(12345.6), grp(9958.58), grp(1.5)]).toEqual(['10 000', '12 350', '9959', '1.5']);
    expect(run({ solveFor: 'd', margin: -300 }).error).toContain('beyond 10 000 km');
  });
});
