import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Baluns and impedance transformers — how this calculator works',
    lead:
      'This page designs the common ways of matching one resistance to another and of feeding a balanced load from unbalanced cable: quarter-wave line transformers (one to four sections), the Guanella and Ruthroff transmission-line transformers wound on ferrite, the half-wave coax balun, the quarter-wave sleeve balun and the wound transformer. For each it gives the dimensions or turns, and solves the ideal equivalent circuit exactly over frequency to show the match and the band where it meets your return-loss target.',
  },
  sections: [
    {
      title: 'Quarter-wave and multi-section transformers',
      html: `<p>A line a quarter wavelength long transforms a load $Z_L$ into $Z_1^2/Z_L$, so a section of $Z_1 = \\sqrt{Z_S Z_L}$ matches the two exactly at $f_0$. Away from $f_0$ the match degrades; for a maximum tolerated reflection $\\Gamma_m$ the fractional bandwidth of one TEM section is (Pozar §5.5)</p>
$$\\frac{\\Delta f}{f_0} = 2 - \\frac{4}{\\pi}\\cos^{-1}\\!\\left[\\frac{\\Gamma_m}{\\sqrt{1-\\Gamma_m^2}}\\,\\frac{2\\sqrt{Z_S Z_L}}{|Z_L - Z_S|}\\right]$$
<p>Several sections in cascade widen the band. The <b>binomial</b> design is maximally flat at $f_0$: $\\ln(Z_{n+1}/Z_n) \\approx 2^{-N}\\binom{N}{n}\\ln(Z_L/Z_S)$. The <b>Chebyshev</b> design trades flatness for bandwidth, rippling up to $\\Gamma_m$ across the band edge $\\theta_m$ with $\\sec\\theta_m = \\cosh[\\tfrac{1}{N}\\cosh^{-1}|\\ln(Z_L/Z_S)/2\\Gamma_m|]$ and $\\Delta f/f_0 = 2 - 4\\theta_m/\\pi$ (Pozar §5.6–5.7). For 50 → 100 Ω with $\\Gamma_m = 0.05$ and three sections, binomial gives 54.5, 70.7, 91.7 Ω (about 70 % bandwidth) and Chebyshev 57.5, 70.7, 87.0 Ω (about 100 %).</p>
<p>These design formulas are small-reflection approximations. The page then cascades the actual lines exactly — $Z_{in} = Z\\,(Z_L + jZ\\tan\\theta)/(Z + jZ_L\\tan\\theta)$ section by section — and reports the band from that exact response, beside the formula’s value. The physical length of each section is $\\lambda/4 = VF\\cdot c/(4f_0)$.</p>`,
    },
    {
      title: 'Transmission-line transformers (Guanella, Ruthroff)',
      html: `<p>Wound on a ferrite core, a short two-wire line or coax carries the signal as a transmission line while the winding’s inductance chokes any current that is not the line’s own (common-mode current). Connected in different ways, one or two lines give fixed ratios over decades of bandwidth.</p>
<ul><li><b>Guanella 1:1 current balun</b>: one line between the unbalanced source and a balanced load; it forces equal and opposite currents in the two load terminals. Best line impedance $Z_c = \\sqrt{Z_S Z_L}$.</li>
<li><b>Guanella 1:4</b>: two lines with their inputs in parallel and outputs in series, so each line works between $Z_S\\cdot 2$ and $Z_L/2$; $Z_{in} = \\tfrac12 Z_{line}(\\ell; Z_L/2)$ with the optimum $Z_c = \\sqrt{Z_S Z_L} = 2Z_S$. With the optimum line the two paths have equal delay and the ideal transformer has no upper frequency limit.</li>
<li><b>Ruthroff 1:4</b> (unun): the line’s input voltage is added to its own delayed output. Solving the line equations with that connection gives the input impedance; at low frequency it is $Z_L/4$, and as the line grows electrically long the delayed and direct voltages no longer add in phase, which limits the upper frequency even with the optimum $Z_c = Z_L/2$. Ruthroff (1959) analysed this connection.</li></ul>
<p>The low-frequency limit comes from the winding inductance $L_w = A_L N^2$. In the Ruthroff connection the lower winding sits directly across the input, so it shunts the source and the response rolls off below $f_c = (Z_S\\,\\|\\,Z_L/4)/(2\\pi L_w)$; the page includes it in the response. A Guanella balun driving a floating balanced load passes only line current, so its match does not depend on $L_w$; there the winding reactance is the choking impedance against common-mode current, shown at $f_0$. The models assume an ideal lossless line and an ideal core: winding capacitance, core loss and lead lengths lower the real upper limit, and the page warns when the line exceeds about λ/8.</p>`,
    },
    {
      title: 'Coaxial baluns',
      html: `<p><b>Half-wave 4:1 balun.</b> A loop of coax a half wavelength long (electrical length, so $\\ell = VF\\cdot c/(2f_0)$) connects one balanced terminal to the other, with both shields bonded. The loop inverts the voltage, so the load sees $+V$ and $-V$: the voltage across it is doubled and the input impedance is $Z_L/4$. The loop’s cable impedance does not matter at $f_0$ but sets how fast the match degrades away from it. The page solves the loop and load exactly: 75 Ω coax feeding a 300 Ω folded dipole is the classic use.</p>
<p><b>Quarter-wave sleeve (bazooka) balun.</b> A metal tube over the last quarter wave of the coax, shorted to the shield at its far end, forms a shorted coaxial stub between the shield’s outer surface and the tube. Its impedance $Z_{cm} = jZ_s\\tan\\beta\\ell$, with $Z_s = (\\eta_0/2\\pi\\sqrt{\\varepsilon_r})\\ln(D/d)$, is very high near $f_0$ and chokes the current that would otherwise flow back down the outside of the shield. It is 1:1 and narrowband; the page gives its length and the band where $|Z_{cm}|$ exceeds your choking target.</p>`,
    },
    {
      title: 'Wound transformer',
      html: `<p>A conventional flux-coupled transformer with $N_p$ and $N_s$ turns transforms impedance by the square of its turns ratio, so matching needs $n = N_s/N_p = \\sqrt{Z_L/Z_S}$. Its primary (magnetising) inductance $L_p$ shunts the source; with the reflected load $Z_L/n^2$ the low-frequency corner is $f_c = (Z_S\\,\\|\\,Z_L/n^2)/(2\\pi L_p)$. Leakage inductance and winding capacitance limit the high frequencies; they depend on the winding and are not modelled. With a centre-tapped or isolated secondary the same transformer is a balun.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §5.4–5.7 (quarter-wave, binomial and Chebyshev transformers).</li>
<li>G. Guanella, “Novel Matching Systems for High Frequencies”, <em>Brown Boveri Review</em>, vol. 31, pp. 327–329, Sept. 1944.</li>
<li>C. L. Ruthroff, “Some Broad-Band Transformers”, <em>Proc. IRE</em>, vol. 47, no. 8, pp. 1337–1342, Aug. 1959.</li>
<li>J. Sevick, <em>Transmission Line Transformers</em>, 4th ed., Noble Publishing, 2001.</li>
<li>W. L. Stutzman, G. A. Thiele, <em>Antenna Theory and Design</em>, 3rd ed., Wiley, 2013 (baluns).</li>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 4th ed., Wiley, 2016, §9.7 (baluns).</li>
</ul>`,
    },
  ],
};
