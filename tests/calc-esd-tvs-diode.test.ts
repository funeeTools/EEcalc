import { describe, expect, it } from 'vitest';
import { def, type TvsState } from '@/calculators/esd-tvs-diode/def';
import { Q2_820, Q820, TAU_820, WAVE, i820, iec4kV, lineLoading } from '@/calculators/esd-tvs-diode/model';
import type { CalcReport } from '@/core/calc/types';
import { fuzz } from './fuzz-gen3';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<TvsState>) => def.compute({ ...def.defaults(), ...p });

describe('ESD TVS — references', () => {
  it('IEC 61000-4-2:2008 Table 3 at 4 kV: first peak 15 A ±15 %, rise 0.8 ns ±25 %, 8 A at 30 ns and 4 A at 60 ns ±30 % (Python: 14.921 A, 0.8110 ns, 8.0112 A, 4.0177 A)', () => {
    expect(WAVE.ip).toBeCloseTo(14.92129256467671, 9);
    expect(WAVE.tr).toBeCloseTo(8.110192189535462e-10, 17);
    expect(WAVE.i30).toBeCloseTo(8.01117151902657, 8);
    expect(WAVE.i60).toBeCloseTo(4.0177410791456145, 8);
    expect(Math.abs(WAVE.ip / 15 - 1)).toBeLessThan(0.15);
    expect(Math.abs(WAVE.tr / 0.8e-9 - 1)).toBeLessThan(0.25);
    // 8 kV level 4: 30 A, 16 A, 8 A
    const r = run({});
    expect(res(r, 'ip') / 30).toBeGreaterThan(0.85);
    expect(res(r, 'i30') / 16).toBeCloseTo(1, 1);
    expect(res(r, 'i60') / 8).toBeCloseTo(1, 1);
  });
  it('matches the Python re-implementation (numeric derivative, 2 ps grid) for the default CAN line', () => {
    const r = run({});
    expect(res(r, 'vPk')).toBeCloseTo(32.42978830965092, 8);
    expect(res(r, 'vPeak') / 68.03379016682173).toBeCloseTo(1, 5);
    expect(res(r, 'eEsd') / 3.640475470717016e-5).toBeCloseTo(1, 4);
    expect((res(r, 'eEsd') / res(r, 'eRatio')) / 0.0020906308990775754).toBeCloseTo(1, 5);
    expect(res(run({ ...def.examples![2].state, solveFor: 'vPk', metric: 't30', lStub: 0 }), 'vPk')).toBeCloseTo(12.088490354460195, 8);
  });
  it('8/20 µs shape: front 1.25·(t90 − t10) = 8.02 µs, duration from the virtual origin 19.94 µs; closed-form integrals', () => {
    const t = (lvl: number, a: number, b: number) => {
      for (let i = 0; i < 200; i++) {
        const m = (a + b) / 2;
        if (i820(m) < lvl === i820(a) < lvl) a = m;
        else b = m;
      }
      return a;
    };
    const tp = 3 * TAU_820;
    expect(i820(tp)).toBeCloseTo(1, 12);
    const t10 = t(0.1, 1e-12, tp);
    const t90 = t(0.9, 1e-12, tp);
    const t50 = t(0.5, tp, 20 * tp);
    const T1 = 1.25 * (t90 - t10);
    expect(T1 / 8e-6).toBeCloseTo(1, 2);
    expect((t50 - (t10 - 0.1 * T1)) / 20e-6).toBeCloseTo(1, 2);
    let q = 0;
    let q2 = 0;
    const dt = 1e-9;
    for (let x = 0; x < 40 * TAU_820; x += dt) {
      q += i820(x) * dt;
      q2 += i820(x) ** 2 * dt;
    }
    expect(q / Q820).toBeCloseTo(1, 5);
    expect(q2 / Q2_820).toBeCloseTo(1, 5);
  });
  it('datasheet comparison (no published clamp worked example): ESD2CANFD24-Q1 measures 27.3 V at 30 ns at +8 kV; the V_BR(min) + R_dyn model is conservative by under 25 %', () => {
    const r = run({ lStub: 0 });
    expect(res(r, 'v30')).toBeGreaterThan(27.3);
    expect(res(r, 'v30') / 27.3).toBeLessThan(1.25);
  });
  it('shunt C on a matched line: f3dB = 1/(πZ₀C), 3.01 dB there; rise time 2.2·Z₀C/2', () => {
    const l = lineLoading(1e-12, 50, 1 / (Math.PI * 50 * 1e-12));
    expect(l.il).toBeCloseTo(3.0103, 4);
    expect(l.tr).toBeCloseTo(55e-12, 20);
  });
});

describe('ESD TVS — physics', () => {
  it('IC voltage rises with test voltage, R_dyn and L_stub; zero current at t = 0', () => {
    expect(iec4kV(0)).toBe(0);
    expect(res(run({ vEsd: 4000, level: 'x' }), 'vPk')).toBeLessThan(res(run({}), 'vPk'));
    expect(res(run({ rdyn: 0.9 }), 'vPk')).toBeGreaterThan(res(run({}), 'vPk'));
    expect(res(run({ lStub: 2e-9 }), 'vPeak')).toBeGreaterThan(res(run({}), 'vPeak'));
    // without stub inductance the whole-pulse peak is the TVS voltage at the first peak
    const r = run({ lStub: 0 });
    expect(res(r, 'vPeak')).toBeCloseTo(res(r, 'vTvs'), 6);
  });
  it('the level table judges all eight IEC levels', () => {
    const t = run({}).tables[0];
    expect(t.rows.length).toBe(8);
    expect(t.rowTones?.every((x) => x === 'pass' || x === 'warn' || x === 'fail')).toBe(true);
  });
});

describe('ESD TVS — solve round trips', () => {
  it('test voltage, R_dyn and L_stub, both measures: feed back → the target IC voltage', () => {
    for (const metric of ['peak', 't30'] as const)
      for (const [k, vPk] of [['vEsd', 45], ['rdyn', 70], ['lStub', 70]] as const) {
        const base = { metric, level: 'x' as const };
        const r = run({ ...base, solveFor: k, vPk });
        expect(r.ok, `${metric} ${k} ${r.error}`).toBe(true);
        const back = run({ ...base, solveFor: 'vPk', [k]: res(r, k), metric: k === 'lStub' ? 'peak' : metric });
        expect(res(back, 'vPk') / vPk).toBeCloseTo(1, 7);
      }
  });
  it('changing the level or the discharge mode leaves a solved test voltage', () => {
    const f = def.fields.flatMap((x) => (x.kind === 'section' ? x.fields : [x])).find((x) => x.kind === 'select' && x.key === 'level');
    const st = { ...def.defaults(), solveFor: 'vEsd' } as TvsState;
    if (f && f.kind === 'select') f.apply!('2', st, st);
    expect(st.solveFor).toBe('vPk');
    expect(st.vEsd).toBe(4000);
  });
});

describe('ESD TVS — warnings and verdict', () => {
  it('spike, IC over limit, standoff, rating, surge, capacitance', () => {
    const d = run({});
    expect(d.status?.text).toBe('PASS (spike above limit)');
    expect(d.warnings.some((w) => w.includes('first-nanosecond spike'))).toBe(true);
    expect(run({ vAbs: 20 }).warnings.some((w) => w.includes('above its limit'))).toBe(true);
    const bad = run(def.examples!.find((e) => e.id === 'wrong-standoff')!.state);
    expect(bad.status?.text).toBe('FAIL');
    expect(bad.warnings.some((w) => w.includes('standoff voltage'))).toBe(true);
    expect(bad.warnings.some((w) => w.includes('surge exceeds'))).toBe(true);
    expect(run({ ratC: 4000 }).warnings.some((w) => w.includes('rated for'))).toBe(true);
    expect(run({ cj: 30e-12, fSig: 1e9 }).warnings.some((w) => w.includes('capacitance'))).toBe(true);
    expect(run({ vWork: 24 }).warnings.some((w) => w.includes('within 10 %'))).toBe(true);
    expect(run({ lStub: 0.2e-9 }).warnings).toEqual([]);
    expect(run({ mode: 'air' }).notes.some((n) => n.includes('air-discharge'))).toBe(true);
  });
});

describe('ESD TVS — errors (style guide §5b)', () => {
  const err = (p: Partial<TvsState>) => {
    const r = run(p);
    expect(r.ok, JSON.stringify(p)).toBe(false);
    expect(r.errorDetail?.length).toBeGreaterThan(0);
    return r.error;
  };
  it('every failure path has its short message', () => {
    expect(err({ vEsd: NaN })).toBe('Test voltage is not a number.');
    expect(err({ vEsd: 0 })).toBe('Test voltage must be more than 0.');
    expect(err({ vrwm: 0 })).toBe('Standoff voltage must be more than 0.');
    expect(err({ vbr: 0 })).toBe('Breakdown voltage must be more than 0.');
    expect(err({ rdyn: -1 })).toBe('Dynamic resistance cannot be negative.');
    expect(err({ cj: -1 })).toBe('Capacitance cannot be negative.');
    expect(err({ ileak: -1 })).toBe('Leakage cannot be negative.');
    expect(err({ vWork: -1 })).toBe('Working voltage cannot be negative.');
    expect(err({ lStub: -1 })).toBe('Stub inductance cannot be negative.');
    expect(err({ vAbs: 0 })).toBe('IC voltage limit must be more than 0.');
    expect(err({ solveFor: 'rdyn', vPk: 0 })).toBe('Voltage at the IC must be more than 0.');
    expect(err({ fSig: 0 })).toBe('Signal frequency must be more than 0.');
    expect(err({ z0: 0 })).toBe('Line impedance must be more than 0.');
    expect(err({ ratC: -1 })).toBe('IEC contact rating cannot be negative.');
    expect(err({ ratA: -1 })).toBe('IEC air rating cannot be negative.');
    expect(err({ ipp: 0 })).toBe('Peak pulse current must be more than 0.');
    expect(err({ ppp: 0 })).toBe('Peak pulse power must be more than 0.');
    expect(err({ iSurge: -1 })).toBe('Surge current cannot be negative.');
    expect(err({ vrwm: 30 })).toBe('The standoff voltage (30 V) cannot be above the breakdown voltage (25.5 V).');
    expect(err({ ppp: 50 })).toBe('The peak pulse power (50 W) at the peak pulse current (3.5 A) implies a clamp voltage (14.3 V) below the breakdown voltage (25.5 V).');
    expect(err({ solveFor: 'vEsd', vPk: 20 })).toBe('The target voltage at the IC (20 V) must be above the TVS breakdown voltage (25.5 V).');
    expect(err({ solveFor: 'vEsd', vPk: 25.6, metric: 'peak' })).toBe('The IC voltage would reach the target already at about 18.8 V, below the 100 V this calculator accepts.');
    expect(err({ solveFor: 'rdyn', vPk: 40, metric: 'peak' })).toBe('Even with no dynamic resistance the voltage at the IC (62.98 V) is above the target (40 V).');
    expect(err({ solveFor: 'rdyn', vPk: 1e5 })).toBe('The voltage at the IC stays below the target even with a 100 Ω dynamic resistance.');
    expect(err({ solveFor: 'lStub', vPk: 30 })).toBe('Even with no stub inductance the voltage at the IC (38.93 V) is above the target (30 V).');
    expect(err({ solveFor: 'lStub', vPk: 1e5 })).toBe('The voltage at the IC stays below the target even with a 1 µH stub.');
  });
});

describe('ESD TVS — examples and fuzz', () => {
  it('first example equals the defaults; every example computes', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('320 random states through runCompute: no throw, clean text, finite graphs', () => {
    const ok = fuzz(def, 320, 99, (st, rnd) => {
      // keep the TVS self-consistent often enough to reach the physics
      if (rnd() < 0.7) {
        st.vrwm = st.vbr * 0.85;
        st.ppp = st.ipp * st.vbr * 1.5;
        st.vPk = st.vbr * (1.2 + 5 * rnd());
      }
    });
    expect(ok).toBeGreaterThan(100);
  });
});

describe('ESD TVS — mode-switch review (regressions)', () => {
  it('a 1 µH stub drives the line negative at 30 ns; that is a valid answer, not a range error', async () => {
    const { runCompute } = await import('@/core/calc/page');
    const st = { ...def.defaults(), lStub: 1e-6 };
    const r = runCompute(def, st);
    expect(r.ok, r.error).toBe(true);
    expect(res(r, 'vPk')).toBeLessThan(0);
  });
});

describe('ESD TVS — review fixes (2026-11-28)', () => {
  it('solve test voltage: a target never reached is a real answer (≥ 50 kV, every level passes), worded by its cause', () => {
    // review: R_dyn 0 + L_stub 1 nH, at 30 ns, target 40 V said "no dynamic resistance and no stub inductance"
    const a = run({ solveFor: 'vEsd', vPk: 40, rdyn: 0, lStub: 1e-9, metric: 't30' });
    expect(a.ok).toBe(true);
    expect(a.results.find((x) => x.key === 'vEsd')!.display).toBe('≥ 50 kV');
    expect(a.notes.some((n) => n.includes('falling') && n.includes('L·di/dt'))).toBe(true);
    const b = run({ solveFor: 'vEsd', vPk: 40, rdyn: 0.05, lStub: 5e-9, metric: 't30' });
    expect(b.ok).toBe(true);
    const c = run({ solveFor: 'vEsd', vPk: 40, rdyn: 0, lStub: 0 });
    expect(c.ok).toBe(true);
    expect(c.notes.some((n) => n.includes('ideal clamp'))).toBe(true);
    const d = run({ solveFor: 'vEsd', vPk: 1000 });
    expect(d.ok).toBe(true);
    expect(d.notes.some((n) => n.includes('beyond every IEC 61000-4-2 level'))).toBe(true);
  });
  it('bidirectional presets: ESD2CANFD24-Q1 and TPD1E10B06 yes, TPD4E05U06 no', () => {
    expect(def.defaults().bidir).toBe(true);
    expect(run(def.examples!.find((e) => e.id === 'usb3')!.state).ok).toBe(true);
    const st = { ...def.defaults(), bidir: false };
    def.sync!(st);
    expect(st.preset).toBe('Custom');
  });
});
