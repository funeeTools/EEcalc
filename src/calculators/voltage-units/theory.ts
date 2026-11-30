import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Voltage units — how this converter works',
    lead:
      'Type a voltage into the row of the unit you have; every other row is computed from it. SI-prefixed volts convert by exact powers of ten and the CGS units by their defined ratios. The page also gives the voltage as a level in dBV, dBµV and dBu.',
  },
  sections: [
    {
      title: 'Volts and SI prefixes',
      html: `<p>The volt is the SI unit of electric potential difference, $1\\ \\text{V} = 1\\ \\text{W/A}$. A value $x$ in unit $a$ becomes $x\\,s_a/s_b$ in unit $b$, where $s$ is the size of the unit in volts; powers of ten are applied exactly. Negative values are accepted: the sign is the polarity against the reference.</p>`,
    },
    {
      title: 'CGS units',
      html: `<p>The electromagnetic unit is exact, $1\\ \\text{abvolt} = 10^{-8}\\ \\text{V}$. The electrostatic unit follows from the speed of light $c$ in cm/s:</p>
$$1\\ \\text{statvolt} = c \\times 10^{-8}\\ \\text{V} = 299.792\\,458\\ \\text{V}$$
<p>NIST SP 811 lists it rounded to 299.7925 V. The 2019 SI revision changes these CGS correspondences by less than one part in 10⁹.</p>`,
    },
    {
      title: 'Voltage levels',
      html: `<p>A voltage is often given as a level relative to a reference voltage $V_0$:</p>
$$L_V = 20\\log_{10}\\frac{|V|}{V_0}$$
<p>with $V_0 = 1$ V for dBV, 1 µV for dBµV (EMC limits, receiver sensitivity) and $\\sqrt{0.6}$ V ≈ 0.7746 V for dBu (audio, the voltage of 1 mW in 600 Ω), so $\\text{dBu} = \\text{dBV} + 2.218$ and $\\text{dB}\\mu\\text{V} = \\text{dBV} + 120$. These stay voltages; levels of power such as dBm need an impedance and are on the dB converter page.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (3.3, 100u, 15k). The diagram puts the magnitude on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 1 (c), Table 4 (volt), Table 7 (SI prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.9 (abvolt, statvolt).</li>
</ol>`,
    },
  ],
};
