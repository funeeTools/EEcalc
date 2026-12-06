import { describe, expect, it } from 'vitest';
import { def, type EsdState, partFrom } from '@/calculators/esd-protection/def';
import { T10, T30, T60, cForLoss, cForRise, discharge, iecCurrent, shuntLoss, surgeEnergy, surgeShape } from '@/calculators/esd-protection/model';
import { runCompute } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';

const val = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<EsdState>) => def.compute({ ...def.defaults(), ...p } as EsdState);
const W = (p: Partial<EsdState>) => run(p).warnings.join(' | ');
const open = { vint: null, rint: 1, rs: 0 };

describe('ESD protection — waveform and models against published values', () => {
  it('IEC 61000-4-2:2008 Table 3: 3.75 A/kV first peak (±15 %), 0.8 ns rise (±25 %), 2 A/kV at 30 ns and 1 A/kV at 60 ns (±30 %)', () => {
    let pk = 0;
    for (let t = 1e-12; t < 5e-9; t += 1e-12) pk = Math.max(pk, iecCurrent(t, 1000));
    expect(pk).toBeCloseTo(3.73, 2);
    let t10 = 0;
    let t90 = 0;
    for (let t = 1e-12; t < 3e-9; t += 1e-13) {
      if (!t10 && iecCurrent(t, 1000) >= 0.1 * pk) t10 = t;
      if (!t90 && iecCurrent(t, 1000) >= 0.9 * pk) t90 = t;
    }
    expect(t10).toBeCloseTo(T10, 12);
    expect((t90 - t10) / 1e-9).toBeCloseTo(0.81, 2);
    expect(iecCurrent(T30, 1000)).toBeCloseTo(2.003, 3);
    expect(iecCurrent(T60, 1000)).toBeCloseTo(1.004, 3);
  });
  it('8/20 µs surge shape (IEEE C62.41.2 Annex B form): front time 8.02 µs and duration 19.94 µs per IEC 61000-4-5', () => {
    let t10 = 0;
    let t90 = 0;
    let t50 = 0;
    for (let t = 1e-9; t < 60e-6; t += 1e-9) {
      const i = surgeShape(t);
      if (!t10 && i >= 0.1) t10 = t;
      if (!t90 && i >= 0.9) t90 = t;
      if (t > 12e-6 && !t50 && i <= 0.5) t50 = t;
    }
    const T1 = 1.25 * (t90 - t10);
    expect(T1 / 1e-6).toBeCloseTo(8.02, 1);
    expect((t50 - (t10 - 0.1 * T1)) / 1e-6).toBeCloseTo(19.94, 1);
    // energy with a constant 10 V clamp equals 10 V × the charge of the pulse
    let q = 0;
    for (let t = 0; t < 200e-6; t += 1e-9) q += surgeShape(t) * 1e-9;
    expect(surgeEnergy(1, 10, 10, 1)).toBeCloseTo(10 * q, 9);
  });
  it('ESD2CANFD24-Q1 datasheet (SLVSFW5D §5.9 Fig. 5-10): +8 kV clamped waveform reads 27.3 V at 30 ns; the model (V_BR minimum) is above it, within 20 %', () => {
    const r = run({});
    expect(val(r, 'vic')).toBeGreaterThan(27.3);
    expect(val(r, 'vic') / 27.3 - 1).toBeLessThan(0.2);
  });
  it('old compare page’s Python value (KCL by bisection, no stub): USB 2.0 default R_s = 24.574 Ω for 1 A, line at 29.574 V', () => {
    const ex = def.examples!.find((e) => e.id === 'cmp-usb2')!.state;
    const r = run({ ...ex, lstub: 0 });
    expect(val(r, 'rs')).toBeCloseTo(24.574, 3);
    expect(val(r, 'vline')).toBeCloseTo(29.574, 3);
  });
  it('changing the level or the discharge leaves a solved test voltage (back to analysis)', () => {
    const st: any = { ...def.defaults(), solveFor: 'vesd' };
    const f = (def.fields[1] as any).fields;
    f[1].apply('3', st, st);
    expect(st.solveFor).toBe('an');
    expect(st.vesd).toBe(8000);
  });
  it('TPD2E001: onset V_CC + 0.95 V (SLLS684I V_F max), typical R_dyn 1.2 Ω (TI parametrics); 24 A stays below the datasheet maximum V_CC + 60 V', () => {
    const p = partFrom('tpd2e001');
    expect(p.r).toBe(1.2);
    expect(p.v0 + p.r * 24).toBeLessThan(60);
  });
  it('independent Python reference (2 ps trapezoidal integration, numeric di/dt)', () => {
    const a = discharge(8000, { v0: 25.5, r: 0.45 }, 1e-9, open, 62e-9);
    expect(a.vic30).toBeCloseTo(32.429540666218585, 3);
    expect(a.vicPeak / 68.03378977138694 - 1).toBeLessThan(2e-3);
    const b = discharge(8000, { v0: 6.5, r: 0.8 }, 0.5e-9, { vint: 4, rint: 1, rs: 10 }, 62e-9);
    expect(b.vic30).toBeCloseTo(5.287031911663842, 3);
    expect(b.iic30).toBeCloseTo(1.287031911663842, 3);
    expect(Math.abs(b.iicPeak / 2.7931352409263432 - 1)).toBeLessThan(2e-3);
  });
  it('capacitance on a matched line: loss, budget from loss and from rise time are consistent', () => {
    const c = cForLoss(0.5, 1e9, 50);
    expect(shuntLoss(1e9, c, 50)).toBeCloseTo(0.5, 12);
    const cr = cForRise(1e-9, 0.1, 50);
    expect(Math.hypot(1e-9, 1.1 * 50 * cr) / 1e-9).toBeCloseTo(1.1, 12);
  });
});

describe('ESD protection — page values', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) {
      const r = runCompute(def, structuredClone({ ...def.defaults(), ...ex.state }) as any);
      expect(r.ok, ex.id + ' ' + r.error).toBe(true);
    }
  });
  it('defaults: the CAN clamp passes at 30 ns while the 1 nH spike is above the 58 V limit', () => {
    const r = run({});
    expect(r.status?.text).toBe('PASS (spike above limit)');
    expect(val(r, 'vicPeak')).toBeGreaterThan(58);
  });
  it('round trips: every solve recovers the analysed target to 1e-6', () => {
    const one = { part: partFrom('tpd1e10b06'), vwork: 3.3, iface: 'custom', vicmax: 60 };
    const base = run({ ...one, measure: 'peak' });
    const v = val(base, 'vic');
    for (const [sf, key, ref] of [['vesd', 'vesd', 8000], ['rdyn', 'part.r', 0.38], ['lstub', 'lstub', 1e-9]] as const) {
      const st: any = structuredClone({ ...def.defaults(), ...one, measure: 'peak', solveFor: sf, vic: v });
      const r = runCompute(def, st);
      expect(r.ok, sf + r.error).toBe(true);
      expect(Math.abs(val(r, key) / ref - 1), sf).toBeLessThan(1e-6);
    }
    const ex = def.examples!.find((e) => e.id === 'cmp-usb2')!.state;
    const cb = run({ ...ex, solveFor: 'an', rs: 22 });
    const st: any = structuredClone({ ...def.defaults(), ...ex, solveFor: 'rs', iic: val(cb, 'iic'), rs: 1 });
    const rr = runCompute(def, st);
    expect(rr.ok).toBe(true);
    expect(Math.abs(st.rs / 22 - 1)).toBeLessThan(1e-6);
  });
  it('review fixes: stub ◎ after a test-voltage solve, Custom TVS from a steering part, non-monotone test-voltage solve', () => {
    const st: any = structuredClone({ ...def.defaults(), ...def.examples!.find((e) => e.id === 'level')!.state });
    runCompute(def, st);
    const stubField = (def.fields[2] as any).fields.find((f: any) => f.key === 'lstub');
    stubField.onSolve(st, st);
    expect(runCompute(def, st).ok).toBe(true);
    expect(Math.abs(st.lstub / 0.5e-9 - 1)).toBeLessThan(1e-6);
    const cs: any = structuredClone({ ...def.defaults(), ...def.examples!.find((e) => e.id === 'cmp-usb2')!.state });
    const presetField = (def.fields.find((f: any) => f.title === 'Candidates') as any).fields[0].fields[0].fields[0];
    cs.cands[1].preset = 'custom-tvs';
    presetField.apply('custom-tvs', cs.cands[1], cs);
    expect(cs.cands[1].vrwm).toBeLessThan(cs.cands[1].v0);
    expect(runCompute(def, cs).ok).toBe(true);
    const r = run({ part: partFrom('custom-poly'), solveFor: 'vesd', vic: 149.9 });
    expect(r.ok).toBe(true);
    expect(val(r, 'vesd')).toBe(50e3);
    expect(r.notes.join(' ')).toContain('only from about');
  });
  it('examples: the 24 V line fails standoff and surge; the GPIO comparison sizes R_s for 2 A', () => {
    const w = run(def.examples!.find((e) => e.id === 'wrong-standoff')!.state);
    expect(w.status?.text).toBe('FAIL');
    expect(w.warnings.join(' ')).toContain('below the working voltage');
    expect(w.warnings.join(' ')).toContain('8/20 µs rating');
    const g = run(def.examples!.find((e) => e.id === 'cmp-gpio')!.state);
    expect(g.ok).toBe(true);
    expect(val(g, 'iic')).toBeCloseTo(2, 6);
  });
  it('series resistor: 0 Ω when the clamp alone meets the target; a 0 A target is allowed', () => {
    const ex = def.examples!.find((e) => e.id === 'cmp-usb2')!.state;
    expect(val(run({ ...ex, iic: 100 }), 'rs')).toBe(0);
    const r = run({ ...ex, cands: [partFrom('tpd4e05u06')], vint: 100, iic: 0 });
    expect(r.ok).toBe(true);
    expect(val(r, 'iic')).toBeLessThan(1e-9);
  });
  it('highest test voltage is capped at 50 kV with a note when every level passes', () => {
    const r = run({ solveFor: 'vesd', vic: 1e5, vicmax: 1e5 });
    expect(val(r, 'vesd')).toBe(50e3);
    expect(r.notes.join(' ')).toContain('capped');
  });
});

describe('ESD protection — physics sanity', () => {
  it('IC voltage rises with test voltage, R_dyn and stub (peak); IC current falls with R_s', () => {
    const pk = (p: Partial<EsdState>) => val(run({ measure: 'peak', ...p }), 'vic');
    expect(pk({ vesd: 6000 })).toBeLessThan(pk({}));
    expect(pk({ part: { ...partFrom('esd2canfd24'), r: 0.9 } })).toBeGreaterThan(pk({}));
    expect(pk({ lstub: 2e-9 })).toBeGreaterThan(pk({}));
    const ex = def.examples!.find((e) => e.id === 'cmp-usb2')!.state;
    let last = Infinity;
    for (const rs of [0, 2, 5, 10, 30, 100]) {
      const i = val(run({ ...ex, solveFor: 'an', rs }), 'iic');
      expect(i).toBeLessThan(last);
      last = i;
    }
  });
  it('with no stub and no IC clamp the IC sees exactly V₀ + R·I', () => {
    const s = discharge(8000, { v0: 10, r: 1 }, 0, open);
    expect(s.vic30).toBeCloseTo(10 + iecCurrent(T30, 8000), 3);
  });
});

describe('ESD protection — warnings', () => {
  it('each check raises its warning', () => {
    expect(W({})).toContain('first-nanosecond spike');
    expect(W({ vicmax: 30 })).toContain('above its 30 V limit');
    expect(W({ vwork: 30, iface: 'custom' })).toContain('below the working voltage');
    expect(W({ vesd: 30e3, level: 'x' })).toContain('rated for 25 kV');
    expect(W({ part: partFrom('pgb1010603'), mode: 'air', level: '4', vesd: 15e3 })).toContain('states no IEC air rating');
    expect(W({ part: partFrom('tpd1e10b06'), fsig: 2e9, iface: 'custom' })).toContain('above the');
    expect(W({ irmax: 1e-9 })).toContain('leaks up to');
    expect(W({ part: partFrom('pgb1010603'), irmax: 1e-6 })).toContain('leakage of');
    expect(W({ part: partFrom('pgb1010603') })).toContain('trigger voltage');
    expect(W({ isurge: 10 })).toContain('8/20 µs rating');
    expect(W({ part: { ...partFrom('tpd4e05u06'), ipp: 0.1, ppp: 0.7 }, vwork: 3.3, iface: 'custom' })).toContain('more than it absorbs');
    const ex = def.examples!.find((e) => e.id === 'cmp-usb2')!.state;
    expect(W({ ...ex, solveFor: 'an', rs: 0 })).toContain('HBM rating suggests');
    expect(W({ ...ex })).toContain('low-pass');
    expect(W({ ...ex, solveFor: 'an', ilmax: 1e-5 })).toContain('No candidate passes');
  });
});

describe('ESD protection — errors', () => {
  const err = (p: Partial<EsdState>) => run(p).error;
  it('bad inputs', () => {
    expect(err({ vesd: NaN })).toBe('Test voltage is not a number.');
    expect(err({ vesd: 0 })).toBe('Test voltage must be more than 0.');
    expect(err({ z0: 0 })).toBe('Line impedance must be more than 0.');
    expect(err({ fsig: 0 })).toBe('Signal frequency must be more than 0.');
    expect(err({ vicmax: 0 })).toBe('IC voltage limit must be more than 0.');
    expect(err({ pin: 'clamp', rint: 0 })).toBe('The IC clamp onset and resistance must be more than 0.');
    expect(err({ pin: 'clamp', vhbm: 0 })).toBe('IC HBM rating must be more than 0.');
    expect(err({ part: { ...partFrom('esd2canfd24'), vrwm: 30 } })).toBe('The part’s standoff voltage (30 V) is above its breakdown voltage (25.5 V).');
    expect(err({ part: { ...partFrom('esd2canfd24'), ppp: 50 } })).toBe('The clamp voltage implied by the 8/20 µs ratings (14.29 V) is below the breakdown voltage (25.5 V).');
    expect(err({ view: 'compare', cands: [] })).toBe('Add at least one candidate.');
    expect(err({ solveFor: 'zz' as any })).toBe('Unknown solve-for choice "zz".');
    expect(err({ view: 'compare', solveFor: 'rdyn' })).toBe('The dynamic resistance can be solved only in the one-part view.');
    expect(err({ solveFor: 'rs' })).toBe('The series resistor can be solved only when the IC pin has its own clamp.');
  });
  it('solves with no answer', () => {
    expect(err({ solveFor: 'vesd', measure: 'peak', vic: 20 })).toBe('The target voltage at the IC (20 V) is not above the clamp onset (25.5 V).');
    expect(err({ solveFor: 'vesd', measure: 'peak', vic: 26 })).toBe('No test voltage from 100 V to 50 kV keeps the voltage at the IC at or below the target (26 V).');
    expect(err({ solveFor: 'rdyn', measure: 'peak', vic: 30 })).toMatch(/^Even with no dynamic resistance the voltage at the IC \(.*\) is above the target \(30 V\)\.$/);
    expect(err({ solveFor: 'rdyn', vic: 1e5 })).toBe('Even a dynamic resistance of 100 Ω keeps the voltage at the IC below the target (100 kV).');
    expect(err({ solveFor: 'lstub', measure: 'peak', vic: 30 })).toMatch(/^Even with no stub the peak voltage at the IC \(.*\) is above the target \(30 V\)\.$/);
    expect(err({ solveFor: 'lstub', measure: 'peak', vic: 1e5 })).toBe('Even a 1 µH stub keeps the peak voltage at the IC below the target (100 kV).');
    const ex = def.examples!.find((e) => e.id === 'cmp-usb2')!.state;
    expect(run({ ...ex, cands: [partFrom('pgb1010603')], iic: 0.0001 }).error).toMatch(/^Even 100 kΩ in series leaves more current in the IC \(.*\) than the target \(100 µA\)\.$/);
  });
});

describe('ESD protection — fuzz through runCompute', () => {
  it('300+ random states: no throw, finite or null values, clean text, errors explained', () => {
    let seed = 5;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const lu = (a: number, b: number) => a * (b / a) ** rnd();
    const keys = ['esd2canfd24', 'tpd1e10b06', 'tpd4e05u06', 'tpd2e001', 'pgb1010603', 'custom-tvs', 'custom-poly', 'custom-steer'];
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    let ok = 0;
    for (let i = 0; i < 320; i++) {
      const mk = () => {
        const p = partFrom(pick(keys));
        if (rnd() < 0.3) p.r = lu(0.01, 100);
        if (rnd() < 0.3) p.c = lu(1e-15, 1e-6);
        return p;
      };
      const st: any = {
        ...def.defaults(),
        view: pick(['one', 'compare']),
        solveFor: pick(['an', 'an', 'vesd', 'rdyn', 'lstub', 'rs']),
        mode: pick(['contact', 'air']),
        vesd: lu(100, 50e3),
        vwork: rnd() * 50,
        z0: lu(1, 1000),
        fsig: lu(1, 100e9),
        budget: pick(['loss', 'rise']),
        lstub: rnd() < 0.2 ? 0 : lu(1e-12, 1e-6),
        part: mk(),
        cands: Array.from({ length: 1 + Math.floor(rnd() * 4) }, mk),
        pick: 1 + Math.floor(rnd() * 4),
        pin: pick(['open', 'clamp']),
        vicmax: lu(0.1, 2000),
        vint: lu(0.1, 1000),
        rint: lu(0.01, 1e4),
        vhbm: rnd() < 0.3 ? null : lu(1, 1e5),
        rs: rnd() < 0.2 ? 0 : lu(0.1, 1e5),
        measure: pick(['t30', 'peak']),
        vic: lu(1, 1e4),
        iic: rnd() * 30,
        isurge: rnd() < 0.5 ? null : lu(0.1, 1e3),
        irmax: rnd() < 0.5 ? null : lu(1e-12, 0.1),
      };
      const r = runCompute(def, st);
      for (const x of r.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display, x.key).not.toMatch(/NaN|undefined|Infinity|\[object/);
      }
      for (const g of r.graphs) for (const s of g.series ?? []) for (const y of [...s.x, ...s.y]) if (!Number.isFinite(y)) expect.fail(`${g.id}/${s.label}`);
      for (const w of [...r.warnings, ...r.notes, r.summary ?? '']) expect(w).not.toMatch(/NaN|undefined|Infinity/);
      if (!r.ok) {
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toMatch(/could not be calculated/);
      } else ok++;
      if (st.solveFor === 'an' && !(st.part.preset.startsWith('custom-tvs') || st.part.preset === 'custom-steer')) expect(r.ok, JSON.stringify(st) + r.error).toBe(true);
    }
    expect(ok).toBeGreaterThan(150);
  });
});
