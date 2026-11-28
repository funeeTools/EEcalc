import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Power supply ripple filter — how this calculator works',
    lead:
      'A small RC, LC or ferrite-bead + C filter between a switching regulator and a sensitive load (ADC, PLL, analog front end). The page splits the switcher’s ripple into its harmonics, passes each through the exact transfer function of the filter, including the capacitor’s ESR and ESL, the source resistance and the load, and rebuilds the output waveform to read its peak-to-peak ripple. It sizes C, L or R for a target ripple, shows the resonance peak and how to damp it, and gives the DC drop and loss.',
  },
  sections: [
    {
      title: 'Transfer function',
      html: `<p>The switcher is a ripple source with output resistance $R_{src}$. The series element $Z_s$ and the shunt branch $Z_{sh}$ (capacitor in parallel with the load) form a divider:</p>
$$H(f) = \\frac{Z_{sh}}{R_{src} + Z_s + Z_{sh}},\\qquad Z_{sh} = \\big(ESR + j\\omega ESL + \\tfrac{1}{j\\omega C}\\big)\\,\\|\\,R_{load}$$
<p>with $Z_s = R$ (RC), $Z_s = R_{dc} + j\\omega L$ (LC), or for a ferrite bead the equivalent circuit bead makers fit to their impedance curves:</p>
$$Z_{bead} = R_{DC} + \\big(j\\omega L_b \\,\\|\\, R_{ac} \\,\\|\\, \\tfrac{1}{j\\omega C_{par}}\\big)$$
<p>A resistive load $R_{load} = V_{DC}/I_{load}$ damps the filter. A regulated load (LDO, digital IC) draws a constant current, has a high incremental impedance, and leaves the resonance undamped. That is the worst case.</p>`,
    },
    {
      title: 'Ripple harmonics and the output waveform',
      html: `<p>For a ripple of peak-to-peak value $V_{pp}$ at $f_{sw}$, the odd harmonics have amplitudes</p>
$$\\text{parabolic: } a_n = \\frac{16V_{pp}}{\\pi^3 n^3},\\quad \\text{triangle: } a_n = \\frac{4V_{pp}}{\\pi^2 n^2},\\quad \\text{square: } a_n = \\frac{2V_{pp}}{\\pi n},\\quad \\text{sine: } a_1 = \\frac{V_{pp}}{2}$$
<p>Which shape fits depends on what dominates the switcher’s output ripple. With ceramic output capacitors it is the charge ripple, the integral of the triangular capacitor current: a chain of parabolas with $V_{pp} = \\Delta I_L/(8f_{sw}C)$. With a high-ESR capacitor it is $\\Delta I_L\\cdot ESR$, a triangle. A square wave comes from ESL steps or from a boost’s pulsed output current through ESR. For the same $V_{pp}$, the triangle and square have stronger harmonics, so they are conservative.</p>
<p>The page multiplies each harmonic by $|H(nf_{sw})|$, shifts it by $\\angle H$, and sums 32 odd harmonics over one period to get the output waveform. The peak-to-peak value is then refined exactly on the continuous sum. Above the corner an LC filter falls at 40 dB per decade, so the output is almost a pure sine at $f_{sw}$, with a peak-to-peak value close to $2a_1|H(f_{sw})|$. With a square input, or with ESL in the capacitor, the higher harmonics still matter.</p>`,
    },
    {
      title: 'Resonance and damping',
      html: `<p>An LC (or bead + C) filter resonates at</p>
$$f_0 = \\frac{1}{2\\pi\\sqrt{LC}},\\qquad R_0 = \\sqrt{L/C}$$
<p>With a low-ESR ceramic capacitor and a constant-current load, $Q \\approx R_0/(ESR + R_{dc} + R_{src})$ can be 10–100. Ripple or load steps near $f_0$ are then <em>amplified</em>, and the page reports this as the resonance peak above the DC gain. Ferrite-bead filters are prone to it, because the bead is almost a pure inductor at the low frequencies where it resonates with a large capacitor. Two remedies:</p>
<ul>
<li>A series resistance of about $R_0$ in the capacitor branch gives $Q \\approx 1$. A polymer or electrolytic capacitor in parallel provides it through its ESR.</li>
<li>A damping leg (an input on this page): $C_d = nC$ in series with $R_{d,opt} = R_0\\sqrt{(2+n)(4+3n)/(2n^2(4+n))}$ (Erickson and Maksimović §10.4.1), which costs no DC power. For $n = 4$, $R_d \\approx 0.61R_0$. The default uses $n = 10$, a 10–22 µF polymer part, which keeps the peak below 3 dB.</li>
</ul>
<p>Keep $f_0$ well below $f_{sw}$, at least a factor of 3–10, so the switching ripple sits on the falling slope and not on the peak.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Click ◎ on $C$, $L$ (LC only) or $R$ (RC only). The page sweeps the part over its whole range, finds every value where the peak-to-peak output ripple equals the target, and takes the smallest one on a falling branch, where a larger part gives less ripple. Below resonance a larger part can briefly <em>raise</em> the ripple, so a value on the rising side would not be robust. The answer is rounded up to the chosen E-series, with the ripple that part gives. If no value reaches the target, the page names the floor (ESR, ESL, DC resistance) and the best ripple it found.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Ceramic capacitors lose much of their capacitance at DC bias, so enter the derated value. Their ESR is so low that they ring.</li>
<li>Ferrite-bead inductance falls with DC current, often by half at the rated current. Read $L_b$ from the data-sheet impedance curve at your load current, or from the bead’s DC-bias curve.</li>
<li>The RC filter drops $I_{load}R$. It suits low-current references and bias rails, not power rails.</li>
<li>The switcher’s output ripple usually also has fast spikes from the switching edges (ESL of the output capacitor). They are not in the triangle or square model. A bead or a small capacitor close to the load handles them.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. W. Erickson, D. Maksimović, <em>Fundamentals of Power Electronics</em>, 2nd ed., Kluwer, 2001, ch. 2 (ripple) and ch. 10 (LC filter resonance and R–C damping, §10.4.1).</li>
<li>Analog Devices, AN-1368 “Ferrite Bead Demystified” (bead equivalent circuit, LC resonance with a bead and damping).</li>
<li>Murata, TDK and Würth Elektronik ferrite-bead data and equivalent-circuit models (R_DC + L ∥ R ∥ C).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 11 (digital circuit power distribution and decoupling).</li>
<li>E. Kreyszig, <em>Advanced Engineering Mathematics</em>, Wiley, ch. 11 (Fourier series of square and triangle waves).</li>
</ul>`,
    },
  ],
};
