/**
 * Audio delay time — equations only (pure, SI in/out).
 *
 * Speed of sound in air c = 343.2 √(T / 293.15 K) m/s: the ISO 9613-1:1993 reference (dry air at 20 °C,
 * 101.325 kPa) with the ideal-gas √T dependence; imported from the RT60 page. Humidity is left out (it raises c
 * by a few tenths of a per cent at room temperature).
 * Loudspeaker alignment: a delayed (fill) loudspeaker nearer the listener than the main system is delayed by the
 * path difference plus a precedence offset, so that the main system's sound arrives first and sets the perceived
 * direction (H. Haas, Acustica 1, 1951; English translation “The influence of a single echo on the audibility of
 * speech”, J. Audio Eng. Soc. 20(2), 146–159, 1972; Wallach, Newman & Rosenzweig, Am. J. Psychol. 62, 1949):
 *   t = (d_main − d_fill) / c + t_H
 * Samples: N = t · f_s. Phase of a delay at frequency f: φ = 360° · f · t.
 * Musical delays: one beat (quarter note) lasts 60 / BPM s; a note value of k quarter notes lasts 60k / BPM s;
 * a dotted note lasts 3/2 of its value, a triplet note 2/3.
 */

export { soundSpeed } from '@/calculators/rt60/model';

export type NoteValue = '1' | '1/2' | '1/4' | '1/8' | '1/16' | '1/32';
export type Feel = 'straight' | 'dotted' | 'triplet';

/** Length of a note value in quarter notes. */
export const NOTE_QUARTERS: Record<NoteValue, number> = { '1': 4, '1/2': 2, '1/4': 1, '1/8': 0.5, '1/16': 0.25, '1/32': 0.125 };
export const FEEL_FACTOR: Record<Feel, number> = { straight: 1, dotted: 1.5, triplet: 2 / 3 };

export const noteFactor = (v: NoteValue, feel: Feel) => (NOTE_QUARTERS[v] ?? 1) * (FEEL_FACTOR[feel] ?? 1);

/** Note duration, s, at a tempo in beats (quarter notes) per minute. */
export const noteTime = (bpm: number, v: NoteValue, feel: Feel) => (60 / bpm) * noteFactor(v, feel);
/** Tempo, BPM, for a note duration. */
export const tempoFor = (t: number, v: NoteValue, feel: Feel) => (60 / t) * noteFactor(v, feel);

/** Alignment delay of the fill loudspeaker, s. */
export const alignDelay = (dMain: number, dFill: number, c: number, offset: number) => (dMain - dFill) / c + offset;

/** Phase of a time delay at f, degrees (unwrapped). */
export const phaseDeg = (t: number, f: number) => 360 * f * t;
/** Wrap degrees to (−180, 180]. */
export const wrap180 = (deg: number) => {
  const w = deg - 360 * Math.round(deg / 360);
  return w <= -180 ? w + 360 : w;
};
