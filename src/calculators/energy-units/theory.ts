import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Energy units — how this converter works',
    lead:
      'Type an energy into the row of the unit you have; every other row is computed from it. Every unit on the page is defined exactly in joules, so the ratios carry no rounding. The battery rows turn a capacity in mAh into an energy, which is only possible at a stated voltage.',
  },
  sections: [
    {
      title: 'Joules, watt hours and the electronvolt',
      html: `<p>The joule is the SI unit of energy, $1\\ \\text{J} = 1\\ \\text{N·m} = 1\\ \\text{W·s}$. With the hour defined as 3600 s,</p>
$$1\\ \\text{Wh} = 3600\\ \\text{J},\\qquad 1\\ \\text{kWh} = 3.6\\ \\text{MJ}$$
<p>The electronvolt is the energy an electron gains across one volt. Since the 2019 revision of the SI the elementary charge is fixed exactly, so</p>
$$1\\ \\text{eV} = 1.602\\,176\\,634 \\times 10^{-19}\\ \\text{J}$$
<p>exactly (NIST SP 811 of 2008 still lists the older measured value rounded to 1.602 176 × 10⁻¹⁹ J).</p>`,
    },
    {
      title: 'Calories and the Btu',
      html: `<p>There are several calories. The page carries the two defined ones and labels them:</p>
$$1\\ \\text{cal}_{\\text{th}} = 4.184\\ \\text{J},\\qquad 1\\ \\text{cal}_{\\text{IT}} = 4.1868\\ \\text{J}$$
<p>The thermochemical calorie is used in chemistry; the International Table calorie (1956) in engineering steam and heat tables. The food “Calorie” is a kilocalorie, usually the IT one. The International Table British thermal unit follows from the IT calorie and the pound, $1\\ \\text{Btu}_{\\text{IT}} = 1055.055\\,852\\,62\\ \\text{J}$ exactly (NIST SP 811, footnote 9). Older “mean” and temperature-specific calories and Btus differ in the fourth digit and are not on the page.</p>
<p>The foot-pound-force is mechanical work, $1\\ \\text{ft·lbf} = 0.3048\\ \\text{m} \\times 4.448\\,221\\,615\\,260\\,5\\ \\text{N} = 1.355\\,817\\,948\\ \\text{J}$, and the erg is the CGS unit, $10^{-7}$ J.</p>`,
    },
    {
      title: 'Battery capacity in mAh is a charge',
      html: `<p>A capacity in milliamp hours is an amount of charge: $1\\ \\text{mAh} = 10^{-3}\\ \\text{A} \\times 3600\\ \\text{s} = 3.6\\ \\text{C}$. It becomes an energy only through the voltage at which that charge is delivered,</p>
$$E = Q\\,V,\\qquad E_{\\text{Wh}} = \\frac{Q_{\\text{mAh}}\\,V}{1000}$$
<p>A cell's voltage falls during discharge, so the right $V$ is the average over the discharge, which is close to the nominal voltage on the label (3.6–3.7 V for Li-ion). A 3000 mAh, 3.6 V cell holds about 10.8 Wh. A power bank's “20 000 mAh” is quoted at the cell voltage, not at its 5 V USB output, and conversion losses reduce what reaches the load further; see the battery-life page for run times.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead; ◎ on the capacity row makes it the input, and the energy then follows the battery voltage. The diagram places the energy on a log scale of SI prefixes; the graph shows how long the energy lasts at a constant power, $t = E/P$, marked at 1 W.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 4 (joule), Table 7 (prefixes), Table 8 (hour, electronvolt).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Table 10 (erg) and Appendix B.8–B.9 (energy; footnotes 9 and 23).</li>
</ol>`,
    },
  ],
};
