import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'EMI filter LC — how this calculator works',
    lead:
      'A single low-pass section (LC, CL, π or T) between a resistive noise source and a resistive load. The page solves the whole circuit with chain (ABCD) matrices, including the inductor’s DC resistance and winding capacitance and the capacitor’s ESR and ESL, and reports the insertion loss, the corner frequency, the resonance peak and the output impedance. It sizes L or C for a target insertion loss at one frequency and sizes an R–C damping leg.',
  },
  sections: [
    {
      title: 'Insertion loss in a source/load system',
      html: `<p>Each part is a two-port: a series impedance $Z$ has $\\begin{bmatrix}1 & Z\\\\ 0 & 1\\end{bmatrix}$, a shunt admittance $Y$ has $\\begin{bmatrix}1 & 0\\\\ Y & 1\\end{bmatrix}$, and the section is their product from the source side. With source resistance $R_s$ and load $R_l$ the insertion loss (the load voltage without the filter over the load voltage with it, as CISPR 17 defines it) is</p>
$$IL = 20\\log_{10}\\left|\\frac{A R_l + B + C R_s R_l + D R_s}{R_s + R_l}\\right|$$
<p>The parts are $Z_L = (R_{dc} + j\\omega L)\\,\\|\\,1/(j\\omega C_p)$ for each inductor and $Z_C = ESR + j\\omega\\,ESL + 1/(j\\omega C)$ for each capacitor. The π uses two capacitors $C$, the T two inductors $L$.</p>
<p>The terminations matter as much as the parts. A shunt capacitor only works if its impedance is well below the impedances on either side of it, and a series inductor only if its impedance is well above them. So the inductor goes toward the low-impedance side (a switching converter, about 0.1 Ω) and the capacitor toward the high-impedance side (a LISN, 50 Ω). The page warns when the mirror-image arrangement of the same parts would give 6 dB more.</p>`,
    },
    {
      title: 'Corner frequency, Q and the resonance peak',
      html: `<p>The pair $L$, $C$ has</p>
$$f_0 = \\frac{1}{2\\pi\\sqrt{LC}},\\qquad R_0 = \\sqrt{L/C}$$
<p>Above $f_0$ each reactive part adds about 20 dB per decade: 40 dB/decade for LC, 60 dB/decade for π and T, until a parasitic takes over. For the two-part sections with ideal parts the denominator of the transfer function is second order, and</p>
$$Q_{LC} = \\frac{\\sqrt{LC\\,R_l(R_s+R_l)}}{L + R_sR_lC}\\quad(L\\text{ toward the source}),$$
<p>with $R_s$ and $R_l$ swapped in the numerator for CL. A low-impedance source feeding a high-impedance load gives a high $Q$: near $f_0$ the filter then <em>amplifies</em> noise, shown as a resonance peak above the low-frequency gain. The page finds the peak on the full circuit (parasitics and damping included).</p>`,
    },
    {
      title: 'Damping: the R–C leg',
      html: `<p>A resistor $R_d$ in series with a blocking capacitor $C_d = nC$, across the load-side capacitor, damps the resonance without dissipating DC power. With a stiff source, Erickson and Maksimović (after Middlebrook) give the resistor that minimises the peak output impedance and the peak it leaves:</p>
$$R_{d,opt} = R_0\\sqrt{\\frac{(2+n)(4+3n)}{2n^2(4+n)}},\\qquad \\|Z_o\\|_{mm} = R_0\\frac{\\sqrt{2(2+n)}}{n},\\qquad f_m = f_0\\sqrt{\\frac{2}{2+n}}$$
<p>These formulas are for a section that ends in a capacitor (LC, π). CL and T end in an inductor, so with the source shorted their output impedance keeps rising with frequency; the page then shows no peak and uses the same $R_d$ only as a starting value. For $n = 4$: $R_d \\approx 0.61R_0$ and the peak is $0.87R_0$. Both were checked here by a numerical minimax search over $R_d$. The output impedance matters when the load is a switching converter: its negative input resistance can oscillate with a high, undamped filter peak (see the Differential Mode Filter page). An electrolytic capacitor’s own ESR often serves as $R_d$.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Click ◎ on $L$ or $C$. The page sweeps the value from 1 nH to 1 H (or 1 pF to 100 mF), finds every value where the insertion loss at $f$ equals the target, and takes the smallest one on a rising branch, where more $L$ or $C$ gives more loss. Near a resonance a smaller value can also hit the target on the falling side of a peak, but it is not a robust design. The solved value is then rounded up and down to the chosen E-series, with the insertion loss of each. If no value reaches the target, the page says how much the filter can give at most and what limits it (ESL, winding capacitance, terminations).</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Ceramic capacitors lose much of their capacitance at DC bias. Enter the derated value.</li>
<li>Above a few MHz the capacitor’s ESL and the inductor’s winding capacitance, not $L$ and $C$, set the attenuation. Use small capacitors close to the connector and short ground connections, or add a second stage.</li>
<li>Resistive terminations are a model. A real LISN is 50 Ω only above about 1 MHz, and noise sources are reactive, so real attenuation can be lower. CISPR 17 adds the 0.1 Ω / 100 Ω cases for this reason.</li>
<li>Check the inductor’s saturation current against the peak DC plus ripple current. A saturated core loses its inductance.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. W. Erickson, D. Maksimović, <em>Fundamentals of Power Electronics</em>, 2nd ed., Kluwer, 2001, ch. 10 (input filter design, R–C parallel damping, §10.4.1).</li>
<li>R. D. Middlebrook, “Input filter considerations in design and application of switching regulators,” IEEE IAS Annual Meeting, 1976.</li>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §4.4 (ABCD matrices).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 4 (balancing and filtering, impedance mismatch) and ch. 13 (conducted emissions).</li>
<li>CISPR 17:2011, <em>Methods of measurement of the suppression characteristics of passive EMC filtering devices</em> (insertion-loss definition, 50 Ω and 0.1 Ω/100 Ω systems).</li>
</ul>`,
    },
  ],
};
