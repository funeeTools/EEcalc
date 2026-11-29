import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Coplanar waveguide — how this calculator works',
    lead:
      'A coplanar waveguide (CPW) is a strip between two ground conductors on the same face of a substrate. This page gives its characteristic impedance and effective permittivity, with or without a ground plane under the substrate and with an optional metal cover, from the conformal-mapping solution with exact elliptic-integral ratios, and solves for the strip width, the gap or the substrate height that gives a target impedance.',
  },
  sections: [
    {
      title: 'Conformal mapping',
      html: `<p>For zero metal thickness the transverse field can be mapped onto a parallel-plate capacitor, region by region. The ratio of complete elliptic integrals $K(k)/K(k')$, with $k' = \\sqrt{1 - k^2}$, is the normalised capacitance of each region. The page evaluates it exactly with the arithmetic–geometric mean, $K(k) = \\pi / (2\\,\\mathrm{agm}(1, k'))$. The moduli are</p>
$$k_1 = \\frac{W}{W + 2G},\\qquad k_2 = \\frac{\\sinh(\\pi W/4h)}{\\sinh(\\pi (W+2G)/4h)},\\qquad k_3 = \\frac{\\tanh(\\pi W/4h)}{\\tanh(\\pi (W+2G)/4h)}.$$
<p>$k_1$ is the half-space with no ground plane (Wen), $k_2$ the substrate of height $h$ open below, and $k_3$ a region of height $h$ closed by a ground plane (Ghione and Naldi). The capacitances per unit length are</p>
$$\\text{CPW: } \\frac{C}{\\varepsilon_0} = 4\\frac{K(k_1)}{K(k_1')} + 2(\\varepsilon_r - 1)\\frac{K(k_2)}{K(k_2')},\\qquad \\text{grounded CPW: } \\frac{C}{\\varepsilon_0} = 2\\frac{K(k_1)}{K(k_1')} + 2\\varepsilon_r\\frac{K(k_3)}{K(k_3')}.$$
<p>With $C_{air}$ the same sum for $\\varepsilon_r = 1$,</p>
$$\\varepsilon_{eff} = \\frac{C}{C_{air}},\\qquad Z_0 = \\frac{\\eta_0}{\\sqrt{(C/\\varepsilon_0)(C_{air}/\\varepsilon_0)}}.$$
<p>For plain CPW this is the familiar $\\varepsilon_{eff} = 1 + \\tfrac{\\varepsilon_r - 1}{2}\\,\\tfrac{K(k_2)K(k_1')}{K(k_2')K(k_1)}$ and $Z_0 = \\tfrac{30\\pi}{\\sqrt{\\varepsilon_{eff}}}\\tfrac{K(k_1')}{K(k_1)}$; on a very thick substrate $k_2 \\to k_1$ and $\\varepsilon_{eff} \\to (\\varepsilon_r + 1)/2$.</p>`,
    },
    {
      title: 'Metal cover and copper thickness',
      html: `<p>A metal cover at height $h_c$ above the metal closes the upper half-space the way the backing plane closes the lower one, so its region uses $k_4 = \\tanh(\\pi W/4h_c)/\\tanh(\\pi(W+2G)/4h_c)$ with air in place of $2K(k_1)/K(k_1')$ (Ghione and Naldi 1987). A lid more than a few times $W+2G$ away hardly changes anything; a lid closer than about $G$ lowers $Z_0$ noticeably.</p>
<p>Copper of thickness $t$ adds two small parallel-plate capacitors across the gaps, $\\varepsilon_0 t/G$ each, in air. This is the same correction the controlled-impedance page uses for its grounded CPW, so the two pages agree. Against 2-D field solutions it reads 1–2.4 % high in $Z_0$ for grounded CPW with ordinary copper, and for a thin-film CPW (W 20 µm, G 10 µm, t 2 µm) it gives a capacitance increase of 12.8 % where the field solution gives 14.7 % — closer than the equivalent-width correction of Gupta et al. (22.7 %), which over-corrects. Wide gaps on grounded CPW also read high: about +2 % at $G = 1.5h$ and +5 % at $G = 3h$.</p>`,
    },
    {
      title: 'Loss and frequency limits',
      html: `<p>The dielectric loss of a quasi-TEM line with one dielectric follows from the filling factor $q = (\\varepsilon_{eff} - 1)/(\\varepsilon_r - 1)$:</p>
$$\\alpha_d = \\frac{k_0\\,\\varepsilon_r(\\varepsilon_{eff} - 1)\\tan\\delta}{2\\sqrt{\\varepsilon_{eff}}(\\varepsilon_r - 1)}\\ \\text{Np/m}.$$
<p>Conductor loss is not computed: in CPW the current crowds onto the strip and ground edges, and the closed forms for it need an edge-singularity correction that depends strongly on the metal thickness. The results are quasi-static. On a grounded substrate the TE₁ surface wave starts at $f = c/(4h\\sqrt{\\varepsilon_r - 1})$; well before that the line disperses, so use a thin substrate at millimetre-wave frequencies.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Click ◎ beside $W$, $G$ or $h$ to make it the unknown. The page scans the field’s range on a log scale for the value whose $Z_0$ equals the target and polishes it with Brent’s method, using the same forward model, so the solved value fed back in gives the target exactly. $Z_0$ falls as $W$ grows and rises as $G$ grows. With a ground plane below, a thicker substrate raises $Z_0$ (towards plain CPW); without one, a thicker substrate lowers it (more of the field in the dielectric).</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Stitch the grounds.</strong> Grounded CPW also supports a parallel-plate mode between the top grounds and the plane below. Vias along both edges of the gap, a fraction of a wavelength apart (often λ<sub>g</sub>/10 or closer), suppress it and keep the two top grounds at one potential.</li>
<li><strong>Wide enough grounds.</strong> The model assumes the coplanar grounds are wide. Ground pours narrower than about $W+2G$ raise $Z_0$.</li>
<li><strong>Keep the gap below the substrate height</strong> on grounded CPW, or the line behaves mostly as a microstrip and its impedance becomes sensitive to the ground pour edges.</li>
<li><strong>Solder mask</strong> in the gaps lowers $Z_0$ by a few ohms; it is not modelled here.</li>
<li>For a board stack-up with microstrip and stripline side by side, the controlled-impedance page uses the same grounded-CPW model.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. P. Wen, “Coplanar Waveguide: A Surface Strip Transmission Line Suitable for Nonreciprocal Gyromagnetic Device Applications”, <em>IEEE Trans. MTT</em> 17(12), 1969, pp. 1087–1090.</li>
<li>G. Ghione, C. Naldi, “Parameters of Coplanar Waveguides with Lower Common Planes”, <em>Electronics Letters</em> 19(18), 1983, pp. 734–735; “Analytical Formulas for Coplanar Lines in Hybrid and Monolithic MICs”, <em>Electronics Letters</em> 20(4), 1984, pp. 179–181; “Coplanar Waveguides for MMIC Applications: Effect of Upper Shielding, Conductor Backing, Finite-Extent Ground Planes, and Line-to-Line Coupling”, <em>IEEE Trans. MTT</em> 35(3), 1987, pp. 260–267.</li>
<li>R. N. Simons, <em>Coplanar Waveguide Circuits, Components, and Systems</em>, Wiley, 2001, ch. 2.</li>
<li>S. B. Cohn, “Shielded Coupled-Strip Transmission Line”, <em>IRE Trans. MTT</em> 3(5), 1955 (side-wall capacitance of thick strips).</li>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, eq. 3.198 (dielectric loss with a filling factor) and §3.6 (surface waves on a grounded dielectric slab).</li>
</ul>`,
    },
  ],
};
