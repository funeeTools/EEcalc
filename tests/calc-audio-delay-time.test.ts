import { describe, expect, it } from 'vitest';
import { def, defaults } from '@/calculators/audio-delay-time/def';
import { noteTime, soundSpeed, tempoFor, wrap180 } from '@/calculators/audio-delay-time/model';
import { runCompute } from '@/core/calc/page';
import { fuzz, rel, res } from './r4-helpers';

const run = (p: Record<string, unknown>) => def.compute({ ...defaults(), ...p } as any);

describe('audio delay time — physics', () => {
  it('ISO 9613-1 reference: c = 343.2 m/s at 20 °C; 331.3 m/s at 0 °C', () => {
    expect(soundSpeed(20)).toBeCloseTo(343.2, 10);
    expect(soundSpeed(0)).toBeCloseTo(331.29, 2);
  });

  it('Python reference values (ref_all.py)', () => {
    // 60 m main, 20 m fill, 10 ms, 20 °C → 126.548 ms, 6074 samples at 48 kHz
    const r = run({});
    expect(res(r, 'delay')).toBeCloseTo(40 / 343.2 + 0.01, 12);
    expect(res(r, 'samples')).toBe(6074);
    // 34.3 m, 0 offset → 99.942 ms (the classic “about 2.9 ms per metre”)
    expect(res(run({ dMain: 34.3, dFill: 0, offset: 0 }), 'delay')).toBeCloseTo(0.0999417, 6);
    // 35 °C: c = 351.92 m/s → 123.66 ms
    expect(res(run({ temp: 35 }), 'delay')).toBeCloseTo(40 / (343.2 * Math.sqrt(308.15 / 293.15)) + 0.01, 12);
  });

  it('musical delays: 120 BPM quarter 500 ms, dotted eighth 375 ms, eighth triplet 166.7 ms', () => {
    expect(noteTime(120, '1/4', 'straight')).toBeCloseTo(0.5, 12);
    expect(noteTime(120, '1/8', 'dotted')).toBeCloseTo(0.375, 12);
    expect(noteTime(120, '1/8', 'triplet')).toBeCloseTo(1 / 6, 12);
    expect(tempoFor(0.45, '1/8', 'dotted')).toBeCloseTo(100, 10);
  });

  it('phase of a delay: 1 ms at 1 kHz is a full period (0°), 0.25 ms is 90°', () => {
    expect(wrap180(360 * 1000 * 0.001)).toBeCloseTo(0, 9);
    expect(res(run({ dMain: 0, dFill: 0, offset: 0.00025, freq: 1000 }), 'phase')).toBeCloseTo(90, 9);
  });

  it('solve round trips: distances from the delay, tempo from the note delay', () => {
    const base = run({});
    const t = res(base, 'delay');
    for (const sf of ['dMain', 'dFill'] as const) {
      const s: any = { ...defaults(), solveFor: sf, delay: t, [sf]: 1 };
      runCompute(def, s);
      expect(Math.abs(s[sf] - (defaults() as any)[sf])).toBeLessThan(1e-6);
      s.solveFor = 'delay';
      runCompute(def, s);
      expect(Math.abs(s.delay - t)).toBeLessThan(1e-9);
    }
    const s: any = { ...defaults(), tempoBy: 'time', tNote: 0.375, bpm: 77 };
    runCompute(def, s);
    expect(s.bpm).toBeCloseTo(120, 9);
    s.tempoBy = 'bpm';
    runCompute(def, s);
    expect(s.tNote).toBeCloseTo(0.375, 12);
  });

  it('monotonic: farther main → longer delay; hotter air → shorter delay', () => {
    expect(res(run({ dMain: 80 }), 'delay')).toBeGreaterThan(res(run({}), 'delay'));
    expect(res(run({ temp: 30 }), 'delay')).toBeLessThan(res(run({ temp: 10 }), 'delay'));
  });
});

describe('audio delay time — errors, warnings, examples', () => {
  it('main distance would be negative', () => {
    const r = run({ solveFor: 'dMain', delay: -0.2 });
    expect(r.error).toBe("The delay to set (−200 ms) is shorter than the precedence offset (10 ms) by more than the delayed speaker's travel time, so the main speaker would have to be 52.1 m behind the listener.");
  });
  it('delayed speaker distance would be negative', () => {
    expect(run({ solveFor: 'dFill', delay: 0.5 }).error).toBe("The delay to set (500 ms) is more than the main speaker's travel time plus the offset, so the delayed speaker would have to be 108 m behind the listener.");
  });
  it('solved distance beyond 2 km', () => {
    expect(run({ solveFor: 'dMain', delay: 9 }).error).toBe("The main speaker's distance would be 3.11 km, more than the 2 km this calculator accepts.");
  });
  it('tempo out of range', () => {
    expect(run({ tempoBy: 'time', tNote: 50, note: '1/32', feel: 'triplet' }).error).toBe('The tempo would be 0.1 BPM, outside the 20–400 BPM this calculator accepts.');
  });
  it('non-numeric input', () => {
    expect(run({ temp: Number.NaN }).error).toBe('Air temperature is not a number.');
  });
  it('warnings: negative delay, long offset', () => {
    expect(run({ dMain: 10, dFill: 20 }).warnings.some((w) => w.startsWith('The delayed speaker is farther from the listener than the main one'))).toBe(true);
    expect(run({ offset: 0.04 }).warnings.some((w) => w.startsWith('A precedence offset of 40 ms is long'))).toBe(true);
  });
  it('examples compute without warnings; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(defaults());
    for (const ex of def.examples!) {
      const r = run(ex.state as any);
      expect(r.ok, ex.id).toBe(true);
      expect(r.warnings, ex.id).toEqual([]);
    }
  });
  it('fuzz: 400 random states through runCompute (both tempo modes)', () => {
    const ok = fuzz(def, 400, 5, (s, rnd) => (s.tempoBy = rnd() < 0.5 ? 'bpm' : 'time'));
    // random delays rarely match random distances when a distance is solved, and random note delays often give
    // tempos outside 20–400 BPM: those states are refused with their own messages, checked by fuzz()
    expect(ok).toBeGreaterThan(80);
  });
  it('units are display only', () => {
    expect(res(run({ dMainUnit: 'ft' }), 'delay')).toBe(res(run({}), 'delay'));
    expect(rel(res(run({}), 'delay'), 0.126548)).toBeLessThan(1e-4);
  });
});
