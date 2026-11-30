import { describe, expect, it } from 'vitest';
import { def, type UsbState } from '@/calculators/usb-termination/def';
import { RP_TABLE, idleV, sinkReads, vHs, vcc } from '@/calculators/usb-termination/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<UsbState>) => def.compute({ ...def.defaults(), ...p });

describe('USB termination — specification values', () => {
  it('USB 2.0 §7.1.1.3: 17.78 mA into 22.5 Ω gives the 400 mV HS level', () => {
    expect(vHs(45)).toBeCloseTo(0.40005, 6);
  });
  it('USB 2.0 Table 7-7: 1.5 kΩ +5 % against 15 kΩ −5 % at V_TERM 3.0 V just meets V_IHZ 2.7 V', () => {
    expect(idleV(3.0, 1575, 14250)).toBeCloseTo(2.70142, 5);
    expect(res(run({}), 'vidleLo')).toBeCloseTo(2.7014218009478674, 12);
    // pull-up ECN: R_PU 1575 Ω is the most that keeps 2.7 V against 14.25 kΩ
    expect(idleV(3.0, 1575, 14250)).toBeGreaterThan(2.7);
  });
  it('Type-C R1.3 Table 4-20 values fall in the Table 4-32 windows (nominal)', () => {
    expect(sinkReads(vcc('r5', 5, 56e3, 0, 5.1e3))).toBe('def');
    expect(sinkReads(vcc('r5', 5, 22e3, 0, 5.1e3))).toBe('1a5');
    expect(sinkReads(vcc('r5', 5, 10e3, 0, 5.1e3))).toBe('3a0');
    expect(sinkReads(vcc('r33', 3.3, 36e3, 0, 5.1e3))).toBe('def');
    expect(sinkReads(vcc('r33', 3.3, 12e3, 0, 5.1e3))).toBe('1a5');
    expect(sinkReads(vcc('r33', 3.3, 4.7e3, 0, 5.1e3))).toBe('3a0');
    expect(sinkReads(vcc('isrc', 0, 0, 80e-6, 5.1e3))).toBe('def');
    expect(sinkReads(vcc('isrc', 0, 0, 180e-6, 5.1e3))).toBe('1a5');
    expect(sinkReads(vcc('isrc', 0, 0, 330e-6, 5.1e3))).toBe('3a0');
  });
  it('every Table 4-20 combination passes its window at all corners; a wrong Rp is caught', () => {
    for (const ccImpl of ['r5', 'r33', 'isrc'] as const)
      for (const adv of ['def', '1a5', '3a0'] as const) {
        const t = RP_TABLE[ccImpl][adv].v;
        const st: UsbState = { ...def.defaults(), ccImpl, adv, ...(ccImpl === 'isrc' ? { ip: t } : { rp: t, vpu: ccImpl === 'r5' ? 5 : 3.3 }) };
        const r = def.compute(st);
        expect(r.results.find((x) => x.key === 'vcc')!.tone, `${ccImpl}/${adv}`).toBe('pass');
        expect(res(r, 'srcOk'), `${ccImpl}/${adv}`).toBe(1);
      }
    const bad = run(def.examples!.find((e) => e.id === 'bad-rp')!.state);
    expect(bad.status?.text).toBe('OUT OF SPEC');
    expect(bad.details!.reads).toBe('1a5');
  });
  it('matches the Python reference (scratch C3/py/usb_ref.py)', () => {
    const a = run({ solveFor: 'z', rs: 26 });
    expect(res(a, 'vcc')).toBeCloseTo(0.940959409594096, 12);
    expect(res(a, 'vccLo')).toBeCloseTo(0.7873781148429035, 12);
    expect(res(a, 'vccHi')).toBeCloseTo(1.1639004149377594, 12);
    const b = run(def.examples!.find((e) => e.id === 'hs-phy')!.state);
    expect(res(b, 'rs')).toBeCloseTo(40, 12);
    expect(res(b, 'vcc')).toBeCloseTo(1.7173469387755103, 12);
    expect(res(b, 'vccLo')).toBeCloseTo(1.5107244094488186, 12);
  });
});

describe('USB termination — solve and physics', () => {
  it('rs ↔ z round trip', () => {
    for (const p of [{}, { speed: 'hs' as const, rdrv: 5, z: 45 }, { rdrv: 0, z: 30 }]) {
      const a = run({ ...p, solveFor: 'rs' });
      const b = run({ ...p, solveFor: 'z', rs: res(a, 'rs') });
      expect(res(b, 'z') / res(a, 'z')).toBeCloseTo(1, 12);
    }
  });
  it('warnings: outside window, spread corners, low idle, CC window, Ra, HS level', () => {
    const has = (r: CalcReport, t: string) => r.warnings.some((w) => w.includes(t));
    expect(has(run({ solveFor: 'z', rs: 47 }), 'outside the 28–44 Ω window')).toBe(true);
    expect(has(run({ solveFor: 'z', rs: 27, rdrv: 15, spread: 40 }), 'driver spread')).toBe(true);
    expect(has(run({ rpu: 2200 }), 'below the 2.7 V')).toBe(true);
    expect(has(run({ vterm: 5 }), 'above 3.6 V')).toBe(true);
    expect(has(run({ rp: 15e3 }), 'not inside the 1.5 A')).toBe(true);
    expect(has(run({ adv: '3a0', rp: 10e3, ra: 3000 }), 'marked cable')).toBe(true);
    expect(has(run({ speed: 'hs', solveFor: 'z', rdrv: 5, rs: 0 }), 'HS high level')).toBe(true);
  });
});

type Num = { key: string; min: number; max: number };
function collect(fields: FieldSpec[], nums: Num[], sels: { key: string; options: (string | number)[] }[]) {
  for (const f of fields) {
    if (f.kind === 'section' || f.kind === 'group') collect(f.fields, nums, sels);
    else if (f.kind === 'number') nums.push({ key: f.key, min: f.min ?? 0, max: f.max ?? 1 });
    else if (f.kind === 'select') sels.push({ key: f.key, options: f.options.map((o) => (typeof o === 'object' ? o.value : o)) });
  }
}
const BAD = /NaN|undefined|Infinity|\[object/;

describe('USB termination — fuzz (400 states through runCompute)', () => {
  it('never throws; finite results; clean text', () => {
    const nums: Num[] = [];
    const sels: { key: string; options: (string | number)[] }[] = [];
    collect(def.fields as FieldSpec[], nums, sels);
    let x = 777;
    const rnd = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const st: Record<string, unknown> = { ...def.defaults() };
      for (const f of nums) st[f.key] = f.min > 0 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd();
      for (const f of sels) st[f.key] = f.options[Math.floor(rnd() * f.options.length)];
      st.solveFor = i % 2 ? 'z' : 'rs';
      let r!: CalcReport;
      expect(() => (r = runCompute(def, normalizeState(def, st)))).not.toThrow();
      if (!r.ok) {
        expect(r.error).not.toMatch(BAD);
        expect(r.errorDetail?.length).toBeGreaterThan(0);
        continue;
      }
      ok++;
      for (const it of r.results) {
        if (typeof it.value === 'number') expect(Number.isFinite(it.value), it.key).toBe(true);
        expect(it.display, it.key).not.toMatch(BAD);
      }
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(BAD);
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of s.y) expect(Number.isFinite(y)).toBe(true);
      for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(v).not.toMatch(BAD);
    }
    expect(ok).toBeGreaterThan(250);
  });
});

describe('USB termination — review regressions (0.1.1)', () => {
  const has = (r: CalcReport, t: string) => r.warnings.some((w) => w.includes(t));
  it('R_S range says no resistor fits when the driver spread is wider than the window (rdrv 20 Ω, ±100 %)', () => {
    const r = run({ solveFor: 'z', rdrv: 20, spread: 100, rs: 10 });
    expect(r.results.find((x) => x.key === 'rsWin')!.display).toBe('none: driver spread wider than the window');
    expect(has(r, 'No series resistor keeps both driver corners inside')).toBe(true);
    expect(run({}).results.find((x) => x.key === 'rsWin')!.display).toMatch(/^\d.* … \d/);
  });
  it('Ra is checked at the Table 4-22 worst case (1.2 kΩ) even when a smaller Ra is entered', () => {
    // 3.0 A, 10 kΩ ± 5 % to 5.5 V: 1.2 kΩ gives 0.70 V < 0.75 V; a 1.5 A source with a 15 kΩ Rp would give 0.4 V > 0.35 V
    const r = run({ adv: '1a5', rp: 15e3, ra: 800 });
    expect(r.details!.vRaHi).toBeCloseTo((5.5 * 1200) / (15e3 * 0.95 + 1200), 9);
    expect(has(r, 'marked cable')).toBe(true);
    expect(has(run({}), 'marked cable')).toBe(false);
  });
  it('Rd ± 20 % (Table 4-21) checks only the attach window and notes that the sink reads Default power', () => {
    const r = run({ rdTol: 0.2 });
    expect(r.results.find((x) => x.key === 'vcc')!.tone).toBe('pass');
    expect(r.notes.some((n) => n.includes('± 20 % Rd sink cannot read'))).toBe(true);
    expect(run({ rdTol: 0.2, adv: 'def', rp: 56e3 }).notes.some((n) => n.includes('cannot read'))).toBe(false);
  });
  it('LS note cites 200–450 pF; the 5 mV window allowance is stated', () => {
    expect(run({ speed: 'ls', solveFor: 'z', rs: 27 }).notes.some((n) => n.includes('200–450 pF'))).toBe(true);
    expect(run({}).notes.some((n) => n.includes('5 mV of slack'))).toBe(true);
  });
});

describe('USB termination — examples and errors', () => {
  it('first example equals the defaults; every example computes; defaults within spec', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
    const d = run({});
    expect(d.status?.text).toBe('WITHIN SPEC');
    expect(d.warnings).toEqual([]);
  });
  it('every failure path has a short message and an explanation', () => {
    const err = (p: Record<string, unknown>, msg: string) => {
      const x = run(p as Partial<UsbState>);
      expect(x.ok, msg).toBe(false);
      expect(x.error).toBe(msg);
      expect(x.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'rs', rdrv: 50, z: 45 }, 'The driver alone (50 Ω) is already above the output impedance target (45 Ω).');
    err({ solveFor: 'rs', z: 0 }, 'Output impedance must be more than 0.');
    err({ solveFor: 'z', rs: -1 }, 'Series resistor cannot be negative.');
    err({ rdrv: -1 }, 'Driver impedance cannot be negative.');
    err({ spread: -1 }, 'Driver spread cannot be negative.');
    err({ rpu: 0 }, 'Device pull-up must be more than 0.');
    err({ rd: NaN }, 'Sink pull-down Rd is not a number.');
    err({ ccImpl: 'isrc', ip: 0 }, 'Pull-up current must be more than 0.');
    err({ vpu: 0 }, 'Rp supply must be more than 0.');
    err({ rp: 0 }, 'Pull-up Rp must be more than 0.');
    err({ speed: 'xs' }, 'Speed must be high, full or low speed.');
    err({ rdTol: 0.15 }, 'Rd tolerance must be ± 10 % or ± 20 %.');
    err({ adv: '5a' }, 'Pick a source pull-up and an advertised current from the lists.');
  });
});
