import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Resistance units — how this converter works',
    lead:
      'Type a resistance or a conductance into the row of the unit you have; every other row is computed from it. SI-prefixed ohms convert by exact powers of ten, the old CGS units by their defined ratios, and the conductance rows show the reciprocal G = 1/R in siemens (mho).',
  },
  sections: [
    {
      title: 'Ohms and SI prefixes',
      html: `<p>The ohm is the SI coherent unit of resistance, $1\\ \\Omega = 1\\ \\text{V/A}$. A prefix multiplies it by a power of ten (SI Brochure, Table 7):</p>
$$1\\ \\mu\\Omega = 10^{-6}\\ \\Omega,\\quad 1\\ \\text{k}\\Omega = 10^{3}\\ \\Omega,\\quad 1\\ \\text{G}\\Omega = 10^{9}\\ \\Omega$$
<p>so a value $x$ in unit $a$ becomes $x\\,s_a/s_b$ in unit $b$, where $s$ is the size of the unit in ohms. The page applies powers of ten as exact multiplications or divisions, so 4.7 kΩ shows as exactly 4 700 000 000 µΩ.</p>`,
    },
    {
      title: 'Conductance: siemens and mho',
      html: `<p>Conductance is the reciprocal of resistance,</p>
$$G = \\frac{1}{R},\\qquad 1\\ \\text{S} = 1\\ \\text{A/V} = 1\\ \\Omega^{-1}$$
<p>The mho (℧, “ohm” spelt backwards) is the older name of the same unit: 1 mho = 1 S exactly. A 1 kΩ resistor is 1 mS and 1 MΩ is 1 µS. Transconductance ($g_m$ of a transistor or OTA) is also given in siemens. A resistance of exactly 0 is a short circuit with infinite conductance, and a conductance of 0 is an open circuit; the page shows ∞ for the reciprocal in those cases.</p>
<p>Resistivity (Ω·m), conductivity (S/m, or µS/cm on water meters) and sheet resistance (Ω/□) are different quantities: they describe a material or a film, not a component, and need a length or an area to become a resistance.</p>`,
    },
    {
      title: 'CGS units',
      html: `<p>Older physics texts use the CGS systems. The electromagnetic (EMU, “ab-”) unit is exact, $1\\ \\text{abohm} = 10^{-9}\\ \\Omega$. The electrostatic (ESU, “stat-”) unit follows from the speed of light $c$ in cm/s:</p>
$$1\\ \\text{statohm} = c^2 \\times 10^{-9}\\ \\Omega = 8.987\\,551\\,787 \\times 10^{11}\\ \\Omega$$
<p>NIST SP 811 lists it rounded to 8.987 552 × 10¹¹ Ω. Since the 2019 revision of the SI the magnetic constant is measured rather than fixed, which changes these CGS correspondences by less than one part in 10⁹, far below anything they are used for.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (4k7, 2.2m, 1e9). The diagram puts the value on a log scale of SI prefixes, with conductance on a second scale that runs the other way, so a resistance and its conductance line up.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 1 (c), Table 4 (ohm, siemens), Table 7 (SI prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.9 (abohm, abmho, statohm, statmho, mho).</li>
</ol>`,
    },
  ],
};
