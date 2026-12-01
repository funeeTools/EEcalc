import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Headphone power — how this calculator works',
    lead:
      'A headphone turns the voltage across it into sound pressure in proportion, so one sensitivity figure and the impedance fix the voltage, current and power for any listening level. This page adds the programme’s peaks (crest factor), the voltage lost in the amplifier’s output impedance, and the amplifier’s limits (swing from the rails and current limit) to give the loudest clean level a given amplifier reaches.',
  },
  sections: [
    {
      title: 'Sensitivity in dB/mW and dB/V',
      html: `<p>Makers quote the sound pressure level (re 20 µPa) at 1 kHz either for 1 mW into the headphone, $S_{mW}$, or for 1 V rms across it, $S_V$. Pressure is proportional to voltage, so at any drive</p>
$$L = S_V + 20\\log_{10}\\frac{V}{1\\ \\text{V}} = S_{mW} + 10\\log_{10}\\frac{P}{1\\ \\text{mW}},\\qquad P = \\frac{V^2}{Z}$$
<p>1 V into $Z$ is $1000/Z$ mW, which links the two forms:</p>
$$S_V = S_{mW} + 10\\log_{10}\\frac{1000\\ \\Omega}{Z}$$
<p>At 32 Ω the dB/V figure is 14.9 dB higher than the dB/mW one; at 300 Ω it is 5.2 dB higher, and at 1 kΩ they are equal. Comparing headphones of different impedance by dB/mW alone hides that a 300 Ω model needs about three times the voltage of a 32 Ω one for the same power. The OPA1622 data sheet uses the dB/mW form in its headphone-driver design (eq. 6) and sizes 150 mW into 32 Ω as $\\sqrt{0.15 \\cdot 32} = 2.19$ V rms (eq. 7).</p>`,
    },
    {
      title: 'Programme peaks and the amplifier rating',
      html: `<p>The listening level $L$ is the rms (average) level of the programme. Music peaks well above it: the crest factor $\\mathrm{CF}$ is the peak-to-rms ratio, 3.01 dB for a sine, about 8–12 dB for compressed pop and 15–20 dB for dynamic acoustic recordings. The amplifier must swing</p>
$$V_{pk} = V_{rms}\\cdot 10^{\\mathrm{CF}/20},\\qquad I_{pk} = \\frac{V_{pk}}{Z},\\qquad P_{sine} = \\frac{V_{pk}^2}{2Z}$$
<p>$P_{sine}$ is the continuous sine power an amplifier data sheet would have to quote, because a sine with the same peak has rms $V_{pk}/\\sqrt{2}$. The peak level of the programme is $L + \\mathrm{CF}$.</p>`,
    },
    {
      title: 'Output impedance',
      html: `<p>The amplifier is an ideal source $V_s$ behind its output impedance $R_{out}$ (its own plus any series resistor). The headphone gets</p>
$$V_{HP} = V_s\\,\\frac{Z}{Z + R_{out}}$$
<p>which costs $20\\log_{10}[Z/(Z+R_{out})]$ dB of level. More important is that a headphone’s impedance is not constant: dynamic drivers rise to a peak $Z_{pk}$ at their bass resonance. The divider then gives more voltage at the peak than at the nominal impedance, and the response changes by</p>
$$\\Delta L = 20\\log_{10}\\left[\\frac{Z_{pk}/(Z_{pk}+R_{out})}{Z/(Z+R_{out})}\\right]$$
<p>The damping factor $\\mathrm{DF} = Z/R_{out}$ summarises the same ratio. Enter the peak from a measured impedance curve; this page computes the change directly rather than applying a rule of thumb. With $R_{out}=0$ the amplifier holds the voltage and the impedance curve has no effect.</p>`,
    },
    {
      title: 'Amplifier limits',
      html: `<p>The output swings within the rails less a dropout $V_{od}$ (the data sheet’s output swing at the load current). As on the power-amplifier page, the peak source swing is $V_S - V_{od}$ for split rails, $V_{CC}/2 - V_{od}$ for a single-supply single-ended output, and $2V_S - 2V_{od}$ or $V_{CC} - 2V_{od}$ for a balanced (bridged) output. A current limit $I_{lim}$ caps the headphone voltage independently, since the same current flows through $R_{out}$ and $Z$:</p>
$$V_{HP,max} = \\min\\left(V_{s,max}\\frac{Z}{Z+R_{out}},\\; I_{lim}Z\\right)$$
<p>Low-impedance headphones usually hit the current limit, high-impedance ones the swing. The largest clean average level is $L_{max} = S_V + 20\\log_{10}(V_{HP,max}) - \\mathrm{CF}$, and the headroom is $20\\log_{10}(V_{HP,max}/V_{pk})$.</p>
<p><strong>Solve for.</strong> Every option uses the same forward equations: the voltage for a level is the closed-form inverse of $L(V)$, and the rail for the peaks inverts the swing relation (and fails when the current limit, which no rail can raise, is too low).</p>`,
    },
    {
      title: 'Exposure',
      html: `<p>NIOSH recommends that occupational noise exposure stay below 85 dB(A) as an 8-hour time-weighted average, with a 3 dB exchange rate: every 3 dB more halves the allowed time,</p>
$$T = \\frac{8\\ \\text{h}}{2^{(L-85)/3}}$$
<p>so 94 dB allows 1 h and 100 dB 15 min a day. The level here is unweighted SPL from a 1 kHz sensitivity (A-weighting is 0 dB at 1 kHz); headphone levels measured on a coupler or ear simulator are not the free-field levels the limit was written for, so treat the figure as a guide, not a measurement.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Check the reference.</strong> A sensitivity without “/mW” or “/V” is ambiguous; the two differ by 5–15 dB for typical impedances. Some makers quote at 500 Hz or with pink noise.</li>
<li><strong>Series resistors.</strong> The TPA6120A2 data sheet recommends 10–100 Ω in series with each output for stability with cable capacitance; that resistor is part of $R_{out}$ here.</li>
<li><strong>Data-sheet swing</strong> is given at one load; it shrinks at the high currents low-impedance headphones draw (OPA1622 Fig. 38–39), so allow margin.</li>
<li>The impedance is treated as resistive at its nominal value, and the level as the 1 kHz value; the response at other frequencies follows the headphone’s own curve.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Texas Instruments, <em>OPA1622 High-Fidelity, Bipolar-Input, Audio Operational Amplifier</em>, SBOS727B, 2016: electrical characteristics (swing from rail, short-circuit current) and §9.2 headphone-amplifier design (eq. 6–7).</li>
<li>Texas Instruments, <em>TPA6120A2 High Fidelity Headphone Amplifier</em>, SLOS431B, 2015: supply range, output swing into 25 Ω, output current, series output resistor.</li>
<li>NIOSH, <em>Criteria for a Recommended Standard: Occupational Noise Exposure, Revised Criteria 1998</em>, DHHS (NIOSH) Publication No. 98-126.</li>
<li>Sennheiser HD 600, Audio-Technica ATH-M50x and beyerdynamic DT 770 PRO product specifications (impedance and sensitivity of the presets).</li>
</ul>`,
    },
  ],
};
