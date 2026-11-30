import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Inductance units — how this converter works',
    lead:
      'Type an inductance into the row of the unit you have; every other row is computed from it. SI-prefixed henries convert by exact powers of ten and the CGS units by their defined ratios. The page also gives the reactance at a few frequencies and plots it.',
  },
  sections: [
    {
      title: 'Henries and SI prefixes',
      html: `<p>The henry is the SI unit of inductance, $1\\ \\text{H} = 1\\ \\text{Wb/A} = 1\\ \\text{V·s/A}$: one henry produces one volt when the current changes by one ampere per second. Values from picohenries (package parasitics) to henries (mains chokes) are common, so a value $x$ in unit $a$ becomes $x\\,s_a/s_b$ in unit $b$ with exact powers of ten.</p>`,
    },
    {
      title: 'CGS units',
      html: `<p>The electromagnetic unit is exact, $1\\ \\text{abhenry} = 10^{-9}\\ \\text{H} = 1\\ \\text{nH}$; in Gaussian units an inductance is also given in centimetres, and 1 cm is 1 abhenry. The electrostatic unit follows from the speed of light $c$ in cm/s:</p>
$$1\\ \\text{stathenry} = c^2 \\times 10^{-9}\\ \\text{H} = 8.987\\,551\\,787 \\times 10^{11}\\ \\text{H}$$
<p>NIST SP 811 lists it rounded to 8.987 552 × 10¹¹ H. The 2019 SI revision changes these CGS correspondences by less than one part in 10⁹.</p>`,
    },
    {
      title: 'Reactance',
      html: `<p>An inductance $L$ at frequency $f$ has the reactance</p>
$$X_L = 2\\pi f L$$
<p>which rises by a decade per decade of frequency. The page lists it at 1 kHz and 1 MHz and gives the frequency where it reaches 50 Ω. Real inductors stop following this line above their self-resonance, where the winding capacitance takes over (see the capacitance page for $X_C$).</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (10u, 4n7, 2.2e-3). The diagram puts the value on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 1 (c), Table 4 (henry), Table 7 (SI prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.9 (abhenry, stathenry).</li>
</ol>`,
    },
  ],
};
