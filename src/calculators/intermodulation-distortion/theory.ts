import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Intermodulation distortion — how this calculator works',
    lead:
      'Two tones through a weakly non-linear stage produce products at sums and differences of their frequencies. This page gives the frequency and level of every product up to third order from the second- and third-order intercept points, finds the intercept from a measured two-tone test or the largest drive for an IM3 limit, and gives the spurious-free dynamic range against the noise floor.',
  },
  sections: [
    {
      title: 'Where the products come from',
      html: `<p>Write the stage as a memoryless power series $y = a_1 x + a_2 x^2 + a_3 x^3$ and drive it with two equal tones $x = A\\cos\\omega_1 t + A\\cos\\omega_2 t$. Expanding the square and the cube gives, besides the amplified tones $a_1 A$:</p>
<ul>
<li>second order: $a_2 A^2$ at $f_1 + f_2$ and $|f_2 - f_1|$ (IM2), and $a_2 A^2/2$ at $2f_1$ and $2f_2$, so the harmonics are 6.0 dB below IM2;</li>
<li>third order: $\\tfrac34 a_3 A^3$ at $2f_1 - f_2$, $2f_2 - f_1$, $2f_1 + f_2$ and $2f_2 + f_1$ (IM3), and $\\tfrac14 a_3 A^3$ at $3f_1$, $3f_2$, 9.5 dB below IM3.</li>
</ul>
<p>The products at $2f_1 - f_2$ and $2f_2 - f_1$ are the troublesome ones: with closely spaced tones they sit one spacing outside the pair, inside the same channel or filter passband, where no filter can remove them. The others land near DC or near the harmonics and a narrowband stage filters them, but a wideband or direct-conversion receiver sees the second-order ones too.</p>`,
    },
    {
      title: 'Intercept points',
      html: `<p>In decibels the tones rise 1 dB per dB of input, IM2 2 dB per dB and IM3 3 dB per dB. Extrapolating the straight lines, they meet at the intercept points; referred to the input (IIP) or the output (OIP $=$ IIP $+ G$). For a per-tone input $P_{in}$ (all in dBm):</p>
$$P_{IM3} = 3P_{in} - 2\\,\\mathrm{IIP3} \\qquad \\mathrm{IM3\\,(dBc)} = -2\\,(\\mathrm{IIP3} - P_{in})$$
$$P_{IM2} = 2P_{in} - \\mathrm{IIP2} \\qquad \\mathrm{IM2\\,(dBc)} = -(\\mathrm{IIP2} - P_{in})$$
<p>The ratio of product to tone (dBc) is the same at the input and the output. Lowering each tone by 1 dB improves IM3 by 2 dB and IM2 by 1 dB. The intercept is an extrapolation: a real device saturates long before its products reach the tones. The lines are only valid well below compression, so the page warns when the tones come within 3 dB of the estimated compression point.</p>`,
    },
    {
      title: 'IP3 from a two-tone test, and compression',
      html: `<p>A two-tone measurement reads the tone and the IM3 product at the output; their difference $\\Delta_{IM}$ (dB, positive) gives</p>
$$\\mathrm{OIP3} = P_{out} + \\frac{\\Delta_{IM}}{2} \\qquad \\mathrm{IIP3} = P_{in} + \\frac{\\Delta_{IM}}{2}$$
<p>(type $-\\Delta_{IM}$ as the IM3 level in dBc and click ◎ on IP3). Measure where IM3 is −40 to −70 dBc and check that it moves 2 dB per dB of drive; if it does not, the stage is too close to compression or too close to the analyser’s own floor.</p>
<p>For the same cubic series the gain compresses by 1 dB when $\\tfrac34 |a_3/a_1| A^2 = 1 - 10^{-1/20}$, which puts the single-tone input compression point $10\\log_{10}(1 - 10^{-1/20}) = -9.6$ dB below IIP3. The page shows this only as an estimate: real amplifiers compress through higher-order terms and their bias, and typically measure 10–15 dB below IIP3.</p>`,
    },
    {
      title: 'Noise floor and spurious-free dynamic range',
      html: `<p>The input-referred noise floor in the noise bandwidth $B$ is $N = -174\\ \\mathrm{dBm/Hz} + \\mathrm{NF} + 10\\log_{10}B$ (at $T_0 = 290$ K). The spurious-free dynamic range is the span between the noise floor and the tone level that puts the IM3 products exactly at that floor:</p>
$$\\mathrm{SFDR}_3 = \\tfrac23\\,(\\mathrm{IIP3} - N) \\qquad P_{in,SFDR} = \\frac{2\\,\\mathrm{IIP3} + N}{3}$$
$$\\mathrm{SFDR}_2 = \\tfrac12\\,(\\mathrm{IIP2} - N)$$
<p>The second graph plots the ratio of a tone to the noise plus IM3 power in one channel. It rises 1 dB per dB while noise dominates and falls 2 dB per dB once IM3 dominates; its peak, 2.8 dB below the SFDR, is 1 dB below the SFDR drive, where IM3 is 3 dB under the noise.</p>`,
    },
    {
      title: 'Solving and the band check',
      html: `<p>IM3 is the result by default. Click ◎ on IP3 to get the intercept from a measured IM3 level, or on the input power to get the largest tone power that keeps IM3 at a limit: $P_{in} = \\mathrm{IIP3} + \\mathrm{IM3}/2$. Both are exact inverses of the same line. With a band enabled, every product inside it is listed and coloured red when it is above the noise floor.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Powers are per tone. The two-tone composite is 3 dB higher, and its peak envelope power 6 dB higher, which is what drives compression.</li>
<li>A receiver’s IIP3 is set by its last stages, its noise figure by its first: see the <a href="#/rf/noise-figure-cascade">cascaded noise figure and IP3</a> page for a chain of stages.</li>
<li>Memory effects (bias networks, thermal time constants) make IM3 asymmetric and depend on the tone spacing; measure at the spacing your signals have.</li>
<li>Products of order five and higher, and the cross-modulation of one tone by the other, are not included.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>B. Razavi, <em>RF Microelectronics</em>, 2nd ed., Prentice Hall, 2012, §2.2 (non-linearity, compression, intermodulation, IP2 and IP3).</li>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §10.2 (intermodulation, intercept points, dynamic range).</li>
</ol>`,
    },
  ],
};
