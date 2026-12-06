/**
 * Categories and calculators. The full list comes from roadmap.ts (every planned calculator);
 * READY maps an id to its lazy-loaded module. Everything else shows as a placeholder page.
 * Ids are "<category>/<slug>" and double as the route (#/rf/microstrip-impedance) and the AI API id.
 *
 * Other versions of a calculator (an older major version kept after an overhaul, or a deliberately
 * different variant) are separate calculators with ids "<category>/<slug>@<key>". They have their own
 * module, saved inputs and NOTES.md, are left out of the menus and the finder, and are reached from the
 * version button in the page's title bar (style guide §13a).
 */

import type { CalcModule } from '@/core/calc/page';
import { ROADMAP } from './roadmap';

export interface CalcEntry {
  /** Global id "<category>/<slug>" */
  id: string;
  slug: string;
  title: string;
  /** Short tab label (defaults to title) */
  tab?: string;
  blurb: string;
  load?: () => Promise<{ default: CalcModule }>;
  /** Name of this version in the version menu ("Standard", "Basic", "v1 line") */
  versionLabel?: string;
  /** Other versions: on the default entry, every other version; on a version, the default and its siblings */
  versions?: CalcEntry[];
  /** On another version: the default calculator's id */
  baseId?: string;
  /** A roadmap entry covered by a calculator that already exists elsewhere: opening it opens that one */
  aliasOf?: string;
}

export interface Category {
  id: string;
  title: string;
  short: string;
  icon: string;
  calcs: CalcEntry[];
}

interface Ready {
  title?: string;
  tab?: string;
  blurb: string;
  load: () => Promise<{ default: CalcModule }>;
  /** Not in the roadmap list: insert into this category */
  extra?: boolean;
  /** Name of the default version in the version menu (only needed when `versions` is given) */
  versionLabel?: string;
  /** Other versions of this calculator; `key` becomes the id suffix "@key" and must never change */
  versions?: { key: string; label: string; blurb: string; load: () => Promise<{ default: CalcModule }> }[];
}

const READY: Record<string, Ready> = {
  'rf/microstrip-impedance': {
    title: 'Microstrip Impedance (old)',
    blurb: 'Z₀ and εeff of a microstrip line; solve for width, height, εr or Z₀.',
    load: () => import('@/calculators/microstrip'),
  },
  'rf/noise-figure-cascade': {
    blurb: 'Friis cascade of gain, NF and IP3 through a receiver chain.',
    tab: 'Cascaded NF',
    load: () => import('@/calculators/nf-cascade'),
  },
  'signal/filter-designer': {
    blurb: 'Butterworth / Chebyshev LC ladder filters (LP, HP, BP, BS) with response plots.',
    load: () => import('@/calculators/filter'),
  },
  'rf/smith-chart': {
    blurb: 'Load reflection, VSWR, and L-network matching on a Smith chart.',
    load: () => import('@/calculators/smith'),
  },
  'rf/coax-impedance': {
    blurb: 'Coax Z₀, C′/L′, velocity factor, loss and the TE₁₁ single-mode limit from D, d and εr.',
    tab: 'Coax Z₀',
    load: () => import('@/calculators/coax-impedance'),
  },
  'rf/attenuator-designer': {
    blurb: 'Matched Pi, T, bridged-T and minimum-loss pads with E-series parts, return loss and dissipation.',
    tab: 'Attenuator',
    load: () => import('@/calculators/attenuator-designer'),
  },
  'rf/skin-depth': {
    title: 'Skin Depth (old)',
    blurb: 'Skin depth, surface resistance and exact round-wire Rac/Rdc for common metals.',
    load: () => import('@/calculators/skin-depth'),
  },
  'rf/free-space-path-loss': {
    title: 'Free Space Path Loss (old)',
    blurb: 'Friis free-space path loss with a link budget: received power, margin and maximum range.',
    tab: 'Path loss (old)',
    load: () => import('@/calculators/free-space-path-loss'),
  },
  'general/rc-time-constant': {
    blurb: 'RC charge/discharge between any two voltages: τ, time to a threshold, R or C for a target, corner frequency.',
    tab: 'RC Time Constant',
    load: () => import('@/calculators/rc-time-constant'),
  },
  'general/lc-resonance': {
    blurb: 'f₀, L or C of an LC resonator; Q, bandwidth and impedance of a series RLC or a lossy parallel tank.',
    load: () => import('@/calculators/lc-resonance'),
  },
  'general/555-timer': {
    blurb: 'NE555/TLC555 astable and monostable timing; solve for f, duty, pulse width, R or C with standard parts.',
    load: () => import('@/calculators/555-timer'),
  },
  'sensor/ntc-thermistor': {
    blurb: 'NTC R↔T with β or Steinhart–Hart (given or fitted), divider/ADC readout, best series resistor, self-heating.',
    tab: 'NTC Thermistor',
    load: () => import('@/calculators/ntc-thermistor'),
  },
  'power/buck-converter': {
    blurb: 'Buck converter power stage: duty, inductor, ripple, capacitor currents and losses; solve for L, fsw or Cout.',
    load: () => import('@/calculators/buck-converter'),
  },
  'power/ldo-thermal': {
    blurb: 'LDO dissipation and junction temperature; solve for max load, ambient, Vin or θJA.',
    load: () => import('@/calculators/ldo-thermal'),
  },
  'thermal/heatsink-calculator': {
    title: 'Heatsink Calculator (old)',
    blurb: 'Junction–case–interface–heatsink thermal stack; solve for required θSA, max power or max ambient.',
    load: () => import('@/calculators/heatsink-calculator'),
  },
  'pcb/trace-width-current': {
    title: 'Trace Width Current (old)',
    blurb: 'IPC-2221 trace width vs current and temperature rise, with DC resistance, voltage drop and loss.',
    tab: 'Trace Width (old)',
    load: () => import('@/calculators/trace-width-current'),
  },
  'antenna/dipole-antenna': {
    blurb: 'Half-wave dipole resonant length (thickness-dependent), feed impedance, directivity, pattern and SWR bandwidth.',
    tab: 'Dipole',
    load: () => import('@/calculators/dipole-antenna'),
  },
  'audio/speaker-crossover': {
    blurb: 'Two-way passive crossover L/C values (1st–4th order Butterworth / Linkwitz–Riley), polarity and summed response.',
    tab: 'Crossover',
    load: () => import('@/calculators/speaker-crossover'),
  },
  'motor/dc-motor-speed': {
    blurb: 'PM brushed DC motor: speed, current, power and efficiency at a load; voltage for a target speed; Kt/Kv.',
    tab: 'DC Motor',
    load: () => import('@/calculators/dc-motor-speed'),
  },
  'signal/adc-snr': {
    blurb: 'ADC SNR budget: quantization, thermal noise, jitter, oversampling, SINAD/ENOB; solve bits, max jitter or f_in.',
    tab: 'ADC SNR',
    load: () => import('@/calculators/adc-snr'),
  },
  'power/voltage-divider': {
    blurb: 'Resistive divider: solve Vout, Vin, R₁ or R₂ with optional load, best E-series pair and worst-case tolerance.',
    load: () => import('@/calculators/voltage-divider'),
    versionLabel: 'Standard',
    versions: [
      {
        key: 'basic',
        label: 'Basic',
        blurb: 'The bare divider: Vin, R₁, R₂ and Vout, solve for any one. No load, parts search or tolerance.',
        load: () => import('@/calculators/voltage-divider/versions/basic'),
      },
    ],
  },
  'power/led-resistor': {
    blurb: 'Series resistor for one or more LEDs: standard value, current spread with Vf, resistor power and efficiency.',
    load: () => import('@/calculators/led-resistor'),
  },
  'general/opamp-gain': {
    blurb: 'Inverting, non-inverting and difference amplifiers: resistor values, bandwidth from GBW, Bode plot, CMRR.',
    tab: 'Op-Amp Gain',
    load: () => import('@/calculators/opamp-gain'),
  },
  'protocol/i2c-pullup': {
    blurb: 'I²C pull-up range from UM10204 (Standard, Fast, Fast-mode Plus): recommended value, rise time, max bus capacitance.',
    tab: 'I²C Pull-up',
    load: () => import('@/calculators/i2c-pullup'),
  },
  'power/inrush-overshoot': {
    title: 'Inrush Current & Overshoot',
    tab: 'Inrush & Overshoot',
    blurb: 'Hot-plug and surge into capacitor banks through lead and PCB inductance (RLC ODE simulation).',
    load: () => import('@/calculators/inrush'),
    extra: true,
  },
  // ── batch 3 (2026-11-23)
  'rf/waveguide-cutoff': {
    title: 'Rectangular Waveguide (old)',
    blurb: 'Rectangular waveguide TE/TM cutoffs, λg, velocities, wave impedance, wall and dielectric loss; WR sizes; solve width or frequency.',
    load: () => import('@/calculators/waveguide-cutoff'),
  },
  'rf/circular-waveguide': {
    title: 'Circular Waveguide (old)',
    blurb: 'Circular waveguide modes from Bessel zeros: cutoffs, λg, impedance, TE₁₁/TM₀₁/TE₀₁ wall loss; solve radius or frequency.',
    load: () => import('@/calculators/circular-waveguide'),
  },
  'antenna/horn-antenna': {
    blurb: 'Pyramidal and sectoral horns (Balanis aperture model): gain, E/H beamwidths, optimum-gain design, length for a target gain.',
    load: () => import('@/calculators/horn-antenna'),
  },
  'antenna/eirp-calculator': {
    tab: 'EIRP',
    blurb: 'EIRP and ERP from Tx power, feed loss and dBi/dBd gain; solve power, gain or attenuator; FCC 15.247 and ETSI EN 300 328 checks.',
    load: () => import('@/calculators/eirp'),
  },
  'rf/mixer-spur-calculator': {
    tab: 'Mixer Spurs',
    blurb: 'Mixer m×n spur products and spurious responses: which land in the IF band, image, half-IF.',
    load: () => import('@/calculators/mixer-spur'),
  },
  'rf/power-density': {
    blurb: 'RF power density, E/H fields and FCC/ICNIRP exposure limits, with compliance distance.',
    load: () => import('@/calculators/power-density'),
  },
  'protocol/clock-jitter': {
    blurb: 'RMS ↔ peak-to-peak jitter at a BER (dual-Dirac), jitter budget, eye margin and ADC SNR limit.',
    load: () => import('@/calculators/clock-jitter'),
  },
  'unit-conversion/angle-units': {
    blurb: 'Convert degrees, radians, gradians, turns, arcmin/arcsec, DMS and NATO mils; normalise; sin/cos/tan.',
    load: () => import('@/calculators/angle-units'),
  },
  'pcb/edge-coupled-internal-symmetric': {
    title: 'Edge Coupled Internal Symmetric (old)',
    tab: 'Edge-Coupled Stripline (old)',
    blurb: 'Differential and common-mode impedance of a centred edge-coupled stripline pair; solve W, S or b (Cohn).',
    load: () => import('@/calculators/stripline-diff'),
  },
  'pcb/differential-via': {
    blurb: 'Differential via pair: barrel impedance for three return-path models, stub resonance and stub loss, Johnson L/C.',
    load: () => import('@/calculators/differential-via'),
  },
  'emc/common-mode-choke': {
    blurb: 'Common-mode choke: turns or core A_L for L, CM/DM impedance with self-resonance, CISPR 17 insertion loss, CM core flux.',
    load: () => import('@/calculators/common-mode-choke'),
  },
  'pcb/solder-paste-volume': {
    blurb: 'Stencil aperture area and aspect ratio (IPC-7525), paste volume and solder volume after reflow; solve foil or reduction.',
    load: () => import('@/calculators/solder-paste'),
  },
  'motor/pwm-duty-cycle-motor': {
    tab: 'PWM Motor',
    blurb: 'PWM brushed DC motor: exact current ripple (CCM/DCM), speed or duty for a target speed, RMS, losses; low-side or H-bridge.',
    load: () => import('@/calculators/pwm-motor'),
  },
  'motor/bldc-efficiency': {
    tab: 'BLDC Efficiency',
    blurb: 'BLDC/PMSM loss breakdown: copper, iron, friction, inverter; efficiency map slices, top speed on the DC bus.',
    load: () => import('@/calculators/bldc-efficiency'),
  },
  'thermal/heatsink-selection': {
    tab: 'Heatsink Selection',
    blurb: 'From required θSA to a heatsink: cooling class and volume (Lee 1995), plate-fin length/fin count, natural or forced air.',
    load: () => import('@/calculators/heatsink-selection'),
  },
  'sensor/current-shunt': {
    tab: 'Current Shunt',
    blurb: 'Shunt sizing for an amp + ADC range: power/rating, ADC code ↔ current, error budget (RSS and worst case), E-series candidates.',
    load: () => import('@/calculators/current-shunt'),
  },
  'audio/power-amplifier-gain': {
    blurb: 'Gain, sensitivity, supply rails and class-B dissipation for a rated power into a speaker, single-ended or BTL.',
    load: () => import('@/calculators/audio-amp-gain'),
  },
  'audio/audio-snr': {
    blurb: 'SNR and dynamic range from EIN or noise density, IEC 61672 A/C-weighting and ADC bits; solve for level, noise or bits.',
    load: () => import('@/calculators/audio-snr'),
  },
  'audio/rt60-reverberation': {
    blurb: 'Octave-band reverberation time (Sabine, Eyring, Millington–Sette) with air absorption; sizes treatment for a target RT60.',
    load: () => import('@/calculators/rt60'),
  },
  'sensor/lvdt-sensitivity': {
    blurb: 'LVDT output, displacement or sensitivity from mV/V/mm, with demodulation, ADC code and resolution.',
    load: () => import('@/calculators/lvdt'),
  },
  // PCB batch (2026-11-24): blurbs and tab labels are filled in when each calculator is done.
  'pcb/controlled-impedance': {
    title: 'Controlled Impedance (old)',
    blurb: 'Single-ended Z₀ of bare, solder-mask-coated and embedded microstrip, stripline and grounded CPW; solve W, H, εr or the CPWG gap.',
    load: () => import('@/calculators/controlled-impedance'),
  },
  'pcb/differential-pair': {
    title: 'Differential Pair (old)',
    blurb: 'Edge-coupled microstrip pair: Zdiff, Zcm, odd/even modes and coupling (Kirschning–Jansen); solve W, S or H.',
    load: () => import('@/calculators/differential-pair'),
  },
  'pcb/asymmetric-stripline': {
    title: 'Asymmetric Stripline (old)',
    blurb: 'Offset stripline between two planes at unequal distances, with the dual-stripline second layer; solve W, H₁, H₂ or εr.',
    load: () => import('@/calculators/asymmetric-stripline'),
  },
  'pcb/broadside-coupled-pair': {
    title: 'Broadside Coupled Pair (old)',
    blurb: 'Broadside-coupled stripline pair (traces stacked across a core): Zdiff, Zcm, coupling; solve W, S or H.',
    load: () => import('@/calculators/broadside-coupled'),
  },
  'pcb/edge-coupled-embedded': {
    title: 'Edge Coupled Embedded (old)',
    blurb: 'Differential pair buried under prepreg or mask over one plane: Zdiff, Zcm, odd/even modes, and solve for W or S.',
    load: () => import('@/calculators/edge-coupled-embedded'),
  },
  'pcb/pcb-crosstalk': {
    blurb: 'NEXT and FEXT between parallel traces from coupled-line L/C; saturation length; solve the gap or run length for a budget.',
    load: () => import('@/calculators/pcb-crosstalk'),
  },
  'pcb/critical-trace-length': {
    blurb: 'When a trace becomes a transmission line: L_crit = t_r/(k·t_pd), knee frequency, solve for the length or rise time.',
    load: () => import('@/calculators/critical-trace-length'),
  },
  'pcb/planar-spiral-inductor': {
    blurb: 'Printed spiral inductor (square, hex, octagon, circle): L from Mohan 1999, R_dc, Q, and solve for turns or outer diameter.',
    load: () => import('@/calculators/planar-spiral'),
  },
  'pcb/via-calculator': {
    blurb: 'Plated via: current capacity, resistance, θ, impedance, L/C and aspect ratio; size the drill, plating or antipad.',
    load: () => import('@/calculators/via-calculator'),
  },
  'pcb/via-thermal-resistance': {
    blurb: 'Thermal via array under an exposed pad: plating, fill and laminate in parallel; vias or drill for a target θ.',
    load: () => import('@/calculators/via-thermal'),
  },
  'pcb/via-stub-resonance': {
    blurb: 'Via stub quarter-wave resonance vs Nyquist (NRZ/PAM4), back-drill target, fastest data rate and the loss notch.',
    load: () => import('@/calculators/via-stub'),
  },
  'pcb/padstack-annular-ring': {
    blurb: 'Minimum pad or largest hole per IPC-2221 (a + 2b + c) and IPC-6012 Class 1/2/3 breakout rules.',
    load: () => import('@/calculators/annular-ring'),
  },
  'pcb/trace-resistance': {
    title: 'Trace Resistance (old)',
    blurb: 'DC and AC resistance of a PCB trace (copper weight, temperature, skin effect, roughness), its drop and loss, and the width or length for a resistance or drop limit.',
    load: () => import('@/calculators/trace-resistance'),
  },
  'pcb/fusing-current': {
    blurb: 'Current that melts a PCB trace or wire in a given time (Onderdonk, with Preece for wires), the time to fuse, or the size that fuses.',
    load: () => import('@/calculators/fusing-current'),
  },
  'pcb/power-plane-impedance': {
    blurb: 'Capacitance, spreading inductance, cavity resonances and the port impedance of a power/ground plane pair, compared with the target impedance.',
    load: () => import('@/calculators/plane-impedance'),
  },
  'pcb/decoupling-capacitor': {
    blurb: 'Capacitor bank vs target impedance: ESR, ESL and mounting inductance, anti-resonances, and how many capacitors you need.',
    load: () => import('@/calculators/decoupling-cap'),
  },
  'pcb/stackup-builder': {
    blurb: 'Build a 2–16 layer stack: thickness against a target, symmetry and copper-balance checks, reference planes and Z₀ per signal layer; solve one dielectric to hit the target.',
    load: () => import('@/calculators/stackup-builder'),
  },
  'pcb/bga-breakout-width': {
    blurb: 'Traces per channel between BGA lands or vias, the widest trace or largest land/via for N traces, dog-bone and via-in-pad checks, and a signal-layer estimate.',
    load: () => import('@/calculators/bga-breakout'),
  },
  'pcb/minimum-conductor-spacing': {
    blurb: 'IPC-2221B Table 6-1 clearance for internal, bare, masked, conformal-coated and lead conductors, with altitude; solve the spacing or the maximum voltage.',
    load: () => import('@/calculators/conductor-spacing'),
  },
  'pcb/pcb-trace-inductance': {
    blurb: 'Exact partial self-inductance of a straight trace, or its loop inductance over a ground plane; solve the length or width for a maximum L.',
    load: () => import('@/calculators/trace-inductance'),
  },
  // PCB batch 2 (2026-11-25): blurbs are filled in when each calculator is done.
  'pcb/dual-stripline': {
    title: 'Dual Stripline (old)',
    blurb: 'Impedance of traces on both signal layers between one pair of planes, with layer spacing, delay and the broadside coupling of parallel runs.',
    load: () => import('@/calculators/dual-stripline'),
  },
  'pcb/edge-coupled-internal-asymmetric': {
    title: 'Edge Coupled Internal Asymmetric (old)',
    blurb: 'Differential and common-mode impedance of an edge-coupled pair off-centre between two planes; solve W, S or either height.',
    load: () => import('@/calculators/stripline-diff-asym'),
  },
  'pcb/effective-dielectric-constant': {
    title: 'Effective Dielectric Constant (old)',
    blurb: 'εeff, delay, velocity and wavelength for microstrip (with dispersion), coated or embedded microstrip, stripline and CPWG; εr from a measured delay.',
    load: () => import('@/calculators/eff-dielectric'),
  },
  'pcb/conductor-to-pad-width': {
    blurb: 'Trace width where it joins an SMD/BGA land: TI\'s ≤ 2/3 rule, widest trace or smallest land, neck-down length, exposed copper in the mask opening, and the thermal balance of two-terminal parts.',
    load: () => import('@/calculators/conductor-pad-width'),
  },
  'pcb/maximum-pad-diameter': {
    blurb: 'Largest pad a pitch allows with N traces between, or the smallest pitch, largest clearance or widest trace; checked against the IPC-2221 minimum land for a plated hole.',
    load: () => import('@/calculators/max-pad-diameter'),
  },
  'pcb/bga-land-pad': {
    blurb: 'BGA land from the ball per IPC-7351B Tables 14-5/14-6 (or IPC-7352 levels, or the package pad), NSMD/SMD mask, range check, and traces between lands.',
    load: () => import('@/calculators/bga-land-pad'),
  },
  'pcb/via-voltage-drop': {
    blurb: 'DC drop, power and heating of N plated, plugged or copper-filled vias in parallel, with pad spreading and copper at temperature; solve for N, I, drill or plating.',
    load: () => import('@/calculators/via-voltage-drop'),
  },
  'pcb/via-step-response': {
    blurb: 'A via as a lumped L–C in a Z₀ line: Johnson & Graham C and L, TDR dip and peak, simulated step and rise-time slowdown; solve for the fastest edge or the smallest antipad.',
    load: () => import('@/calculators/via-step-response'),
  },
  'pcb/microvia-current-capacity': {
    blurb: 'Laser microvias, conformal or copper filled: IPC-2221 guardrail on the plated area (both curves, N in parallel), resistance, current density and the feeding trace that usually limits first; solve N, D or ΔT, with IPC-T-50/6012 checks.',
    load: () => import('@/calculators/microvia-current'),
  },
  'pcb/skin-depth-percentage': {
    title: 'Skin Depth Percentage (old)',
    blurb: 'How much of a trace\'s copper carries current at f: skin depth, share of current or loss within any depth, copper used and Rac/Rdc; solve depth or frequency.',
    load: () => import('@/calculators/skin-depth-percent'),
  },
  'pcb/aperture-diagonal': {
    blurb: 'Rectangular pin, tab or cutout through round tools: diagonal, smallest covering hole (IPC-7251 lead clearance), routed opening and corner reliefs; solve L or W for a drill.',
    load: () => import('@/calculators/aperture-diagonal'),
  },
  'pcb/embedded-resistor': {
    blurb: 'Buried thin-film (OhmegaPly, Ticer) or printed-ink resistors: length or width for R, meander corners, untrimmed tolerance, TCR drift and power rating.',
    load: () => import('@/calculators/embedded-resistor'),
  },
  // General Electronics batch (2026-11-25): blurbs are filled in when each calculator is done.
  'general/ohms-law': {
    blurb: 'Any two of V, I, R and P give the other two; checks dissipation and voltage against chip and leaded resistor ratings and rounds R to an E-series value.',
    load: () => import('@/calculators/ohms-law'),
  },
  'general/series-parallel-resistor': {
    title: 'Series Parallel Resistor (old)',
    blurb: 'Up to 8 resistors in series or parallel: R_eq, each part\'s V, I and P, the tolerance spread, and the one resistor that hits a target R_eq, snapped to E-series.',
    load: () => import('@/calculators/series-parallel'),
  },
  'general/current-divider': {
    title: 'Current Divider (old)',
    blurb: 'Up to 8 parallel branches fed by a current source, or a voltage source through R_s: branch currents, shares and powers; solve a branch R for a target share or current.',
    load: () => import('@/calculators/current-divider'),
  },
  'general/delta-wye-conversion': {
    blurb: 'Δ↔Y conversion of resistors, or of R–L–C impedances at one frequency, with a terminal-pair equivalence check and the balanced Z_Y = Z_Δ/3 case.',
    load: () => import('@/calculators/delta-wye'),
  },
  'general/resistor-color-code': {
    blurb: 'Read or make IEC 60062 colour bands (3–6 bands, tolerance, TCR) and SMD codes (3/4-digit, R/K/M, EIA-96), with an E-series check.',
    load: () => import('@/calculators/resistor-color-code'),
  },
  'general/wire-gauge': {
    blurb: 'AWG ↔ mm² ↔ diameter, Cu/Al resistance at temperature, voltage drop and loss, smallest size for a drop limit, NEC 310.16 ampacity guide.',
    load: () => import('@/calculators/wire-gauge'),
  },
  'general/capacitor-energy': {
    blurb: 'Stored energy and charge, usable energy between two voltages, hold-up time at constant power with ESR; solve C or V₁, series/parallel cell banks.',
    load: () => import('@/calculators/capacitor-energy'),
  },
  'general/inductor-energy': {
    blurb: 'Stored energy and flux linkage, RL current-ramp time, turn-off into a clamp, saturation check; solve L, I or V.',
    load: () => import('@/calculators/inductor-energy'),
  },
  'general/zener-diode': {
    blurb: 'Shunt zener regulator: series R for an input and load range, worst-case zener/resistor power, line and load regulation (1N47xxA, BZX84C).',
    load: () => import('@/calculators/zener-diode'),
  },
  'general/bjt-bias-point': {
    blurb: 'BJT DC bias point for divider, fixed and collector-feedback networks, NPN or PNP: region, β and temperature stability, or design the resistors.',
    load: () => import('@/calculators/bjt-bias'),
  },
  'general/mosfet-operating-point': {
    blurb: 'MOSFET operating point by the square law fitted to a datasheet: I_D, V_DS, region, g_m; solve the gate bias or R_D. N or P channel.',
    load: () => import('@/calculators/mosfet-op-point'),
  },
  'general/transistor-switch': {
    blurb: 'Low-side BJT or MOSFET switch for a relay, LED or resistive load: base resistor and overdrive, or R_DS(on), losses and gate-resistor edge times.',
    load: () => import('@/calculators/transistor-switch'),
  },
  'general/comparator-hysteresis': {
    blurb: 'Comparator hysteresis: V_TH/V_TL for inverting or non-inverting circuits with push-pull or open-drain output, or solve R₂/R₃ for target thresholds, with E-series pairs.',
    load: () => import('@/calculators/comparator-hysteresis'),
  },
  'general/schmitt-trigger': {
    title: 'Schmitt Trigger Oscillator',
    tab: 'Schmitt Trigger',
    blurb: 'Schmitt RC oscillator: frequency and duty from 74HC14/74LVC1G14 data-sheet thresholds or an op-amp Schmitt trigger; solve R or C, with the part-to-part spread.',
    load: () => import('@/calculators/schmitt-trigger'),
  },
  'general/current-mirror': {
    blurb: 'Current mirrors: BJT basic, degenerated, Wilson and Widlar, MOSFET simple and cascode. R_ref for I_ref, output error from β and Early effect, R_out, compliance, sink or source.',
    load: () => import('@/calculators/current-mirror'),
  },
  'general/opamp-bandwidth': {
    blurb: 'Op-amp bandwidth: closed-loop −3 dB from GBW and noise gain, full-power bandwidth from slew rate, cascades, phase margin, peaking and rise time; solve GBW, gain or slew rate.',
    load: () => import('@/calculators/opamp-bandwidth'),
  },
  'general/lm317-resistors': {
    blurb: 'LM317/LM337 resistors: R₁/R₂ for a target output with I_ADJ, E-series pairs, worst-case V_out, minimum load, headroom and dissipation.',
    load: () => import('@/calculators/lm317'),
  },
  'general/voltage-regulator-dropout': {
    blurb: 'Linear-regulator headroom: dropout vs load (R_DS(on), two data-sheet points or fixed), ripple valley or battery end-of-discharge, margin, power and efficiency.',
    load: () => import('@/calculators/regulator-dropout'),
  },
  'general/crystal-load-capacitance': {
    blurb: 'Pierce crystal load capacitors: C_L1/C_L2 for the specified C_L with stray, E-series pairs, frequency pulling (ppm), gain margin and drive level.',
    load: () => import('@/calculators/crystal-load-cap'),
  },
  'general/frequency-ppm-tolerance': {
    blurb: 'ppm ↔ Hz ↔ % ↔ frequency, plus a clock error budget (initial, temperature ± or tuning-fork parabola, ageing) with drift per day and UART/USB link checks.',
    load: () => import('@/calculators/freq-ppm'),
  },
  // Power Electronics batch (2026-11-26): blurbs are filled in when each calculator is done.
  'power/boost-converter': {
    blurb: 'Boost power stage: duty with switch, DCR and diode losses, CCM/DCM, L for a ripple target, peak and RMS currents (also at Vin,min), output and input ripple, loss budget and right-half-plane zero; solve L, fsw or Cout.',
    load: () => import('@/calculators/boost-converter'),
  },
  'power/switching-regulator-ripple': {
    blurb: 'Input and output ripple of buck, boost and inverting buck-boost: capacitive, ESR and ESL parts, their exact time-aligned sum vs the simple sum and RSS, parallel parts and ceramic DC-bias derating; solve C or ESR for a target.',
    load: () => import('@/calculators/switcher-ripple'),
  },
  'power/flyback-converter': {
    blurb: 'Flyback (CCM/DCM): turns ratio, primary inductance, peak/RMS currents, drain and rectifier stress, output ripple and RCD clamp loss.',
    load: () => import('@/calculators/flyback-converter'),
  },
  'power/rcd-clamp-snubber': {
    blurb: 'RCD clamp for flyback leakage: clamp voltage vs switch rating, R, C and diode, clamp loss (AN-4147).',
    load: () => import('@/calculators/rcd-clamp'),
  },
  'power/mosfet-power-dissipation': {
    blurb: 'Losses and junction temperature of a converter MOSFET: conduction at temperature, gate-charge switching, C_oss, Q_rr, dead time; max current, max f_sw or required R_θ.',
    load: () => import('@/calculators/mosfet-dissipation'),
  },
  'power/rc-snubber': {
    blurb: 'RC snubber from two ringing measurements: parasitic L and C, R = Z₀, C_s = n·C_p, resistor power and the resulting overshoot.',
    load: () => import('@/calculators/rc-snubber'),
  },
  'power/power-factor': {
    blurb: 'Displacement and true power factor (IEEE 1459) and the shunt capacitor for a target PF, single- or three-phase Δ/Y.',
    load: () => import('@/calculators/power-factor'),
  },
  'power/three-phase-power': {
    blurb: 'Balanced Y/Δ three-phase power: line↔phase V and I, P/Q/S, per-phase impedance, kVA↔amps, and the 4-wire neutral current.',
    load: () => import('@/calculators/three-phase-power'),
  },
  // Power batch 2 (2026-11-26).
  'power/battery-life': {
    blurb: 'Battery runtime from a duty-cycled load profile through an LDO or DC-DC: Peukert, depth/temperature/ageing derating and self-discharge; solve runtime, capacity or the average-current budget.',
    load: () => import('@/calculators/battery-life'),
  },
  'power/battery-charge-time': {
    blurb: 'Charge time for CC/CV Li-ion/LiFePO₄, lead-acid bulk/absorption/float and NiMH/NiCd constant current, with an exponential CV taper, charger losses and energy; solve time, current or capacity.',
    load: () => import('@/calculators/battery-charge-time'),
  },
  'power/pwm-duty-cycle': {
    blurb: "PWM frequency, duty cycle and on/off times with average, RMS and AC-RMS; exact RC-filter ripple and settling; solve duty for a target DC, or the filter C or R for a target ripple; MCU timer resolution.",
    load: () => import('@/calculators/pwm-duty-cycle'),
  },
  'power/charge-pump-voltage': {
    blurb: "Inverter, series-parallel doubler/tripler and N-stage Dickson charge pumps: loaded output from the Seeman–Sanders output resistance, ripple, efficiency and losses; solve the flying capacitor, frequency or load for a target output.",
    load: () => import('@/calculators/charge-pump-voltage'),
  },
  'power/transformer-turns-ratio': {
    blurb: "Turns ratio, voltages, currents and reflected impedance; solve N₁, N₂, V₁ or V₂ or N₂ for an impedance match; regulation and losses from winding resistance and leakage; magnetising current and a 4.44·f·N·B·A core-flux check.",
    load: () => import('@/calculators/transformer-turns-ratio'),
  },
  'power/voltage-drop': {
    blurb: "Cable voltage drop for DC, single-phase and three-phase runs: resistance at temperature (Cu/Al), reactance, power factor, parallel conductors and skin effect; IEC 60364 / NEC 3–5 % limits; solve maximum length, minimum size or maximum load.",
    load: () => import('@/calculators/voltage-drop'),
  },
  'power/solar-panel-sizing': {
    blurb: "Off-grid PV: array power from a load list and peak sun hours with PVWatts losses, NOCT temperature and MPPT/PWM; battery for days of autonomy; solve array, autonomy or supported load.",
    load: () => import('@/calculators/solar-panel-sizing'),
  },
  'power/inrush-current-limiter': {
    blurb: "NTC or resistor inrush limiting: worst-case peak at high line and hot ambient, energy vs joule or C_test rating, self-heating steady state, hot restart; solve R₂₅ or maximum capacitance.",
    load: () => import('@/calculators/inrush-current-limiter'),
  },
  'power/supercapacitor-backup': {
    blurb: "Supercap hold-up for constant-power or constant-current loads with ESR, leakage and converter efficiency; series/parallel banks with balancing; solve time, capacitance, minimum or charge voltage.",
    load: () => import('@/calculators/supercapacitor-backup'),
  },
  'power/battery-internal-resistance': {
    blurb: "Cell and pack DC internal resistance from a two-point load step or datasheet: voltage sag, losses, maximum power, short-circuit bound; solve maximum pulse current or maximum cell resistance.",
    load: () => import('@/calculators/battery-internal-resistance'),
  },
  'emc/emi-filter-lc': {
    blurb: "Single LC, CL, π or T low-pass with parasitics between a source and load: insertion loss, resonance peak, R–C damping, and L or C sized for a target attenuation.",
    load: () => import('@/calculators/emi-filter-lc'),
  },
  'emc/differential-mode-filter': {
    blurb: "SMPS input DM filter: exact buck/boost input-current harmonics against CISPR 32 or CISPR 25 conducted limits, L_DM or C_x sized for a margin, Middlebrook stability check.",
    load: () => import('@/calculators/differential-mode-filter'),
  },
  'emc/power-supply-ripple-filter': {
    blurb: "RC, LC or ferrite-bead post-filter after a switcher: output ripple from triangle, square or sine ripple, resonance peaking and ESR damping, DC drop; C, L or R sized for a target ripple.",
    load: () => import('@/calculators/power-supply-ripple-filter'),
  },
  'emc/conducted-emissions-filter': {
    blurb: "Switcher DM and CM noise against CISPR 32/11/25 or FCC conducted limits: attenuation needed, CM choke with Y capacitors, X capacitor with DM inductor, Y-capacitor leakage current.",
    load: () => import('@/calculators/conducted-emissions-filter'),
  },
  'emc/emi-margin-budget': {
    blurb: "dB budget from receiver readings: antenna or LISN factor, cable, preamp, detector, distance scaling, uncertainty and allowances against CISPR / FCC limits; margin per frequency.",
    load: () => import('@/calculators/emi-margin-budget'),
  },
  'emc/radiated-emission-estimate': {
    blurb: "Loop and cable radiation of a clock’s harmonics against CISPR 32 / FCC limits at 3 or 10 m; solve the largest loop area, common-mode current or cable length.",
    load: () => import('@/calculators/radiated-emission-estimate'),
  },
  'emc/shielding-effectiveness': {
    blurb: "Metal-wall shielding by Schelkunoff A + R + B for plane-wave, electric or magnetic near fields; slot, vent and waveguide-below-cutoff leakage; solve thickness or longest aperture.",
    load: () => import('@/calculators/shielding-effectiveness'),
  },
  'emc/cable-shield-effectiveness': {
    blurb: "Transfer impedance of braid (Vance), foil or tube shields, coupled noise voltage from shield current and the pigtail penalty; solve cable length, pigtail length or current.",
    load: () => import('@/calculators/cable-shield-effectiveness'),
  },
  'emc/chassis-resonance': {
    blurb: "Enclosure cavity modes (TE/TM, dielectric fill), mode table and count below f_max, slot resonance and λ/20 ground stitching; solve the largest box dimension.",
    load: () => import('@/calculators/chassis-resonance'),
  },
  'emc/ferrite-bead': {
    blurb: "Ferrite bead impedance fitted to datasheet values, DC-bias derating, peaking with the decoupling capacitor and the damping that removes it.",
    load: () => import('@/calculators/ferrite-bead'),
  },
  'emc/esd-tvs-diode': {
    title: 'ESD TVS Diode (old)',
    blurb: "IEC 61000-4-2 discharge into a TVS: clamp voltage with stub inductance, ratings, 8/20 µs energy and the capacitance load on the signal.",
    load: () => import('@/calculators/esd-tvs-diode'),
  },
  'emc/esd-clamp-selection': {
    title: 'ESD Clamp Selection (old)',
    blurb: "Compare TVS, polymer and steering-diode protection on clamping, capacitance budget, standoff and leakage, and size the series resistor that protects the IC.",
    load: () => import('@/calculators/esd-clamp-selection'),
  },
  'emc/ground-plane-impedance': {
    blurb: "Return-path impedance in a ground plane: skin-effect resistance, partial inductance of a strip or a slot detour, ground bounce L·ΔI/t_r.",
    load: () => import('@/calculators/ground-plane-impedance'),
  },
  'rf/rf-link-budget': {
    title: 'RF Link Budget (old)',
    blurb: 'Full Tx → Rx chain with free-space, log-distance or plane-earth path loss, extra losses, noise floor, SNR, sensitivity and margin; solve range, Tx power or antenna gain.',
    load: () => import('@/calculators/rf-link-budget'),
  },
  'rf/vswr-return-loss': {
    blurb: 'Convert VSWR, |Γ|, return loss, mismatch loss and reflected or delivered power; both resistive loads for a |Γ|; mismatch uncertainty with a source of given VSWR.',
    load: () => import('@/calculators/vswr-return-loss'),
  },
  'rf/db-converter': {
    blurb: 'dB ↔ power and amplitude ratio; dBm, dBW, dBµV, dBmV, dBV, dBµA, W, V and A in 50/75/600 Ω or any impedance; add or subtract levels in power.',
    load: () => import('@/calculators/db-converter'),
  },
  'rf/wavelength-frequency': {
    blurb: 'f, period, λ and λ₀ in vacuum or a dielectric (εr, µr or velocity factor); λ/2, λ/4, wavenumber; electrical length and delay of a line, or the length for a phase.',
    load: () => import('@/calculators/wavelength-frequency'),
  },
  'rf/coax-loss': {
    blurb: 'Cable loss from data-sheet fits (RG-58/174/213/316/6, LMR-195…600, ½″ HELIAX), own k₁/k₂ or geometry; mismatch loss, power at the load, longest run or highest frequency for a loss limit.',
    load: () => import('@/calculators/coax-loss'),
  },
  'rf/ism-coexistence': {
    blurb: '2.4 GHz Wi-Fi, Bluetooth, BLE and 802.15.4 channel plans and masks: overlaps, gaps, which Zigbee/Thread and BLE advertising channels are clear, hop-collision estimate.',
    load: () => import('@/calculators/ism-coexistence'),
  },
  'rf/q-factor': {
    blurb: 'Q of an inductor or capacitor (X/ESR, 1/tan δ), series ↔ parallel equivalent; resonator Q_L/Q_U/Q_E, bandwidth and insertion loss, unloaded Q from a measured response.',
    load: () => import('@/calculators/q-factor'),
  },
  'rf/radar-range-equation': {
    blurb: 'Monostatic radar equation with coherent or non-coherent integration and Albersheim P_d/P_fa; solve maximum range, power, smallest RCS or SNR.',
    load: () => import('@/calculators/radar-range-equation'),
  },
  'rf/power-amplifier-efficiency': {
    blurb: 'PA drain efficiency, PAE, line-up efficiency and heat; ideal class A–F limits vs conduction angle; back-off and OFDM average efficiency.',
    load: () => import('@/calculators/power-amplifier-efficiency'),
  },
  'rf/intermodulation-distortion': {
    blurb: 'Two-tone IM2/IM3 products: frequencies, levels from IP2/IP3, IP3 from a two-tone test, max drive for an IM3 limit, SFDR, band check.',
    load: () => import('@/calculators/intermodulation-distortion'),
  },
  'rf/phase-noise-to-jitter': {
    blurb: 'Integrate an SSB phase-noise profile over an offset band to rms phase and jitter, and the ADC SNR it allows; flat level for a jitter target.',
    load: () => import('@/calculators/phase-noise-to-jitter'),
  },
  'rf/vibration-phase-noise': {
    blurb: 'Oscillator g-sensitivity to phase noise: sine-vibration sidebands, random-vibration ℒ(f) from a PSD, ×N multiplication, vs static noise.',
    load: () => import('@/calculators/vibration-phase-noise'),
  },
  'rf/return-loss-error': {
    blurb: 'Return-loss measurement band and worst-case error from coupler directivity, source match, test cable and adapter; directivity needed or largest RL for a target error.',
    load: () => import('@/calculators/return-loss-error'),
  },
  'rf/fresnel-zone': {
    title: 'Fresnel Zone (old)',
    blurb: 'Fresnel-zone radius and clearance over an obstacle with earth bulge (k-factor), ITU-R P.526 knife-edge loss, and the antenna or obstacle height for a clearance target.',
    load: () => import('@/calculators/fresnel-zone'),
  },
  'rf/line-of-sight': {
    title: 'Line of Sight (old)',
    blurb: 'Radio horizon and line-of-sight distance over a k-factor earth, antenna height for a distance, and bulge, ray height and Fresnel clearance at a point.',
    load: () => import('@/calculators/line-of-sight'),
  },
  'rf/wilkinson-power-divider': {
    blurb: 'Equal or unequal Wilkinson divider: arm impedances, isolation resistor (E-series), λ/4 output transformers, microstrip widths and lengths, exact S-parameters and bandwidth for a return-loss target.',
    load: () => import('@/calculators/wilkinson-power-divider'),
  },
  'rf/directional-coupler': {
    blurb: 'λ/4 coupled-line coupler (microstrip or stripline) and branch-line hybrid: even/odd impedances, trace width and gap, length, and exact coupling, through and isolation, with microstrip directivity.',
    load: () => import('@/calculators/directional-coupler'),
  },
  'rf/microstrip-mitered-bend': {
    blurb: 'Optimum miter of a 90° microstrip bend (Douville & James): cut depth, chamfer and remaining diagonal, line width from Z₀, and the reflection of unmitered and 50 % mitered bends.',
    load: () => import('@/calculators/microstrip-mitered-bend'),
  },
  'rf/5g-nr-band-lookup': {
    blurb: '3GPP NR bands (TS 38.101-1/-2 V20.1.0): band ↔ frequency, NR-ARFCN ↔ F_REF, GSCN ↔ SS block, per-band rasters, channel bandwidths and N_RB.',
    load: () => import('@/calculators/5g-nr-band-lookup'),
  },
  'rf/5g-nr-link-budget': {
    blurb: '5G NR cell-edge budget: N_RB noise, TR 38.901 UMa/UMi/RMa/InH path loss, shadow and interference margins → SINR, MAPL, peak and estimated throughput; solve cell radius.',
    load: () => import('@/calculators/5g-nr-link-budget'),
  },
  'rf/balun-transformer': {
    blurb: 'Quarter-wave and multi-section (binomial/Chebyshev) transformers, Guanella and Ruthroff transmission-line transformers, λ/2 coax and sleeve baluns, and wound transformers, with exact responses.',
    load: () => import('@/calculators/balun-transformer'),
  },
  'rf/link-margin': {
    blurb: 'Fade margin ↔ availability for Rayleigh, Rician (K) and log-normal fading and their combination, with selection / MRC diversity and the margin a link budget leaves over.',
    load: () => import('@/calculators/link-margin'),
  },
  'rf/reactance-calculator': {
    blurb: 'Reactance of an inductor or capacitor, or an L–C pair in series or parallel with loss; solve L, C or f for a target reactance; impedance, Q and the X_L = X_C frequency.',
    load: () => import('@/calculators/reactance-calculator'),
  },
  'rf/doppler-shift': {
    blurb: 'Doppler shift of a radar echo (2v·f·cosθ/c) or one-way link, with a satellite-pass mode and relativistic check; solve speed, frequency or angle.',
    load: () => import('@/calculators/doppler-shift'),
  },
  'rf/coplanar-waveguide': {
    blurb: 'CPW and grounded CPW by conformal mapping (exact K/K′): Z₀, εeff, optional metal cover, copper thickness; solve W, G or h; dielectric loss and TE₁ cutoff.',
    load: () => import('@/calculators/coplanar-waveguide'),
  },
  'signal/sampling-nyquist': {
    blurb: 'Where a sampled tone aliases (zone, inversion), the Butterworth anti-alias order, minimum f_s or widest band for a dynamic range, and bandpass undersampling rates zone by zone.',
    load: () => import('@/calculators/sampling-nyquist'),
  },
  'signal/snr-calculator': {
    blurb: 'SNR, Eb/N0, C/N0, Es/N0 from a signal and any number of uncorrelated noise sources (dBm, V, densities, NF); dominant source, Shannon limit; solve signal, noise or bandwidth.',
    load: () => import('@/calculators/snr-calculator'),
  },
  'signal/fft-bin-resolution': {
    blurb: 'FFT bin width and record time, or the N / f_s a resolution needs; window ENBW, 3/6 dB widths, scallop loss and sidelobes for six windows; noise floor per bin and the coherent-sampling tone.',
    load: () => import('@/calculators/fft-bin-resolution'),
  },
  'signal/johnson-noise': {
    blurb: 'Thermal noise of a resistor or pair: nV/√Hz, µV rms, kTB, matched load, kT/C with RC filtering, Planck/zero-point correction; solve R, B, T or C.',
    load: () => import('@/calculators/johnson-noise'),
  },
  'signal/am-modulation-index': {
    blurb: 'AM modulation index from a scope envelope, amplitudes or powers; carrier and sideband power, efficiency, bandwidth, DSB-SC/SSB comparison and overmodulation splatter.',
    load: () => import('@/calculators/am-modulation-index'),
  },
  'signal/fm-modulation-index': {
    blurb: 'FM index β = Δf/f_m with Bessel line spectrum, Carson, 1 %, threshold and 99 % bandwidths, carrier nulls for deviation calibration and FM noise gain.',
    load: () => import('@/calculators/fm-modulation-index'),
  },
  'signal/oversampling-snr': {
    blurb: 'ΔΣ / oversampling SQNR (Schreier–Temes) vs OSR and order, exact-NTF check, decimation word and CIC width, alias bands; solve OSR, order or bits.',
    load: () => import('@/calculators/oversampling-snr'),
  },
  'signal/digital-filter-order': {
    blurb: 'Orders of Kaiser and equiripple FIR and Butterworth, Chebyshev I/II and elliptic IIR filters for one spec, with multiplies per sample and responses against the mask.',
    load: () => import('@/calculators/digital-filter-order'),
  },
  'signal/pll-loop-filter': {
    blurb: 'Charge-pump PLL passive 2nd/3rd-order loop filter: design for bandwidth and phase margin, E-series rounding, Bode and closed loop, lock time and reference-spur attenuation.',
    load: () => import('@/calculators/pll-loop-filter'),
  },
  'signal/ber-snr': {
    blurb: 'Exact AWGN bit and symbol error rates for PSK, QAM, FSK, DBPSK and OOK; Eb/N0 ↔ Es/N0 ↔ SNR, the Eb/N0 for a target BER, and the Shannon limit.',
    load: () => import('@/calculators/ber-snr'),
  },
  'signal/quantization-noise': {
    blurb: 'LSB, q²/12, SQNR for sine and other crest factors, clipping/Gaussian loading, noise density, RPDF/TPDF/Gaussian dither; solve bits or input level.',
    load: () => import('@/calculators/quantization-noise'),
  },
  'signal/rise-time-bandwidth': {
    blurb: '10–90 % rise time ↔ bandwidth (single pole, Gaussian, flat scopes), knee frequency, and RSS measurement error: scope bandwidth for an allowed error or the true rise time behind a reading.',
    load: () => import('@/calculators/rise-time-bandwidth'),
  },
  'protocol/uart-baud-rate': {
    blurb: 'Divisor, actual rate and error for 16550, STM32 and AVR baud generators, the receiver\'s sampling window and a both-ends clock budget.',
    load: () => import('@/calculators/uart-baud-rate'),
  },
  'protocol/spi-timing': {
    blurb: 'SPI loop timing: maximum SCLK or longest trace from master and slave delays, setup/hold margins for every CPOL/CPHA mode, daisy chains and throughput.',
    load: () => import('@/calculators/spi-timing'),
  },
  'protocol/can-bus-timing': {
    blurb: 'CAN and CAN FD bit timing: prescaler and segments for a bit rate and sample point, round-trip delay and longest bus, ISO clock-tolerance conditions, TDC.',
    load: () => import('@/calculators/can-bus-timing'),
  },
  'protocol/usb-termination': {
    blurb: 'USB 2.0 series resistors and pull-ups, idle levels and driver impedance windows; Type-C CC Rp/Rd values and detection windows.',
    load: () => import('@/calculators/usb-termination'),
  },
  'protocol/rs485-termination': {
    blurb: 'RS-485 termination, fail-safe bias resistors, unit loads and node count, AC termination, stub length and cable length vs data rate.',
    load: () => import('@/calculators/rs485-termination'),
  },
  'protocol/i2s-timing': {
    blurb: 'I²S, left/right-justified and TDM clocks: SCK, MCLK divider and sample-rate error, setup/hold margins with traces, NXP spec checks and the highest sample rate.',
    load: () => import('@/calculators/i2s-timing'),
  },
  'protocol/lin-bus-timing': {
    blurb: 'LIN 2.2A / ISO 17987 frame and slot timing with the 1.4× maximum, clock-tolerance and break checks, bus capacitance and τ limits, PID and checksums.',
    load: () => import('@/calculators/lin-bus-timing'),
  },
  'protocol/modbus-frame-timing': {
    blurb: 'Modbus RTU/ASCII character time, t1.5/t3.5, request and reply size per function code, polling cycle and throughput, and CRC-16/LRC of a typed frame.',
    load: () => import('@/calculators/modbus-frame-timing'),
  },
  'protocol/ethernet-cable': {
    blurb: 'Twisted-pair Ethernet insertion loss, length and delay limits per PHY and category, and PoE Type 1–4 power at the device.',
    load: () => import('@/calculators/ethernet-cable'),
  },
  'sensor/rtd-temperature': {
    blurb: 'Pt100/Pt1000 resistance ↔ temperature on the IEC 60751 curve, tolerance class, 2/3/4-wire lead error, self-heating and an error budget.',
    load: () => import('@/calculators/rtd-temperature'),
  },
  'sensor/wheatstone-bridge': {
    blurb: 'Any four-arm bridge: output with voltage or current drive, balance or target-output solve, Thévenin resistance, loading, sensitivity and nonlinearity.',
    load: () => import('@/calculators/wheatstone-bridge'),
  },
  'sensor/hall-effect-sensor': {
    blurb: 'Magnet on a Hall sensor: axial field of a cylinder or block magnet, linear IC, Hall plate or switch output, and the air gap for a target field or output.',
    load: () => import('@/calculators/hall-effect-sensor'),
  },
  'sensor/strain-gauge-bridge': {
    blurb: 'Quarter, half and full strain-gauge bridges: exact output, nonlinearity, lead-wire loss, and strain or gauge factor from a reading.',
    load: () => import('@/calculators/strain-gauge-bridge'),
  },
  'sensor/thermocouple-voltage': {
    blurb: 'Types K, J, T, E, N, R, S, B: NIST ITS-90 voltage ↔ temperature with cold-junction compensation, Seebeck coefficient, IEC 60584-1 tolerance and amplifier gain.',
    load: () => import('@/calculators/thermocouple-voltage'),
  },
  'sensor/load-cell-amplifier': {
    blurb: 'Load cell → in-amp → ADC: gain to fill the ADC, counts per kg, noise-free resolution and OIML R 76 scale intervals.',
    load: () => import('@/calculators/load-cell-amplifier'),
  },
  'sensor/photodiode-transimpedance': {
    blurb: 'Photodiode TIA: feedback resistor for the swing, feedback capacitor for a flat or 45° response, bandwidth, noise, NEP and SNR.',
    load: () => import('@/calculators/photodiode-transimpedance'),
  },
  'sensor/capacitive-proximity': {
    blurb: 'Electrode-to-target capacitance through cover and target layers, guard ring or edge fringing, slope with distance and the distance resolution of a readout.',
    load: () => import('@/calculators/capacitive-proximity'),
  },
  'sensor/accelerometer-sensitivity': {
    blurb: 'MEMS, IEPE and charge accelerometers: output, ADC code, noise and resolution in a bandwidth, tilt angle and resolution, usable band below resonance.',
    load: () => import('@/calculators/accelerometer-sensitivity'),
  },
  'sensor/pressure-bridge-output': {
    blurb: 'Piezoresistive pressure sensor: output vs pressure and temperature, voltage or current drive, error band and optional ADC.',
    load: () => import('@/calculators/pressure-bridge-output'),
  },
  'sensor/sensor-accuracy-budget': {
    blurb: 'Error budget of a measurement chain: terms in % FS, % reading, ppm, LSB or absolute units; worst case, RSS and GUM expanded uncertainty.',
    load: () => import('@/calculators/sensor-accuracy-budget'),
  },
  'sensor/optical-sensor-range': {
    blurb: 'Reflective LED–photodiode link budget: received signal, SNR, margin and maximum range on a diffuse target, with ambient light.',
    load: () => import('@/calculators/optical-sensor-range'),
  },
  'sensor/4-20ma-transmitter': {
    blurb: '4–20 mA loop design: process value ↔ current, loop voltage budget, minimum supply and longest cable, NAMUR NE 43 levels, ADC readout and 2-wire power.',
    load: () => import('@/calculators/4-20ma-transmitter'),
  },
  'antenna/patch-antenna': {
    blurb: 'Rectangular microstrip patch: width and length for a frequency, edge resistance, inset, probe or λ/4 feed, bandwidth, efficiency and gain.',
    load: () => import('@/calculators/patch-antenna'),
  },
  'antenna/antenna-beamwidth': {
    blurb: 'Beamwidth ↔ gain (Kraus, Tai & Pereira, ITU-R F.1336), aperture size for a taper, beam footprint and linear-array beamwidth with grating lobes.',
    load: () => import('@/calculators/antenna-beamwidth'),
  },
  'antenna/yagi-antenna': {
    blurb: 'Yagi–Uda element lengths and spacings from the six NBS TN 688 designs, corrected for your element and boom diameter.',
    load: () => import('@/calculators/yagi-antenna'),
  },
  'antenna/parabolic-dish-antenna': {
    blurb: 'Prime-focus dish gain, beamwidth and sidelobes from the feed taper, spillover, Ruze surface loss, and diameter for a target gain or beamwidth.',
    load: () => import('@/calculators/parabolic-dish-antenna'),
  },
  'antenna/loop-antenna': {
    blurb: 'Small tuned magnetic loop: radiation and loss resistance, tuning capacitor, Q, bandwidth and capacitor voltage at your power.',
    load: () => import('@/calculators/loop-antenna'),
  },
  'antenna/helical-antenna': {
    blurb: 'Axial-mode helix: gain (Kraus, King & Wong, Emerson), beamwidth, impedance, axial ratio and the turns for a target gain.',
    load: () => import('@/calculators/helical-antenna'),
  },
  'antenna/monopole-antenna': {
    blurb: 'Monopole over a ground plane: resonant height, base impedance, loading coil, and efficiency with coil and ground loss.',
    load: () => import('@/calculators/monopole-antenna'),
  },
  'antenna/antenna-downtilt': {
    blurb: 'Downtilt to aim the beam peak or upper −3 dB edge at a distance, footprint radii over a curved earth, and the 3GPP vertical pattern vs distance.',
    load: () => import('@/calculators/antenna-downtilt'),
  },
  'unit-conversion/temperature-converter': {
    blurb: 'Temperatures and temperature differences between K, °C, °F and °R, with kT/q and the kT noise floor.',
    load: () => import('@/calculators/temperature-converter'),
  },
  'unit-conversion/capacitor-code': {
    blurb: 'Read or make capacitor codes (104, 229, 4R7, 4n7), tolerance letters and EIA dielectric codes such as X7R and C0G.',
    load: () => import('@/calculators/capacitor-code'),
  },
  'unit-conversion/inductance-units': {
    blurb: 'Inductance across pH…H and CGS abhenry/stathenry, with reactance at 1 kHz and 1 MHz.',
    load: () => import('@/calculators/inductance-units'),
  },
  'unit-conversion/capacitance-units': {
    blurb: 'Capacitance across fF…F, legacy mfd/µµF markings and CGS units, with reactance at 1 kHz and 1 MHz.',
    load: () => import('@/calculators/capacitance-units'),
  },
  'unit-conversion/resistance-units': {
    blurb: 'Resistance across µΩ…GΩ and CGS abohm/statohm, with conductance G = 1/R in S and mho.',
    load: () => import('@/calculators/resistance-units'),
  },
  'unit-conversion/current-units': {
    blurb: 'Current across pA…kA, abampere (biot) and statampere, with the level in dBµA.',
    load: () => import('@/calculators/current-units'),
  },
  'unit-conversion/voltage-units': {
    blurb: 'Voltage across nV…MV, abvolt and statvolt, with dBV, dBµV and dBu levels.',
    load: () => import('@/calculators/voltage-units'),
  },
  'unit-conversion/time-units': {
    blurb: 'Time from ps to Julian years, with frequency ↔ period and angular frequency.',
    load: () => import('@/calculators/time-units'),
  },
  'unit-conversion/magnetic-flux-units': {
    blurb: 'Magnetic flux (Wb, Mx), flux density (T, G, γ) and field strength (A/m, Oe) as separate quantities, with B = µ₀H.',
    load: () => import('@/calculators/magnetic-flux-units'),
  },
  'unit-conversion/data-rate-units': {
    blurb: 'Data rate in bit/s and B/s with SI and IEC binary prefixes, and transfer time for a file size.',
    load: () => import('@/calculators/data-rate-units'),
  },
  'unit-conversion/energy-units': {
    blurb: 'Energy in J, Wh/kWh, cal (thermochemical and IT), Btu, eV, erg and ft·lbf; battery mAh ↔ Wh at a voltage.',
    load: () => import('@/calculators/energy-units'),
  },
  'unit-conversion/torque-units': {
    blurb: 'Torque in N·m, mN·m, oz·in, lb·in, lb·ft, kg·cm, gf·cm and dyn·cm; shaft power and force at a radius.',
    load: () => import('@/calculators/torque-units'),
  },
  'unit-conversion/illuminance-units': {
    blurb: 'Illuminance in lux, footcandles and phots, and why lux is not W/m² (683 lm/W at 555 nm only).',
    load: () => import('@/calculators/illuminance-units'),
  },
  'unit-conversion/length-units': {
    blurb: 'Length in m with SI prefixes, mil, inch, ft, yd, mi, nmi, µin, Å and PCB copper weight; light travel time.',
    load: () => import('@/calculators/length-units'),
  },
  'unit-conversion/rectangular-polar': {
    blurb: 'Complex a + jb ↔ |z|∠θ with conjugate and reciprocal; impedance extras: admittance, Q and the equivalent L or C.',
    load: () => import('@/calculators/rectangular-polar'),
  },
  'thermal/thermal-resistance-network': {
    blurb: 'Series and parallel thermal paths from one heat source: node temperatures, heat share, conduction, convection and spreading.',
    load: () => import('@/calculators/thermal-resistance-network'),
  },
  'thermal/junction-temperature': {
    title: 'Junction Temperature (old)',
    blurb: 'Junction temperature from θJA, a heatsink stack or a measured ΨJT/ΨJB case temperature; max power, ambient, θSA and derating.',
    load: () => import('@/calculators/junction-temperature'),
  },
  'motor/stepper-motor': {
    blurb: 'Stepper steps, microstep resolution and step rate, pull-out torque vs speed from R, L and supply, and ramp time with a safety factor.',
    load: () => import('@/calculators/stepper-motor'),
  },
  'motor/bldc-motor': {
    blurb: 'BLDC operating point from Kv or Kt, resistance and supply: speed, current, efficiency, stall and peak efficiency; solve voltage or Kv.',
    load: () => import('@/calculators/bldc-motor'),
  },
  'motor/bldc-winding': {
    blurb: 'Tooth-coil winding design: slots/poles, winding factor, balance, cogging, turns or stack length for a target Kv, wire from slot fill.',
    load: () => import('@/calculators/bldc-winding'),
  },
  'motor/bldc-thermal': {
    blurb: 'Winding temperature from data-sheet R_th1, R_th2, τ_w, τ_s: steady state, duty-cycle peak, continuous current and max ambient.',
    load: () => import('@/calculators/bldc-thermal'),
  },
  'motor/servo-motor': {
    blurb: 'RC servo pulse width ↔ angle, speed and torque ratings, load on the arm; industrial move sizing with RMS and peak torque.',
    load: () => import('@/calculators/servo-motor'),
  },
  'motor/gear-ratio': {
    blurb: 'Simple and compound gear trains with idlers, ring gears and belts: ratio, speed, torque after losses, reflected inertia, optimum ratio.',
    load: () => import('@/calculators/gear-ratio'),
  },
  'motor/motor-efficiency': {
    blurb: 'Motor efficiency from electrical input and shaft output, loss breakdown, IEC 60034-30-1 IE1–IE4 class at 50/60 Hz and yearly energy cost per class.',
    load: () => import('@/calculators/motor-efficiency'),
  },
  'motor/induction-motor-slip': {
    blurb: 'Synchronous speed, slip and rotor frequency; equivalent-circuit torque–speed curve, breakdown and starting torque, power flow.',
    load: () => import('@/calculators/induction-motor-slip'),
  },
  'motor/motor-inrush-current': {
    blurb: 'Motor switch-on current: AC locked-rotor current with the asymmetrical first peak and NEC 430.52 protection limits; DC start with a ramp.',
    load: () => import('@/calculators/motor-inrush-current'),
  },
  'motor/motor-heat-dissipation': {
    blurb: 'Heat a motor dissipates, winding temperature through a thermal resistance, insulation-class rise check and cooling-air flow.',
    load: () => import('@/calculators/motor-heat-dissipation'),
  },
  'motor/encoder-resolution': {
    blurb: 'Incremental (×1/×2/×4) or absolute encoder: counts, angular and linear resolution, output frequency limits, M/T speed measurement.',
    load: () => import('@/calculators/encoder-resolution'),
  },
  'motor/motor-starting-torque': {
    blurb: 'Induction-motor starting compared: DOL, star–delta, autotransformer and soft starter torque and current, breakaway check, run-up time.',
    load: () => import('@/calculators/motor-starting-torque'),
  },
  'motor/battery-runtime-motor': {
    title: 'Battery Runtime (Motor)',
    blurb: 'Runtime of a battery-powered motor system: PWM-driven loads, duty, depth of discharge, Peukert and cutoff; size the pack.',
    load: () => import('@/calculators/battery-runtime-motor'),
  },
  'motor/motor-winding-resistance': {
    blurb: 'Winding resistance from the wire or a line-to-line measurement, star/delta per phase, winding temperature by the resistance method, copper loss.',
    load: () => import('@/calculators/motor-winding-resistance'),
  },
  'motor/h-bridge-selection': {
    blurb: 'Choose an H-bridge for a brushed DC motor: start-up current, voltage rating, losses and junction temperature against common drivers.',
    load: () => import('@/calculators/h-bridge-selection'),
  },
  'motor/motor-driver-power': {
    blurb: 'Power and junction temperature of a motor driver IC or discrete H-bridge: conduction, switching, dead-time and quiescent losses.',
    load: () => import('@/calculators/motor-driver-power'),
  },
  'motor/pid-tuning': {
    blurb: 'PID tuning for a first-order-plus-dead-time process: Ziegler–Nichols, Cohen–Coon, SIMC and AMIGO, with simulated step responses.',
    load: () => import('@/calculators/pid-tuning'),
  },
  'motor/vfd-motor-speed': {
    blurb: 'V/f drive: motor and output speed with slip, voltage with boost, available torque and field weakening, frequency for a target speed.',
    load: () => import('@/calculators/vfd-motor-speed'),
  },
  'motor/steinmetz-connection': {
    blurb: 'Three-phase motor on single phase: run and start capacitor, unbalance, winding currents and derated output.',
    load: () => import('@/calculators/steinmetz-connection'),
  },
  'motor/rotary-phase-converter': {
    blurb: 'Idler sizing for three-phase loads (manufacturer guideline) and the generated-leg voltages and balancing capacitor.',
    load: () => import('@/calculators/rotary-phase-converter'),
  },
  'iot/lora-link-budget': {
    blurb: 'LoRa SF/BW/CR → bit rate, time on air and sensitivity; link budget with fade margin, maximum range or the SF needed, and the EU868 duty cycle.',
    load: () => import('@/calculators/lora-link-budget'),
  },
  'iot/ble-link-budget': {
    blurb: 'Bluetooth LE link budget for LE 1M, 2M and Coded S=2/S=8: spec or chip sensitivity, indoor path loss, air time; range for a fade margin or Tx power for a range.',
    load: () => import('@/calculators/ble-link-budget'),
  },
  'audio/headphone-power': {
    blurb: 'Headphone drive from dB SPL/mW or dB SPL/V: voltage, current and power for a listening level with peaks, output-impedance loss, and the loudest clean level an amp allows.',
    load: () => import('@/calculators/headphone-power'),
  },
  'audio/speaker-sensitivity': {
    blurb: 'SPL at a listening distance from 1 W or 2.83 V sensitivity; power or distance for a target level, several speakers, and the amplifier rating for programme peaks.',
    load: () => import('@/calculators/speaker-sensitivity'),
  },
  'audio/amplifier-clipping': {
    blurb: 'Where an amplifier clips: rails, dropout (SE/BTL) and current limit → clip level and max power; headroom of a signal, the rail, input or gain for a target; THD of the clipped sine.',
    load: () => import('@/calculators/amplifier-clipping'),
  },
  'audio/class-d-efficiency': {
    blurb: 'Class-D loss budget (R_DS(on), switching, gate charge, inductor DCR, idle) → efficiency and heat vs output, largest R_DS(on) for a target, and class AB on the same supply.',
    load: () => import('@/calculators/class-d-efficiency'),
  },
  'audio/room-modes': {
    blurb: 'Rectangular room modes by type (axial, tangential, oblique), Bonello and ITU-R BS.1116 checks, Schroeder frequency and mode bandwidth.',
    load: () => import('@/calculators/room-modes'),
  },
  'audio/audio-delay-time': {
    blurb: 'Loudspeaker alignment delay from path lengths and air temperature with a precedence (Haas) offset, in samples and phase; tempo-synced note delays.',
    load: () => import('@/calculators/audio-delay-time'),
  },
  'audio/subwoofer-box': {
    blurb: 'Sealed and vented (QB3/B4/C4 with box losses) subwoofer boxes from Thiele–Small parameters: volume, tuning, f3, port length and velocity, Xmax-limited output.',
    load: () => import('@/calculators/subwoofer-box'),
  },
  'audio/audio-transformer': {
    blurb: 'Audio and 70/100 V speaker-line transformers: turns ratio ↔ impedances, level, insertion loss and the −3 dB band from L_p, leakage and capacitance.',
    load: () => import('@/calculators/audio-transformer'),
  },
  'audio/cable-capacitance-rolloff': {
    blurb: 'Treble loss of a cable against its source (line or guitar pickup) and load: −3 dB point, pickup resonance, and the longest cable for a bandwidth.',
    load: () => import('@/calculators/cable-capacitance-rolloff'),
  },
  'audio/equalizer-q-factor': {
    blurb: 'EQ band width: Q ↔ octaves ↔ Hz, band edges, RBJ-cookbook bell (analog or biquad with coefficients) and ISO 266 graphic-EQ bands.',
    load: () => import('@/calculators/equalizer-q-factor'),
  },
  // ── merged calculators (Tier 1, 2026-12-05); the pages they replace are titled “(old)”
  'pcb/trace-width-resistance': {
    title: 'Trace Resistance',
    tab: 'Trace Ω',
    blurb: 'IPC-2221 trace width ↔ current and temperature rise, DC/AC resistance, voltage drop and loss; width or length for a drop limit.',
    load: () => import('@/calculators/trace-width-resistance'),
    extra: true,
  },
  'rf/waveguide': {
    title: 'Waveguide',
    blurb: 'Rectangular or circular waveguide: mode cutoffs, guide wavelength, impedance and wall loss; WR sizes; solve size or frequency.',
    load: () => import('@/calculators/waveguide'),
    extra: true,
  },
  'pcb/differential-impedance': {
    title: 'Differential Pair Impedance',
    tab: 'Diff Pair Z',
    blurb: 'Zdiff and Zcm of edge-coupled microstrip, embedded, symmetric or offset stripline and broadside pairs; solve W, S or H.',
    load: () => import('@/calculators/differential-impedance'),
    extra: true,
  },
  'pcb/trace-impedance': {
    title: 'Trace Impedance',
    tab: 'Trace Z₀',
    blurb: 'Single-ended Z₀, εeff and delay of microstrip (bare, masked, embedded), stripline (symmetric, offset, dual) and CPWG; solve W, H or εr.',
    load: () => import('@/calculators/trace-impedance'),
    extra: true,
  },
  'thermal/junction-heatsink': {
    title: 'Junction Temperature & Heatsink',
    tab: 'Junction & Heatsink',
    blurb: 'Junction temperature from θJA, a junction–case–interface–heatsink stack or a measured Ψ; max power, ambient or required θSA.',
    load: () => import('@/calculators/junction-heatsink'),
    extra: true,
  },
  'general/resistor-network': {
    title: 'Series & Parallel Resistors',
    tab: 'Series/Parallel R',
    blurb: 'Resistors in series or parallel, driven by a voltage, a current or a source through R_s: R_eq, each part’s V, I, P and share; solve one resistor.',
    load: () => import('@/calculators/resistor-network'),
    extra: true,
  },
  'rf/skin-effect': {
    title: 'Skin Depth & AC Resistance',
    tab: 'Skin Depth',
    blurb: 'Skin depth, surface resistance and Rac/Rdc of a round wire or a PCB trace, and the share of current within any depth.',
    load: () => import('@/calculators/skin-effect'),
    extra: true,
  },
  'rf/radio-path': {
    title: 'Line of Sight & Fresnel Clearance',
    tab: 'LOS & Fresnel',
    blurb: 'Radio horizon and line of sight over a k-factor earth, Fresnel-zone clearance over an obstacle and knife-edge loss; solve heights.',
    load: () => import('@/calculators/radio-path'),
    extra: true,
  },
  'emc/esd-protection': {
    title: 'ESD Protection (TVS)',
    tab: 'ESD TVS',
    blurb: 'IEC 61000-4-2 discharge into one TVS in detail, or several clamps compared: clamp voltage, IC current, capacitance and series resistor.',
    load: () => import('@/calculators/esd-protection'),
    extra: true,
  },
  'rf/link-budget': {
    title: 'RF Link Budget',
    blurb: 'Tx → Rx link budget with free-space, log-distance or plane-earth path loss, noise floor, SNR, sensitivity and margin; solve range, power or gain.',
    load: () => import('@/calculators/link-budget'),
    extra: true,
    versionLabel: 'Standard',
    versions: [
      {
        key: 'basic',
        label: 'Basic',
        blurb: 'Free-space path loss (Friis) with received power, margin and the longest range for a sensitivity.',
        load: () => import('@/calculators/link-budget/versions/basic'),
      },
    ],
  },
};

/**
 * Roadmap entries that an existing calculator already covers. They are listed in their own category and
 * found by search, but open the existing page instead of a second copy of it.
 */
const ALIASES: Record<string, string> = {
  'power/linear-regulator-dropout': 'general/voltage-regulator-dropout',
  'emc/pcb-crosstalk-emc': 'pcb/pcb-crosstalk',
  'emc/decoupling-capacitor-emc': 'pcb/decoupling-capacitor',
  'sensor/pt100-resistance': 'sensor/rtd-temperature',
  'unit-conversion/frequency-wavelength': 'rf/wavelength-frequency',
  'unit-conversion/dbm-watts': 'rf/db-converter',
  'unit-conversion/awg-wire': 'general/wire-gauge',
  'thermal/pcb-trace-temp': 'pcb/trace-width-resistance',
  'thermal/thermal-via-array': 'pcb/via-thermal-resistance',
  'motor/torque-unit-converter': 'unit-conversion/torque-units',
  'audio/op-amp-slew-rate': 'general/opamp-bandwidth',
  'audio/audio-adc-snr': 'audio/audio-snr',
  'audio/audio-power-amplifier': 'audio/power-amplifier-gain',
  'audio/tweeter-capacitor': 'audio/speaker-crossover',
};

/** Every calculator that is not the default version, keyed by its "<category>/<slug>@<key>" id */
export const OTHER_VERSIONS = new Map<string, { cat: Category; calc: CalcEntry }>();

export const CATEGORIES: Category[] = ROADMAP.map((cat) => {
  const calcs: CalcEntry[] = cat.calcs.map((c) => {
    const id = `${cat.id}/${c.slug}`;
    const r = READY[id];
    return { id, slug: c.slug, title: r?.title ?? c.title, tab: r?.tab, blurb: r?.blurb ?? '', load: r?.load };
  });
  for (const [id, r] of Object.entries(READY)) {
    if (!r.extra || !id.startsWith(`${cat.id}/`)) continue;
    calcs.push({ id, slug: id.split('/')[1], title: r.title ?? id, tab: r.tab, blurb: r.blurb, load: r.load });
  }
  // Ready calculators first, then the rest of the roadmap in its order.
  calcs.sort((a, b) => Number(!!b.load) - Number(!!a.load));
  return { id: cat.id, title: cat.title, short: cat.short, icon: cat.icon, calcs };
});

for (const [id, target] of Object.entries(ALIASES)) {
  const all = CATEGORIES.flatMap((c) => c.calcs.map((calc) => ({ c, calc })));
  const a = all.find((x) => x.calc.id === id);
  const t = all.find((x) => x.calc.id === target);
  if (!a || !t?.calc.load) continue;
  Object.assign(a.calc, { aliasOf: target, load: t.calc.load, blurb: `Opens ${t.calc.title} (${t.c.title}): ${t.calc.blurb}` });
}
// keep ready calculators (now including the links) first
for (const cat of CATEGORIES) cat.calcs.sort((a, b) => Number(!!b.load) - Number(!!a.load));

for (const cat of CATEGORIES) {
  for (const base of cat.calcs) {
    const r = READY[base.id];
    if (!r?.versions?.length) continue;
    base.versionLabel = r.versionLabel ?? 'Default';
    const others: CalcEntry[] = r.versions.map((v) => ({ id: `${base.id}@${v.key}`, slug: `${base.slug}@${v.key}`, title: base.title, tab: base.tab, blurb: v.blurb, load: v.load, versionLabel: v.label, baseId: base.id }));
    base.versions = others;
    for (const o of others) {
      o.versions = [base, ...others.filter((x) => x !== o)];
      OTHER_VERSIONS.set(o.id, { cat, calc: o });
    }
  }
}

export const ALL_CALCS: { cat: Category; calc: CalcEntry }[] = CATEGORIES.flatMap((cat) => cat.calcs.map((calc) => ({ cat, calc })));

/** Find by category and slug; the slug may name another version ("voltage-divider@basic"). */
/** The calculator a link entry opens (or the entry itself). */
export function resolveAlias(hit: { cat: Category; calc: CalcEntry } | null): { cat: Category; calc: CalcEntry } | null {
  return hit?.calc.aliasOf ? ALL_CALCS.find((x) => x.calc.id === hit.calc.aliasOf) ?? hit : hit;
}

export function findCalc(catId: string, slug: string): { cat: Category; calc: CalcEntry } | null {
  if (slug.includes('@')) return OTHER_VERSIONS.get(`${catId}/${slug}`) ?? null;
  return ALL_CALCS.find((x) => x.cat.id === catId && x.calc.slug === slug) ?? null;
}

/** Look up by "<cat>/<slug>", bare slug, or title (case-insensitive). */
export function lookupCalc(idOrName: string): { cat: Category; calc: CalcEntry } | null {
  const q = idOrName.trim().replace(/^#?\/?/, '').replace(/\/$/, '').toLowerCase();
  return resolveAlias(
    ALL_CALCS.find((x) => x.calc.id === q) ??
    OTHER_VERSIONS.get(q) ??
    ALL_CALCS.find((x) => x.calc.slug === q) ??
    ALL_CALCS.find((x) => x.calc.title.toLowerCase() === q) ??
    null
  );
}
