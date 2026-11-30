import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Length units — how this converter works',
    lead:
      'Type a length into the row of the unit you have; every other row is computed from it. SI prefixes are exact powers of ten and every inch-based unit is an exact multiple of 25.4 mm, so mil ↔ mm and in ↔ mm conversions carry no rounding. The copper-weight row is the one trade convention on the page.',
  },
  sections: [
    {
      title: 'The metre and the inch',
      html: `<p>The metre is defined through the speed of light: it is the distance light travels in vacuum in $1/299\\,792\\,458$ s. Since 1959 the inch is defined from it,</p>
$$1\\ \\text{in} = 25.4\\ \\text{mm},\\quad 1\\ \\text{mil} = 0.001\\ \\text{in} = 25.4\\ \\mu\\text{m},\\quad 1\\ \\mu\\text{in} = 25.4\\ \\text{nm}$$
$$1\\ \\text{ft} = 0.3048\\ \\text{m},\\quad 1\\ \\text{yd} = 0.9144\\ \\text{m},\\quad 1\\ \\text{mi} = 1609.344\\ \\text{m},\\quad 1\\ \\text{nmi} = 1852\\ \\text{m}$$
<p>all exact (NIST SP 811, Appendix B). A mil (or thou) is a thousandth of an inch, not a millimetre: 10 mil = 0.254 mm. The ångström, $1\\ \\text{Å} = 10^{-10}$ m, is still used for thin films and atomic spacings. The US survey foot, 1200/3937 m, differs from the international foot by 2 parts per million and is used only for land surveys; it is not on this page.</p>`,
    },
    {
      title: 'Copper weight (oz) on PCBs',
      html: `<p>PCB copper is specified as a weight per area: “1 oz copper” is one avoirdupois ounce spread over one square foot,</p>
$$1\\ \\text{oz/ft}^2 = \\frac{28.349\\,523\\,125\\ \\text{g}}{0.092\\,903\\,04\\ \\text{m}^2} = 305.152\\ \\text{g/m}^2$$
<p>which is exact. Turning it into a thickness needs the density of the foil, $t = m''/\\rho$, and that is where the convention enters: the trade figure is 1 oz ≈ 1.37 mil ≈ 34.8 µm, used here as 34.79 µm (the same value as the copper-thickness unit elsewhere on this site). Pure copper at 8.96 g/cm³ would give 34.1 µm, so treat the row as nominal to a few per cent. Finished boards also differ from the nominal foil after etching and plating; the fabricator's stack-up gives the real thickness.</p>`,
    },
    {
      title: 'Electrical length',
      html: `<p>For signal work the useful companion of a length is the time a wave takes to cross it. In vacuum (and very nearly in air)</p>
$$t = \\frac{L}{c},\\qquad c = 299\\,792\\,458\\ \\text{m/s}$$
<p>about 3.34 ns per metre, or 85 ps per inch. On a PCB trace or coaxial cable the wave is slower by the square root of the effective permittivity (roughly half the speed on FR-4); use the transmission-line pages for that. The page also shows the frequency whose free-space wavelength equals the length, $f = c/L$.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (1.6, 2.5m, 10k). The diagram places the length on a log scale of SI prefixes; the graph shows the light travel time across a range of lengths with this one marked.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 1 (c), Table 2 (metre), Table 7 (SI prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.8 and B.9 (length; ounce avoirdupois; footnote on the US survey foot).</li>
</ol>`,
    },
  ],
};
