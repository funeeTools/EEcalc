import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Photodiode transimpedance amplifier — how this calculator works',
    lead:
      'A transimpedance amplifier holds the photodiode at a virtual ground and turns its current into a voltage across the feedback resistor. The capacitance at the input and the op-amp’s finite speed make it a second-order system that needs a feedback capacitor to stay flat. This page sizes the feedback resistor for the output swing, finds the capacitor for a maximally flat or 45° response, and adds up the noise sources to give the output noise, NEP and SNR.',
  },
  sections: [
    {
      title: 'Signal and feedback resistor',
      html: `<p>The photocurrent is $I_p = \\mathcal{R}\\,P_{opt}$, with the responsivity $\\mathcal{R}$ (A/W) taken from the diode’s spectral response at your wavelength. At low frequency all of it flows through $R_f$, so $V_{out} = I_p R_f$ and the feedback resistor for a full-scale swing is $R_f = V_{out}/I_{p,max}$. The page lists the next E96 value below it so the swing is not exceeded. Dark current also flows through $R_f$ and offsets the zero-light output by $I_d R_f$.</p>`,
    },
    {
      title: 'Bandwidth and the feedback capacitor',
      html: `<p>All capacitance at the inverting input adds up: $C_i = C_d + C_{cm} + C_{diff} + C_s$ (the non-inverting input is grounded, so the differential capacitance is to ground too). With a single-pole op-amp $A(s) = \\omega_t/s$, $\\omega_t = 2\\pi\\,\\mathrm{GBW}$, the feedback network $Z_f = R_f/(1+sR_fC_f)$ and the input admittance $Y_i = 1/R_{sh} + sC_i$, the noise gain is $1/\\beta = 1 + Z_fY_i$ and the transimpedance works out exactly as</p>
$$Z_T(s) = \\frac{-R_f}{1 + b_1 s + b_2 s^2},\\qquad b_1 = R_fC_f + \\frac{g}{\\omega_t},\\quad b_2 = \\frac{R_f(C_f+C_i)}{\\omega_t},\\quad g = 1 + \\frac{R_f}{R_{sh}}$$
<p>so $f_0 = 1/(2\\pi\\sqrt{b_2}) \\approx \\sqrt{\\mathrm{GBW}/(2\\pi R_f C_i)}$ and $Q = \\sqrt{b_2}/b_1$. Without $C_f$ the $Q$ is high and the response peaks. Setting $Q = 1/\\sqrt2$ (Butterworth, maximally flat, $f_{-3dB} = f_0$) gives a quadratic in $C_f$ with the solution</p>
$$C_f = \\frac{\\sqrt{2R_fC_i\\omega_t - 2g + 1} - (g-1)}{R_f\\,\\omega_t} \\;\\xrightarrow{R_{sh}\\to\\infty}\\; \\sqrt{\\frac{C_i}{\\pi R_f\\,\\mathrm{GBW}}}$$
<p>(for a negligible $C_f$ inside the square root this is the familiar form in Graeme’s book and TI’s notes). When $2R_fC_i\\omega_t \\le g^2$ the loop is already damped and no capacitor is needed. The 45° option finds the $C_f$ that gives exactly 45° phase margin of the loop gain $T = A\\beta$ numerically; it is faster than Butterworth but peaks. TI SBOA055 places the zero of $1/\\beta$ on the open-loop curve, $C_f = [1 + \\sqrt{1 + 8\\pi R_fC_i\\,\\mathrm{GBW}}]/(4\\pi R_f\\,\\mathrm{GBW})$, which the page lists for comparison. The −3 dB frequency is the exact one of the second-order response, $f_{-3dB} = f_0\\sqrt{x + \\sqrt{x^2+1}}$ with $x = 1 - 1/(2Q^2)$.</p>
<p>A decompensated op-amp is stable only when the noise gain at the crossover, $1 + C_i/C_f$, exceeds its minimum stable gain; the page warns when it does not.</p>`,
    },
    {
      title: 'Noise',
      html: `<p>Five uncorrelated sources add as powers. Four are currents into the summing node and reach the output through $|Z_T|$: the thermal noise of the feedback resistor $4kT/R_f$, of the diode’s shunt resistance $4kT/R_{sh}$, the shot noise of the photo- and dark current $2q(I_p+I_d)$, and the op-amp’s current noise $i_n^2$. The op-amp’s voltage noise sees the noise gain:</p>
$$e_{n,out}(f) = e_n\\,\\left|\\frac{1 + Z_fY_i}{1 + (1+Z_fY_i)\\,j\\omega/\\omega_t}\\right|$$
<p>which rises from $g$ at low frequency to $1 + C_i/C_f$ above the feedback corner, until the op-amp’s loop gain runs out. This “e<sub>n</sub>C” peaking usually dominates a fast TIA, which is why low input capacitance matters as much as low $e_n$ (Graeme ch. 4). The page integrates each density over frequency (or up to an optional brick-wall filter) to get the rms output noise $v_{n}$. The input-referred noise current is $v_n/R_f$; the noise-equivalent power is the low-frequency input noise density divided by $\\mathcal{R}$ (W/√Hz), and the minimum detectable power is $v_n/(R_f\\mathcal{R})$. The SNR compares $I_pR_f$ with $v_n$.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<ul>
<li><strong>Feedback resistor:</strong> $R_f = V_{out}/(\\mathcal{R}P_{opt})$ directly; $C_f$ and the bandwidth follow.</li>
<li><strong>Analysis:</strong> the output, bandwidth and noise for the $R_f$ you entered.</li>
<li><strong>GBW:</strong> Brent’s method on the same forward model finds the gain-bandwidth product that gives the target −3 dB bandwidth with the chosen feedback-capacitor rule.</li>
</ul>
<p>The feedback capacitor is an answer unless “Entered value” is chosen; clicking ◎ on it switches between the two.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Reverse bias lowers $C_d$ (and so the noise gain and the bandwidth limit) at the cost of dark current; photovoltaic (0 V) mode has no dark current and suits precision DC work.</li>
<li>Femtofarad-level $C_f$ values are below a resistor’s own parasitic capacitance (about 0.05–0.2 pF): the real circuit is slower. Guard the summing node and keep it short.</li>
<li>The single-pole model ignores the op-amp’s higher poles, its 1/f noise and the input bias current. Near GBW, check against the data sheet or a simulation.</li>
<li>The largest SNR comes from the largest $R_f$ the swing allows: its current noise falls as $1/\\sqrt{R_f}$ while the signal grows as $R_f$.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>J. G. Graeme, <em>Photodiode Amplifiers: Op Amp Solutions</em>, McGraw-Hill, 1996, ch. 2–4.</li>
<li>Texas Instruments SBOA055A, “Compensate Transimpedance Amplifiers Intuitively,” application report, 1993, rev. 2005.</li>
<li>Texas Instruments SBOA268B, “Transimpedance Amplifier Circuit,” Analog Engineer’s Circuits, 2018/2024.</li>
<li>Texas Instruments data sheets SBOS291G (OPA380) and SBOS197F (OPA657); Vishay 81521 (BPW34); Hamamatsu KPIN1025E (S5971).</li>
</ul>`,
    },
  ],
};
