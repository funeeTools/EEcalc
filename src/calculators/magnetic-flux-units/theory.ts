import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Magnetic units — how this converter works',
    lead:
      'The page has three separate converters: magnetic flux Φ, flux density B and field strength H. Type a value into any row of a section; the other rows of that section are computed from it. The three quantities never convert into one another; how they are related is shown separately.',
  },
  sections: [
    {
      title: 'Three different quantities',
      html: `<p><b>Magnetic flux</b> $\\Phi$ is the total field through a surface, in webers: $1\\ \\text{Wb} = 1\\ \\text{V·s}$, because a flux changing at 1 Wb/s induces 1 V in one turn (Faraday, $v = N\\,\\mathrm{d}\\Phi/\\mathrm{d}t$). <b>Flux density</b> $B$ is flux per area, in teslas: $1\\ \\text{T} = 1\\ \\text{Wb/m}^2$. For a uniform field across an area $A$,</p>
$$\\Phi = B\\,A$$
<p><b>Field strength</b> $H$, in A/m, is set by the currents (Ampère: $\\oint H\\,\\mathrm{d}l = NI$). The material links it to $B$:</p>
$$B = \\mu_0\\,\\mu_r\\,H,\\qquad \\mu_0 = 4\\pi \\times 10^{-7}\\ \\text{H/m}$$
<p>In vacuum (and very nearly in air) $\\mu_r = 1$; in a ferrite or steel core $\\mu_r$ is in the thousands and not constant. So $B$ and $H$ are not a unit conversion of each other: the page shows $B_0 = \\mu_0 H$ and $H_0 = B/\\mu_0$ as vacuum relations only. Since 2019 $\\mu_0$ is measured rather than defined, but it equals $4\\pi \\times 10^{-7}$ H/m to about one part in 10¹⁰.</p>`,
    },
    {
      title: 'CGS units: maxwell, gauss, oersted',
      html: `<p>Magnet catalogues and older texts use the CGS electromagnetic units. NIST SP 811 (Table 10) gives them as correspondences:</p>
$$1\\ \\text{Mx} \;\\hat{=}\; 10^{-8}\\ \\text{Wb},\\qquad 1\\ \\text{G} \;\\hat{=}\; 10^{-4}\\ \\text{T},\\qquad 1\\ \\text{Oe} \;\\hat{=}\; \\frac{1000}{4\\pi}\\ \\text{A/m} \\approx 79.577\\ \\text{A/m}$$
<p>“Corresponds to” because the CGS system has three base dimensions and the SI four, so the units are not strictly the same kind; within each quantity the ratio is exact by convention. In the CGS system $B = H$ in vacuum, so 1 Oe of field goes with 1 G of flux density; in SI that is $\\mu_0 \\times 79.577\\ \\text{A/m} = 10^{-4}$ T. The geophysical gamma is 1 nT exactly.</p>`,
    },
    {
      title: 'Typical magnitudes',
      html: `<p>The Earth's field is a few tens of µT (a fraction of a gauss). Hall-effect sensors span roughly mT to a few hundred mT. Power ferrites saturate around 0.3–0.5 T and are run well below that; silicon steel saturates near 1.5–2 T. NdFeB magnets have a remanence of about 1.2–1.4 T (12–14 kG) and coercivities of 10–30 kOe. These are orders of magnitude for orientation; use the material data sheet for design.</p>
<p>The graph shows the flux $\\Phi = BA$ that the flux density entered puts through areas from 0.1 mm² to 1 m² (10⁶ mm²), with the area $A = \\Phi/B$ implied by the flux section marked: for a core, that is the cross-section that carries this flux at this flux density.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>Each section has its own input: the white row. Every green row in that section is computed from it; click ◎ on a green row to type in that unit instead. A negative value is a field pointing the other way. The diagram places the flux density on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 4 (weber, tesla), Table 7 (prefixes), §2.3.1 (µ₀ after the 2019 revision).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Table 10 (maxwell, gauss, oersted) and Appendix B.9 (gamma).</li>
</ol>`,
    },
  ],
};
