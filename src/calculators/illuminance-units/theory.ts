import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Illuminance units — how this converter works',
    lead:
      'Type an illuminance into the row of the unit you have; every other row is computed from it. The lux, the footcandle and the phot are all a luminous flux per area, so their ratios are exact. What the page cannot do is turn lux into watts per square metre without knowing the spectrum of the light.',
  },
  sections: [
    {
      title: 'Lux, footcandle and phot',
      html: `<p>Illuminance is the luminous flux arriving per unit area of a surface, $E_v = \\mathrm{d}\\Phi_v/\\mathrm{d}A$. The SI unit is the lux, $1\\ \\text{lx} = 1\\ \\text{lm/m}^2$. The other units change only the area:</p>
$$1\\ \\text{fc} = 1\\ \\frac{\\text{lm}}{\\text{ft}^2} = \\frac{1}{0.092\\,903\\,04}\\ \\text{lx} = 10.763\\,910\\,4\\ \\text{lx},\\qquad 1\\ \\text{ph} = 1\\ \\frac{\\text{lm}}{\\text{cm}^2} = 10^4\\ \\text{lx}$$
<p>both exact (NIST SP 811). The footcandle is still the unit of US lighting practice; the phot is an old CGS unit. Luminance (cd/m², nits) is a different quantity, the brightness of a surface seen from a direction, and is not on this page.</p>`,
    },
    {
      title: 'Why lux is not W/m²',
      html: `<p>Photometric units weight radiant power by the eye's spectral sensitivity $V(\\lambda)$ (CIE / ISO 23539), which peaks at 555 nm:</p>
$$E_v = K_m \\int E_{e,\\lambda}(\\lambda)\\,V(\\lambda)\\,\\mathrm{d}\\lambda,\\qquad K_m \\approx 683\\ \\text{lm/W}$$
<p>The SI fixes the luminous efficacy of monochromatic radiation at 540 × 10¹² Hz (about 555 nm in air) at exactly $K_{cd} = 683$ lm/W. So only for light of that one frequency is $E_e = E_v/683$; the page shows that figure clearly labelled. For any other spectrum the same lux needs more radiant power: white LEDs and daylight carry much of their power where $V(\\lambda)$ is small, and infrared carries none that counts. To convert a real source you need its spectrum (or its luminous efficacy of radiation from the data sheet).</p>`,
    },
    {
      title: 'Flux over an area',
      html: `<p>If an illuminance $E_v$ falls evenly on an area $A$, the luminous flux landing there is $\\Phi_v = E_v A$. The graph shows that flux across areas from 1 m² to 10 000 m² for the illuminance entered. The flux a lamp must emit is larger: light lost to walls, optics and the parts of the beam that miss the area are covered by the utilisation and maintenance factors of lighting design.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (500, 10m, 100k). The diagram places the illuminance on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 1 ($K_{cd}$ = 683 lm/W), Table 4 (lumen, lux), Table 7 (prefixes).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Table 10 (phot) and Appendix B.9 (footcandle, phot).</li>
<li>ISO 23539:2005 / CIE S 010/E:2004, <em>Photometry — The CIE system of physical photometry</em> (V(λ) weighting).</li>
</ol>`,
    },
  ],
};
