import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Current units — how this converter works',
    lead:
      'Type a current into the row of the unit you have; every other row is computed from it. SI-prefixed amperes convert by exact powers of ten and the CGS units by their defined ratios. The page also gives the current as a level in dBµA.',
  },
  sections: [
    {
      title: 'Amperes and SI prefixes',
      html: `<p>The ampere is the SI base unit of electric current; since 2019 it is defined by fixing the elementary charge, so one ampere is a flow of $1/(1.602\\,176\\,634\\times10^{-19})$ elementary charges per second. A value $x$ in unit $a$ becomes $x\\,s_a/s_b$ in unit $b$, where $s$ is the size of the unit in amperes; powers of ten are applied exactly. Negative values are accepted: the sign gives the direction against the reference arrow.</p>
<p><strong>Current is not current density.</strong> A current density (A/m², or A/mm² in wiring and PCB rules) is a current per cross-sectional area; it needs the conductor’s cross-section to become a current, and it cannot be converted here.</p>`,
    },
    {
      title: 'CGS units',
      html: `<p>The electromagnetic unit is exact, $1\\ \\text{abampere} = 1\\ \\text{biot} = 10\\ \\text{A}$. The electrostatic unit follows from the speed of light $c$ in cm/s:</p>
$$1\\ \\text{statampere} = \\frac{10}{c}\\ \\text{A} = 3.335\\,640\\,952 \\times 10^{-10}\\ \\text{A}$$
<p>NIST SP 811 lists it rounded to 3.335 641 × 10⁻¹⁰ A. The 2019 SI revision changes these CGS correspondences by less than one part in 10⁹.</p>`,
    },
    {
      title: 'Level in dBµA',
      html: `<p>EMC measurements with current probes give currents as a level relative to 1 µA:</p>
$$L_I = 20\\log_{10}\\frac{|I|}{1\\ \\mu\\text{A}}\\ \\text{dB}\\mu\\text{A}$$
<p>so 1 mA is 60 dBµA and 1 A is 120 dBµA. The level uses the magnitude and the same kind of value as the input (rms for rms). The dB converter page covers other levels and the link to power through an impedance.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (20m, 1u5, 2e-9). The diagram puts the magnitude on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: §2.3.1 (definition of the ampere), Table 1 (c, e), Table 7 (SI prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.9 (abampere, biot, statampere).</li>
</ol>`,
    },
  ],
};
