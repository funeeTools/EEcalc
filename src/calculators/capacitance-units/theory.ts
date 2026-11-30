import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Capacitance units — how this converter works',
    lead:
      'Type a capacitance into the row of the unit you have; every other row is computed from it. SI-prefixed farads convert by exact powers of ten and the CGS units by their defined ratios. The page also gives the reactance of the capacitance at a few frequencies and plots it.',
  },
  sections: [
    {
      title: 'Farads and SI prefixes',
      html: `<p>The farad is the SI unit of capacitance, $1\\ \\text{F} = 1\\ \\text{C/V}$. Practical capacitors span about fifteen decades, so the prefixes do most of the work:</p>
$$1\\ \\text{pF} = 10^{-12}\\ \\text{F},\\quad 1\\ \\text{nF} = 1000\\ \\text{pF},\\quad 1\\ \\mu\\text{F} = 1000\\ \\text{nF}$$
<p>A value $x$ in unit $a$ becomes $x\\,s_a/s_b$ in unit $b$, where $s$ is the size of the unit in farads; powers of ten are applied exactly, so 0.047 µF shows as exactly 47 nF.</p>`,
    },
    {
      title: 'Old markings: mfd, mmfd and µµF',
      html: `<p>Capacitors and schematics from before the SI prefixes were common use “mfd” or “MFD” for <strong>micro</strong>farad (not millifarad) and “mmfd” or “µµF” (micro-micro-farad) for the picofarad. The nanofarad was rarely used in that practice, so 47 nF appears as .047 mfd. These markings are the same units as µF and pF and need no conversion beyond reading them correctly.</p>`,
    },
    {
      title: 'CGS units',
      html: `<p>The electromagnetic unit is exact, $1\\ \\text{abfarad} = 10^{9}\\ \\text{F}$. The electrostatic unit follows from the speed of light $c$ in cm/s:</p>
$$1\\ \\text{statfarad} = \\frac{1}{c^2 \\times 10^{-9}}\\ \\text{F} = 1.112\\,650\\ \\text{pF}$$
<p>In Gaussian units a capacitance is also given in centimetres; 1 cm is 1 statfarad. NIST SP 811 lists the statfarad rounded to 1.112 650 × 10⁻¹² F. The 2019 SI revision changes these CGS correspondences by less than one part in 10⁹.</p>`,
    },
    {
      title: 'Reactance',
      html: `<p>A capacitance $C$ at frequency $f$ has the reactance magnitude</p>
$$|X_C| = \\frac{1}{2\\pi f C}$$
<p>which falls by a decade per decade of frequency. The page lists it at 1 kHz and 1 MHz and gives the frequency where it equals 50 Ω, a quick check of whether a capacitor is a short at the signal frequency in a 50 Ω system. Real capacitors stop following this line above their self-resonance, where the series inductance (ESL) takes over; see the inductance page for $X_L$.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (100n, 4u7, 2.2e-12). The diagram puts the value on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 1 (c), Table 4 (farad), Table 7 (SI prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.9 (abfarad, statfarad).</li>
</ol>`,
    },
  ],
};
