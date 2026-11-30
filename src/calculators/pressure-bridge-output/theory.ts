import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Pressure-sensor bridge — how this calculator works',
    lead:
      'A piezoresistive pressure sensor is a Wheatstone bridge of four resistors diffused into a silicon diaphragm. Its data sheet gives the span, the offset and how both drift with temperature. This page turns those numbers into the output at any pressure and temperature, the reverse (pressure from a reading), the error band over a temperature range, and the effect of voltage or current excitation and of an amplifier and ADC.',
  },
  sections: [
    {
      title: 'Output model',
      html: `<p>Pressure bends the diaphragm; two resistors along the stress rise and two across it fall, so all four arms are active and the output is proportional to pressure and to the bridge voltage $V_b$. With span $S$ and offset $O$ per volt (mV/V), and the data-sheet temperature coefficients of span (TCS) and offset (TCO):</p>
$$V_o(P,T) = V_b(T)\\left[O + \\mathrm{TCO}\\,\\Delta T + S\\,(1 + \\mathrm{TCS}\\,\\Delta T)\\,\\frac{P}{P_{FS}}\\right], \\quad \\Delta T = T - T_{ref}$$
<p>Uncompensated sensors (MPX10, SPX series) give span and offset in mV at a stated supply (3 V); dividing by that supply gives the per-volt values, because the output is ratiometric. Their offset is of the same order as the span (20 mV against 35 mV for the MPX10), and the span falls by about 0.2 %/°C.</p>`,
    },
    {
      title: 'Voltage or current excitation',
      html: `<p>With a constant voltage $V_b = E$ and the span follows TCS. With a constant current the bridge voltage is $I\\,R_b(T)$, and the bridge resistance rises with temperature (TCR ≈ +0.2…+0.27 %/°C for these parts):</p>
$$V_b(T) = I\\,R_b\\,(1 + \\mathrm{TCR}\\,\\Delta T) \\quad\\Rightarrow\\quad \\text{span tempco} \\approx \\mathrm{TCS} + \\mathrm{TCR}$$
<p>Because TCS is negative and TCR positive, current drive cancels most of the span drift — the classic first step of compensating a silicon sensor. It does not help the offset: the zero-pressure output $I R_b(T)\\,O$ now drifts with TCR too, so an offset of 0.6 % of the supply moves by TCR × that. The third graph compares both drives at the same bridge voltage at $T_{ref}$.</p>`,
    },
    {
      title: 'Error band',
      html: `<p>After the offset and span are calibrated at $T_{ref}$, the remaining thermal error at $(P, T)$ is $V_o(P,T) - V_o(P,T_{ref})$, expressed in % of the span at $T_{ref}$ (%FS). The page searches the range $T_{min}…T_{max}$ at zero and full-scale pressure, with the TCO taken in both directions since data sheets usually give it as ±, and adds the data sheet’s linearity and hysteresis as magnitudes. That worst-case sum is the error band; the RSS sum is shown as the likely value. Compensated sensors state a total error band directly; for uncompensated ones this estimate shows what the system must correct.</p>
<p>Solving for pressure from a reading inverts the same equation at the given temperature, so it is corrected for both tempcos; the “pressure if not corrected” row shows what a calibration at $T_{ref}$ alone would read.</p>`,
    },
    {
      title: 'Amplifier and ADC',
      html: `<p>An optional gain $G$ and unipolar $N$-bit ADC follow the output. With a large offset, the gain is limited by the offset rather than the span, so nulling the offset at $T_{ref}$ before the gain (through the in-amp reference pin or a DAC) lets the span use far more of the ADC. The page reports the largest gain that does not clip anywhere in the pressure and temperature range, and the pressure per LSB.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Linear tempcos</strong> are end-point slopes over the rated range (0–85 °C for the MPX10); real curves bend, so extrapolating outside it is optimistic.</li>
<li><strong>Part-to-part spread</strong> is large for uncompensated sensors (MPX10 span 20–50 mV, offset 0–35 mV): calibrate each unit, or choose a compensated and calibrated part.</li>
<li><strong>Self-heating</strong> shifts the offset; stay within the rated supply (6 V for the MPX10).</li>
<li>For a general bridge with arbitrary arms see the <a href="#/sensor/wheatstone-bridge">Wheatstone bridge</a> page; for in-amp noise and noise-free resolution the <a href="#/sensor/load-cell-amplifier">load-cell amplifier</a> page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>NXP Semiconductors, <em>MPX10 series 10 kPa uncompensated pressure sensors</em>, data sheet Rev. 15, 2021: Table 7 (span, offset, TCS, TCO, TCR, Z_in) and notes 3–5 (definitions).</li>
<li>SenSym (Honeywell), <em>SPX series pressure sensors</em> data sheet: span, offset, TCS −2350 ppm/°C, TCR 1350 ppm/°C, TCO.</li>
<li>Freescale/NXP, AN840, <em>Temperature compensation methods for the X-ducer pressure sensor element</em> (constant-current and resistor compensation).</li>
<li>R. Pallás-Areny, J. G. Webster, <em>Sensors and Signal Conditioning</em>, 2nd ed., Wiley, 2001, §2.2 (piezoresistive sensors) and §3.4 (bridge excitation).</li>
</ul>`,
    },
  ],
};
