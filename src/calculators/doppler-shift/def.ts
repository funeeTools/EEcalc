/** Doppler shift (radar two-way, link one-way, satellite pass) — calculator definition. DOM-free. */

import { type CalcDef, type CalcReport, type GraphSpec, type ResultItem, InputError, errorReport, failReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';
import { si } from '@/core/units';
import { U_FREQ } from '@/core/unitsets';
import { C0, type DopplerMode, factor, orbitSpeed, passCos, shift, shiftExact, zenithRate } from './model';

export const ID = 'rf/doppler-shift';

export const U_SPEED: Record<string, number> = { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 1852 / 3600, 'km/s': 1e3, 'mm/s': 1e-3, 'µm/s': 1e-6 };
// mHz…nHz so a solved shift of a slow target at a low carrier reads 1–9999 in some unit
const U_FD: Record<string, number> = { Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9, mHz: 1e-3, 'µHz': 1e-6, nHz: 1e-9 };
const U_ALT: Record<string, number> = { km: 1e3, m: 1 };
const DEG = Math.PI / 180;

export interface DopplerState {
  solveFor: 'fd' | 'v' | 'f' | 'theta';
  mode: DopplerMode;
  geom: 'angle' | 'pass';
  /** One-way link: which end moves (the other is at rest) */
  mover: 'tx' | 'rx';
  f: number;
  fUnit: string;
  fd: number;
  fdUnit: string;
  v: number;
  vUnit: string;
  /** Angle between the velocity and the line of sight, degrees (0 = straight toward the station) */
  theta: number;
  alt: number;
  altUnit: string;
  /** Satellite elevation seen from the ground station, degrees */
  elev: number;
}

export const defaults = (): DopplerState => ({
  solveFor: 'fd',
  mode: 'radar',
  geom: 'angle',
  mover: 'tx',
  f: 24.125e9,
  fUnit: 'GHz',
  fd: 4402.8,
  fdUnit: 'kHz',
  v: 100 / 3.6,
  vUnit: 'km/h',
  theta: 10,
  alt: 550e3,
  altUnit: 'km',
  elev: 10,
});

const V_MAX = 1e8;
const F_MIN = 1e3;
const F_MAX = 1e15;

const fields: FieldSpec[] = [
  {
    kind: 'section',
    title: 'Doppler',
    fields: [
      {
        kind: 'select',
        key: 'mode',
        label: 'Geometry',
        options: [
          { value: 'radar', label: 'Radar echo (two-way)' },
          { value: 'link', label: 'Link (one-way)' },
        ],
        help: 'Radar: a monostatic radar at rest sees its echo shifted by 2·v_r/λ, because the wave travels out and back. Link: a moving transmitter (or receiver) shifts the carrier once, by v_r/λ.',
      },
      { kind: 'select', key: 'mover', label: 'Moving end', options: [{ value: 'tx', label: 'Transmitter moves' }, { value: 'rx', label: 'Receiver moves' }], visible: (_s, r) => r.mode === 'link', help: 'Which terminal moves relative to the air (or the earth); the other is at rest. The first-order shift is the same either way; only the exact relativistic term differs.' },
      { kind: 'number', key: 'f', symbol: 'f', label: 'Carrier frequency', units: { ...U_FREQ, THz: 1e12 }, unitKey: 'fUnit', solvable: true, min: F_MIN, max: F_MAX, help: 'Transmitted frequency.' },
      { kind: 'number', key: 'fd', symbol: 'f_d', label: 'Doppler shift', units: U_FD, unitKey: 'fdUnit', solvable: true, min: -1e12, max: 1e12, help: 'Received minus transmitted frequency: positive when the distance shrinks, negative when it grows. Enter a measured shift and solve for the speed, the angle or the frequency.' },
    ],
  },
  {
    kind: 'section',
    title: 'Motion',
    fields: [
      {
        kind: 'select',
        key: 'geom',
        label: 'Angle from',
        options: [
          { value: 'angle', label: 'Angle to the line of sight' },
          { value: 'pass', label: 'Satellite pass (altitude, elevation)' },
        ],
        apply: (v: string, s) => {
          // the angle is computed on a satellite pass: it cannot stay the unknown
          if (v === 'pass' && s.solveFor === 'theta') s.solveFor = 'fd';
        },
        help: 'Satellite pass: a satellite in a circular orbit passing overhead a ground station; the angle between its velocity and the line of sight follows from its altitude and elevation (earth rotation ignored).',
      },
      { kind: 'number', key: 'v', symbol: 'v', label: 'Speed', units: U_SPEED, unitKey: 'vUnit', solvable: true, min: 0, max: V_MAX, help: 'Speed of the target or moving terminal relative to the station, along its direction of travel. Only the part along the line of sight, v·cos θ, shifts the frequency.', limitNote: 'A speed is never negative: point the angle away (θ > 90°) for motion away from the station. 10⁸ m/s (a third of the speed of light) is far beyond any vehicle or orbit.' },
      { kind: 'number', key: 'theta', symbol: 'θ', label: 'Angle to line of sight', suffix: '°', solvable: true, min: 0, max: 180, visible: (_s, r) => r.geom !== 'pass', help: 'Angle between the velocity and the line from the target to the station: 0° = straight toward it, 90° = crossing (no shift), 180° = straight away.' },
      { kind: 'number', key: 'alt', symbol: 'h', label: 'Orbit altitude', units: U_ALT, unitKey: 'altUnit', min: 1e3, max: 1e8, visible: (_s, r) => r.geom === 'pass', help: 'Height of the circular orbit above the earth’s surface (mean radius 6371 km). LEO 400–2000 km, GNSS about 20 000 km, GEO 35 786 km.' },
      { kind: 'number', key: 'elev', symbol: 'ε', label: 'Elevation', suffix: '°', min: 0, max: 90, visible: (_s, r) => r.geom === 'pass', help: 'Elevation of the satellite above the ground station’s horizon. The shift is largest near the horizon and zero overhead (90°).' },
    ],
  },
];

const NAME: Record<string, string> = { f: 'Carrier frequency', fd: 'Doppler shift', v: 'Speed', theta: 'Angle to line of sight', alt: 'Orbit altitude', elev: 'Elevation' };

const fmtHz = (v: number) => (Math.abs(v) < 1e-3 ? `${v === 0 ? '0' : v.toExponential(3)} Hz` : si(v, 'Hz', 5)).replace('-', '−');
const sgn = (v: number) => (v > 0 ? '+' : '');
export const fmtV = (v: number) => (Math.abs(v) >= 1e4 ? `${+(v / 1e3).toPrecision(5)} km/s` : `${+v.toPrecision(5)} m/s`);
const kmh = (v: number) => `${+(v * 3.6).toPrecision(4)} km/h`;

const SHIFT_TXT: Record<DopplerMode, string> = {
  radar: 'A radar echo comes back shifted by twice the closing speed divided by the wavelength, because the path shortens on the way out and on the way back. Only the part of the velocity along the line of sight counts:',
  link: 'A moving terminal shifts the carrier by its closing speed divided by the wavelength. Only the part of the velocity along the line of sight counts:',
};
const shiftEq = (m: DopplerMode) => ({ eq: m === 'radar' ? 'f_d = 2 × v × cos θ × f / c' : 'f_d = v × cos θ × f / c' });

export function compute(st: DopplerState): CalcReport {
  try {
    return run(st);
  } catch (err) {
    return errorReport(ID, err);
  }
}

function run(st: DopplerState): CalcReport {
  for (const k of ['f', 'fd', 'v', 'theta', 'alt', 'elev'] as const) {
    if (typeof st[k] !== 'number' || !Number.isFinite(st[k])) throw new InputError(`${NAME[k]} is not a number.`, [`${NAME[k]} needs a finite number, such as 24G, 30 or 10.`]);
  }
  if (st.mode !== 'radar' && st.mode !== 'link') throw new InputError(`Unknown geometry "${String(st.mode)}".`, ['Choose the radar echo (two-way) or the one-way link.']);
  if (st.geom !== 'angle' && st.geom !== 'pass') throw new InputError(`Unknown angle choice "${String(st.geom)}".`, ['Choose an angle to the line of sight or a satellite pass.']);
  if (!['fd', 'v', 'f', 'theta'].includes(st.solveFor)) throw new InputError(`Unknown solve-for choice "${String(st.solveFor)}".`, ['Choose the Doppler shift, the speed, the frequency or the angle as the unknown.']);
  const s: DopplerState = { ...st };
  const pass = s.geom === 'pass';
  if (pass && s.solveFor === 'theta') s.solveFor = 'fd';
  if (s.solveFor !== 'f' && !(s.f > 0)) throw new InputError('Carrier frequency must be more than 0.', ['Enter the transmitted frequency, such as 24.125 GHz for a K-band traffic radar.']);
  if (s.solveFor !== 'v' && s.v < 0) throw new InputError('Speed cannot be negative.', ['Enter the speed as a magnitude and give its direction with the angle: θ above 90° means moving away.']);
  if (s.solveFor !== 'v' && s.v >= C0) throw new InputError('Speed must be less than the speed of light.', ['Nothing with mass reaches the speed of light (299 792 458 m/s).']);
  if (!pass && s.solveFor !== 'theta' && (s.theta < 0 || s.theta > 180)) throw new InputError('Angle to line of sight must be between 0° and 180°.', ['0° is straight toward the station, 90° crossing and 180° straight away.']);
  if (pass && !(s.alt > 0)) throw new InputError('Orbit altitude must be more than 0.', ['Enter the height of the orbit above the ground, such as 550 km.']);
  if (pass && (s.elev < 0 || s.elev > 90)) throw new InputError('Elevation must be between 0° and 90°.', ['0° is the horizon, 90° straight overhead.']);

  const K = factor(s.mode);
  const cosPass = pass ? passCos(s.alt, s.elev * DEG) : NaN;
  if (pass) s.theta = Math.acos(cosPass) / DEG;
  let cosT = pass ? cosPass : Math.cos(s.theta * DEG);
  if (!pass && Math.abs(s.theta - 90) < 1e-12) cosT = 0;
  const label = (k: string) => NAME[k].toLowerCase();
  const fail = (msg: string, why: string, fix: string) => failReport(ID, msg, [SHIFT_TXT[s.mode], shiftEq(s.mode), why, fix], { solveFor: s.solveFor });

  if (s.solveFor === 'v' || s.solveFor === 'f') {
    const other = s.solveFor === 'v' ? s.f : s.v;
    const denom = K * other * cosT;
    if (Math.abs(cosT) < 1e-12)
      return pass
        ? fail(`At 90° elevation the satellite is overhead and moving across the line of sight, so its shift is zero and the ${label(s.solveFor)} cannot be found from it.`, 'Overhead, the range stops shrinking and starts growing: the closing speed is zero whatever the orbit speed and frequency.', 'Enter an elevation below 90° (the shift is largest near the horizon), or solve for the shift instead.')
        : fail(`At an angle of 90° the motion is across the line of sight and causes no shift, so the ${label(s.solveFor)} cannot be found from it.`, 'With θ = 90° the closing speed v·cos θ is zero whatever the speed and frequency.', 'Enter the real angle of the motion, or measure the shift with the target moving more toward or away from the station.');
    if (s.solveFor === 'f' && !(s.v > 0)) return fail('With a speed of 0 there is no Doppler shift, so the frequency cannot be found from it.', 'A stationary target or terminal returns the carrier unshifted at every frequency.', 'Enter the speed of the target.');
    const x = (s.fd * C0) / denom;
    if (s.fd !== 0 && x < 0)
      return fail(`The Doppler shift (${fmtHz(s.fd)}) is ${s.fd < 0 ? 'negative, which means moving away' : 'positive, which means closing'}, but the angle (${+s.theta.toPrecision(4)}°) points the motion ${cosT > 0 ? 'toward' : 'away from'} the station.`, 'A positive shift needs the target to close (θ below 90°); a negative shift needs it to recede (θ above 90°).', `To fix it, use an angle of ${+(180 - s.theta).toPrecision(4)}° (the same line, the other direction), or check the sign of the measured shift.`);
    if (s.solveFor === 'f' && x === 0) return fail('A Doppler shift of 0 with a moving target would need a frequency of 0.', 'The shift is proportional to the carrier frequency.', 'Enter the measured shift, or solve for the shift instead.');
    const [lo, hi] = s.solveFor === 'v' ? [0, V_MAX] : [F_MIN, F_MAX];
    if (x > hi || x < lo)
      return fail(`A shift of ${fmtHz(s.fd)} would need a ${label(s.solveFor)} of ${s.solveFor === 'v' ? fmtV(x) : fmtHz(x)}, ${x > hi ? 'more' : 'less'} than this calculator accepts (${s.solveFor === 'v' ? '10⁸ m/s' : x > hi ? '1000 THz' : '1 kHz'}).`, 'The shift is the closing speed in wavelengths per second (twice that for a radar echo).', `To fix it, check the shift and its unit, and the ${s.solveFor === 'v' ? 'carrier frequency' : 'speed'}.`);
    s[s.solveFor] = x;
  }
  if (s.solveFor === 'theta') {
    if (!(s.v > 0)) return fail('With a speed of 0 there is no Doppler shift, so the angle cannot be found from it.', 'A stationary target returns the carrier unshifted from any direction.', 'Enter the speed of the target.');
    const c = (s.fd * C0) / (K * s.v * s.f);
    if (Math.abs(c) > 1 + 1e-12) {
      const vMin = Math.abs(s.fd * C0) / (K * s.f);
      return fail(`The Doppler shift (${fmtHz(s.fd)}) is larger than this speed (${fmtV(s.v)}) can cause even head-on (${fmtHz((Math.sign(s.fd) * K * s.v * s.f) / C0)}).`, 'Moving straight along the line of sight gives the largest shift; any angle gives less.', `To fix it, enter a speed of at least ${fmtV(vMin)} (${kmh(vMin)}), or check the shift and the frequency.`);
    }
    // acos is ill-conditioned near 0° and 180°: a head-on state can solve back as 10⁻⁶° (harness round-trip flag, kept)
    s.theta = Math.acos(Math.max(-1, Math.min(1, c))) / DEG;
    cosT = Math.cos(s.theta * DEG);
  }
  const fd = s.solveFor === 'fd' ? shift(s.mode, s.f, s.v, cosT) : s.fd;
  if (s.solveFor === 'fd') s.fd = fd;
  const mover = s.mover === 'rx' ? 'rx' : 'tx';
  const fdExact = shiftExact(s.mode, s.f, s.v, cosT, mover);
  const vr = s.v * cosT;
  const lambda = C0 / s.f;
  const beta = s.v / C0;
  const corr = fdExact - shift(s.mode, s.f, s.v, cosT);

  const warnings: string[] = [];
  const notes: string[] = [];
  const item = (key: string, lbl: string, value: number, unit: string, display: string, extra: Partial<ResultItem> = {}): ResultItem => ({ key, label: lbl, value, unit, display, ...extra });
  const solved = s.solveFor;
  const results: ResultItem[] = [];
  if (solved === 'v') results.push(item('v', 'Speed', s.v, 'm/s', fmtV(s.v), { symbol: 'v', primary: true, solved: true, note: `${kmh(s.v)} · ${+(s.v / 0.44704).toPrecision(4)} mph · ${+(s.v / (1852 / 3600)).toPrecision(4)} kn` }));
  if (solved === 'f') results.push(item('f', NAME.f, s.f, 'Hz', fmtHz(s.f), { symbol: 'f', primary: true, solved: true, note: `λ = ${si(lambda, 'm', 4)}` }));
  if (solved === 'theta') results.push(item('theta', NAME.theta, s.theta, '°', `${+s.theta.toPrecision(5)}°`, { symbol: 'θ', primary: true, solved: true, note: `cos θ = ${cosT.toFixed(4)}` }));
  results.push(
    item('fd', NAME.fd, fd, 'Hz', `${sgn(fd)}${fmtHz(fd)}`, { symbol: 'f_d', primary: true, solved: solved === 'fd', note: solved === 'fd' ? (fd > 0 ? 'closing: received frequency higher' : fd < 0 ? 'receding: received frequency lower' : 'no radial motion') : 'measured' }),
    item('vr', 'Radial speed', vr, 'm/s', `${sgn(vr)}${fmtV(vr)}`.replace('-', '−'), { symbol: 'v_r', primary: true, note: `${kmh(vr)} · v cos θ, + = closing` }),
    item('perHz', 'Radial speed per hertz', lambda / K, 'm/s/Hz', `${si(lambda / K, 'm/s', 4)} per Hz`, { symbol: 'Δv_r/Δf', primary: true, note: `${+((lambda / K) * 3.6).toPrecision(4)} km/h per Hz · λ/${K}` }),
    item('fr', 'Received frequency', s.f + fd, 'Hz', fmtHz(s.f + fd), { symbol: 'f + f_d', group: 'Signal' }),
    item('lambda', 'Wavelength', lambda, 'm', si(lambda, 'm', 4), { symbol: 'λ', group: 'Signal' }),
    item('cosT', 'Angle factor', cosT, '', cosT.toFixed(5), { symbol: 'cos θ', group: 'Signal', note: pass ? `θ = ${s.theta.toFixed(2)}° from the pass geometry` : `θ = ${+s.theta.toPrecision(4)}°` }),
  );
  if (Math.abs(cosT) > 1e-9) results.push(item('perHzSpeed', 'Speed per hertz', lambda / (K * Math.abs(cosT)), 'm/s/Hz', `${si(lambda / (K * Math.abs(cosT)), 'm/s', 4)} per Hz`, { symbol: 'Δv/Δf', group: 'Signal', note: 'along the direction of travel' }));
  results.push(
    item('fdExact', 'Exact (relativistic) shift', fdExact, 'Hz', `${sgn(fdExact)}${fmtHz(fdExact)}`, { symbol: 'f_d,rel', group: 'Relativistic check', note: s.mode === 'radar' ? 'f(1 + β cos θ)/(1 − β cos θ) − f' : mover === 'rx' ? 'moving receiver: γ f (1 + β cos θ) − f' : 'moving transmitter: f/(γ(1 − β cos θ)) − f' }),
    item('corr', 'Second-order term', corr, 'Hz', `${sgn(corr)}${fmtHz(corr)}`, { symbol: 'Δf_rel', group: 'Relativistic check', note: Math.abs(fd) > 0 ? `${(Math.abs(corr / fd) * 100).toExponential(2)} % of the shift` : 'transverse Doppler only' }),
    item('beta', 'Speed / light speed', beta, '', beta === 0 ? '0' : beta.toExponential(3), { symbol: 'β', group: 'Relativistic check' }),
  );
  if (pass) {
    const vo = orbitSpeed(s.alt);
    const cos0 = passCos(s.alt, 0);
    const fdMax = shift(s.mode, s.f, s.v, cos0);
    results.push(
      item('vOrbit', 'Circular-orbit speed', vo, 'm/s', fmtV(vo), { symbol: 'v_orb', group: 'Satellite pass', note: `√(μ/(R + h)) at ${si(s.alt, 'm', 4)}`, tone: Math.abs(s.v / vo - 1) > 0.05 ? 'warn' : '' }),
      item('fdMax', 'Shift at the horizon', fdMax, 'Hz', `±${fmtHz(Math.abs(fdMax))}`, { symbol: 'f_d,max', group: 'Satellite pass', note: 'ε = 0°, rising (+) and setting (−)' }),
      item('rate', 'Shift rate overhead', zenithRate(s.mode, s.f, s.v, s.alt), 'Hz/s', `${fmtHz(zenithRate(s.mode, s.f, s.v, s.alt))}/s`, { symbol: 'ḟ_d', group: 'Satellite pass', note: 'largest at zenith: K f R v²/(c h (R + h))' }),
    );
    if (Math.abs(s.v / vo - 1) > 0.05) warnings.push(`The speed (${fmtV(s.v)}) differs from the circular-orbit speed at ${si(s.alt, 'm', 4)} (${fmtV(vo)}) by ${(Math.abs(s.v / vo - 1) * 100).toFixed(0)} %. Enter ${fmtV(vo)} unless the orbit is elliptical.`);
    notes.push('Satellite pass: circular orbit passing straight overhead, ground station at rest; the earth’s rotation adds up to about ±0.46 km/s × cos(latitude) to the closing speed and shifts the curve slightly.');
  }
  // ── validity
  if (beta > 0.01) warnings.push(`At ${(beta * 100).toFixed(1)} % of the speed of light the first-order formula is off by ${(Math.abs(corr / (fd || 1)) * 100).toFixed(1)} %: use the exact (relativistic) shift.`);
  else if (Math.abs(corr) >= 0.1) notes.push(`The second-order (relativistic) term is ${fmtHz(Math.abs(corr))}: negligible for most receivers, but precise satellite tracking (GNSS) also models it, together with the gravitational shift of the same order.`);
  else notes.push('Relativistic correction negligible: the second-order term is below 0.1 Hz.');
  if (!pass && Math.abs(cosT) < 0.17 && s.v > 0) warnings.push(`At θ = ${+s.theta.toPrecision(4)}° the motion is almost across the line of sight: a 1° error in the angle changes the shift by ${((Math.PI / 180 / Math.max(Math.abs(cosT), 1e-3)) * 100).toFixed(0)} % or more. Measure along the line of motion if you can.`);
  if (s.mode === 'radar') notes.push('Monostatic radar at rest: the target’s own motion is the only source of shift. A moving radar adds its own speed along the line of sight.');
  else notes.push(`One-way link, ${mover === 'rx' ? 'receiver' : 'transmitter'} moving: the first-order shift is the same whichever end moves; the exact term is for the moving ${mover === 'rx' ? 'receiver' : 'transmitter'}.`);

  const report: CalcReport = { calc: ID, ok: true, solveFor: solved, results, graphs: [], tables: [], warnings, notes };
  report.summary = `${s.mode === 'radar' ? 'Radar echo (×2)' : 'One-way link'} at ${fmtHz(s.f)} · v = ${fmtV(s.v)} at θ = ${s.theta.toFixed(1)}°`;
  report.details = { fd, fdExact, corr, vr, cosT, theta: s.theta, lambda, beta, v: s.v, f: s.f };
  report.graphs = graphs(s, fd, cosT);
  return report;
}

function graphs(s: DopplerState, fd: number, cosT: number): GraphSpec[] {
  const K = factor(s.mode);
  const vMax = Math.max(s.v * 2, 1);
  const vs = Array.from({ length: 121 }, (_, i) => (vMax * i) / 120);
  const unit = Math.abs(K * vMax * s.f) / C0 >= 2e3 ? 1e3 : 1;
  const uName = unit === 1e3 ? 'kHz' : 'Hz';
  const first: GraphSpec = {
    id: 'fd-vs-v',
    title: 'Doppler shift vs speed',
    x: { label: 'Speed', unit: 'm/s' },
    y: [{ id: 'f', label: 'Doppler shift', unit: uName }],
    series: [
      { label: `θ = ${s.theta.toFixed(1)}°`, x: vs, y: vs.map((v) => shift(s.mode, s.f, v, cosT) / unit), axis: 'f', width: 2.2 },
      ...(Math.abs(cosT - 1) > 1e-9 ? [{ label: 'head-on, θ = 0°', x: vs, y: vs.map((v) => shift(s.mode, s.f, v, 1) / unit), axis: 'f', width: 1.4, color: '#9a8f7a', dash: [5, 4] }] : []),
    ],
    markers: [{ x: s.v, y: fd / unit, axis: 'f', label: `${fd >= 0 ? '+' : ''}${+(fd / unit).toPrecision(4)} ${uName}` }],
  };
  if (s.geom === 'pass') {
    const es = Array.from({ length: 91 }, (_, i) => i);
    const fdE = (e: number) => shift(s.mode, s.f, s.v, passCos(s.alt, e * DEG));
    const u2 = Math.abs(fdE(0)) >= 2e3 ? 1e3 : 1;
    return [
      {
        id: 'fd-vs-elev',
        title: 'Doppler shift over the pass (rising half)',
        subtitle: 'setting half: same values, negative',
        x: { label: 'Elevation', unit: '°' },
        y: [{ id: 'f', label: 'Doppler shift', unit: u2 === 1e3 ? 'kHz' : 'Hz' }],
        series: [{ label: 'f_d', x: es, y: es.map((e) => fdE(e) / u2), axis: 'f', width: 2.2 }],
        markers: [{ x: s.elev, y: fd / u2, axis: 'f', label: `ε = ${+s.elev.toPrecision(3)}°` }],
      },
      first,
    ];
  }
  const ts = Array.from({ length: 181 }, (_, i) => i);
  return [
    first,
    {
      id: 'fd-vs-theta',
      title: 'Doppler shift vs angle',
      subtitle: `at ${fmtV(s.v)}`,
      x: { label: 'Angle to line of sight', unit: '°' },
      y: [{ id: 'f', label: 'Doppler shift', unit: uName }],
      series: [{ label: 'f_d', x: ts, y: ts.map((t) => shift(s.mode, s.f, s.v, Math.cos(t * DEG)) / unit), axis: 'f', width: 2.2 }],
      vlines: [{ value: s.theta, label: `θ = ${s.theta.toFixed(1)}°`, color: '#9a8f7a' }],
    },
  ];
}

export const def: CalcDef<DopplerState> = {
  id: ID,
  version: '0.1.0',
  method: 'First-order Doppler shift f_d = 2v·f·cos θ/c for a monostatic radar echo (Skolnik, Introduction to Radar Systems, 3rd ed., §3.1) or v·f·cos θ/c for a one-way link, with the exact special-relativistic shift as a check and the satellite overhead-pass geometry cos θ = R cos ε/(R + h) (Ali et al., IEEE Trans. Commun. 1998). Speed, frequency and angle solve in closed form.',
  fields,
  defaults,
  solve: {
    default: 'fd',
    analysis: 'fd',
    options: [
      { key: 'fd', label: 'Doppler shift from the motion' },
      { key: 'v', label: 'Speed from a measured shift' },
      { key: 'f', label: 'Frequency for a shift' },
      { key: 'theta', label: 'Angle from a measured shift' },
    ],
  },
  compute,
  examples: [
    { id: 'k-band-traffic', label: 'K-band traffic radar 24.125 GHz, car at 100 km/h, 10° off the road', state: defaults() },
    { id: 'auto-77', label: '77 GHz automotive radar, 30 m/s closing head-on', state: { ...defaults(), mode: 'radar', geom: 'angle', f: 77e9, v: 30, vUnit: 'm/s', theta: 0, solveFor: 'fd' } },
    { id: 'weather-speed', label: 'Solve: radial wind from a 1.25 kHz echo shift, X-band 9.4 GHz', state: { ...defaults(), mode: 'radar', geom: 'angle', f: 9.4e9, fd: 1250, fdUnit: 'kHz', theta: 0, vUnit: 'm/s', solveFor: 'v' } },
    { id: 'hsr-link', label: 'One-way: 3.5 GHz 5G to a train at 300 km/h, receding', state: { ...defaults(), mode: 'link', mover: 'rx', geom: 'angle', f: 3.5e9, v: 300 / 3.6, vUnit: 'km/h', theta: 180, solveFor: 'fd' } },
    { id: 'leo-pass', label: 'LEO satellite 437 MHz, 550 km orbit at 10° elevation (one-way)', state: { ...defaults(), mode: 'link', mover: 'tx', geom: 'pass', f: 437e6, fUnit: 'MHz', fdUnit: 'kHz', v: 7589, vUnit: 'km/s', alt: 550e3, altUnit: 'km', elev: 10, solveFor: 'fd' } },
    { id: 'solve-angle', label: 'Solve: angle from a 3 kHz shift at 24.125 GHz, 100 km/h', state: { ...defaults(), mode: 'radar', geom: 'angle', fd: 3000, fdUnit: 'kHz', v: 100 / 3.6, vUnit: 'km/h', solveFor: 'theta' } },
  ],
};
