import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Wilkinson power divider — how this calculator works',
    lead:
      'A Wilkinson divider splits one input into two outputs that are matched at every port and isolated from each other, using two quarter-wave lines and one resistor. This page designs the equal or unequal divider from Pozar’s closed-form equations, sizes each line as microstrip on your substrate, and then solves the complete ideal 3-port at every frequency to show the input and output match, the split and the isolation, and the bandwidth over which they all meet a return-loss target.',
  },
  sections: [
    {
      title: 'Equal split',
      html: `<p>The input splits into two quarter-wave lines of impedance $\\sqrt{2}\\,Z_0$; their far ends are joined by a resistor $R = 2Z_0$ and continue to the output ports. Each arm transforms the output’s $Z_0$ up to $2Z_0$, and the two arms in parallel present $Z_0$ to the input. Driven from the input, the two arm ends are always at the same voltage, so no current flows in the resistor and the divider is lossless: each output gets half the power, $-3.01$ dB.</p>
<p>A signal entering port 2 is different. Half of it goes through the resistor straight to port 3; the other half travels through both arms (a half wavelength in total) and arrives at port 3 inverted. The two halves cancel, so at $f_0$ ports 2 and 3 are perfectly isolated and each output is matched. The power that would have reached port 3 is burnt in the resistor. This is the even/odd-mode analysis in Pozar §7.3.</p>`,
    },
    {
      title: 'Unequal split',
      html: `<p>For a power ratio $K^2 = P_3/P_2$ the arms and resistor become (Pozar §7.3)</p>
$$Z_{03} = Z_0\\sqrt{\\frac{1+K^2}{K^3}},\\qquad Z_{02} = K^2 Z_{03},\\qquad R = Z_0\\left(K + \\frac{1}{K}\\right)$$
<p>and the arms are designed to drive $R_2 = Z_0 K$ and $R_3 = Z_0/K$ rather than $Z_0$. A quarter-wave transformer on each output, $Z_{T2} = \\sqrt{Z_0 R_2}$ and $Z_{T3} = \\sqrt{Z_0 R_3}$, returns both ports to $Z_0$; the page draws them when "λ/4 transformers to Z₀" is selected. For example, a 50 Ω divider with $P_3/P_2 = 1/3$ needs $Z_{03} = 131.6$ Ω, $Z_{02} = 43.9$ Ω and $R = 115.5$ Ω, with $R_2 = 28.9$ Ω and $R_3 = 86.6$ Ω (Pozar example 7.4).</p>
<p>The split ratio is limited by what a line can be made: a 6 dB split already needs one arm near 2.4 $Z_0$, and above about 10 dB the high-impedance arm becomes a hair-thin microstrip. The page warns when a line is outside the 20–150 Ω that microstrip makes reliably.</p>`,
    },
    {
      title: 'Frequency response and bandwidth',
      html: `<p>The page does not use an approximate bandwidth formula. It builds the circuit — the two arms, the resistor and any output transformers, all as lossless lines that are $\\lambda/4$ at $f_0$ — and solves it by nodal analysis at each frequency. A line of impedance $Z$ and electrical length $\\theta = \\tfrac{\\pi}{2} f/f_0$ between two nodes is the admittance matrix</p>
$$\\mathbf{Y} = \\frac{1}{Z}\\begin{bmatrix} -j\\cot\\theta & j/\\sin\\theta \\\\ j/\\sin\\theta & -j\\cot\\theta \\end{bmatrix}$$
<p>With each port terminated in its reference impedance, the port voltages give the full S-matrix. The graph shows the input match $S_{11}$, the transmission $S_{21}$ and $S_{31}$, the isolation $S_{23}$ and the output matches $S_{22}$, $S_{33}$. The bandwidth is the frequency range around $f_0$ in which the input return loss, both output return losses and the isolation all meet the target; the Results list each one separately. An equal single-section divider holds 20 dB on all four over about 36 % of $f_0$. The output transformers of an unequal divider narrow its band.</p>
<p>Rounding the resistor to an E-series value leaves the split and the input match unchanged (no current flows in it from the input) but limits the isolation and the output match at $f_0$; the page uses the rounded value in the response.</p>`,
    },
    {
      title: 'Lines on the board',
      html: `<p>Each line’s width comes from the Hammerstad–Jensen microstrip equations (with their copper-thickness correction), solved for the wanted impedance, and its quarter-wave length from the Kirschning–Jansen effective permittivity at $f_0$: $\\ell = c / (4 f_0 \\sqrt{\\varepsilon_{eff}})$. Arms of different impedance have different widths and therefore different $\\varepsilon_{eff}$, so in an unequal divider the arms are different lengths. The Tables tab lists every line.</p>
<p>What the ideal response leaves out: the T-junction at the input, the pads and parasitics of the resistor (keep it small, e.g. 0402, and the arm ends close together), conductor and dielectric loss (a few tenths of a dB on FR-4 at a few GHz) and coupling between the arms when they are bent close together. At high frequencies, or on thick substrates, a full-wave simulation of the layout is the usual final step.</p>`,
    },
    {
      title: 'Broadband versions',
      html: `<p>Cascading quarter-wave sections, each with its own resistor, widens the band (Cohn’s multi-section hybrid). The section impedances and resistors come from published tables or numerical optimisation; this page covers the single-section divider only.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §7.3 and §4.4.</li>
<li>E. J. Wilkinson, “An N-Way Hybrid Power Divider”, <em>IRE Trans. Microwave Theory Tech.</em>, vol. 8, no. 1, pp. 116–118, Jan. 1960.</li>
<li>S. B. Cohn, “A Class of Broadband Three-Port TEM-Mode Hybrids”, <em>IEEE Trans. Microwave Theory Tech.</em>, vol. 16, no. 2, pp. 110–116, Feb. 1968.</li>
<li>E. Hammerstad, Ø. Jensen, “Accurate Models for Microstrip Computer-Aided Design”, <em>IEEE MTT-S Int. Microwave Symp. Digest</em>, 1980, pp. 407–409.</li>
<li>M. Kirschning, R. H. Jansen, “Accurate Model for Effective Dielectric Constant of Microstrip with Validity up to Millimetre-Wave Frequencies”, <em>Electronics Letters</em>, vol. 18, no. 6, pp. 272–273, 1982.</li>
</ul>`,
    },
  ],
};
