import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Fresnel zones and obstruction loss — how this calculator works',
    lead:
      'A radio link needs more than a clear straight line: the first Fresnel ellipsoid around the ray must be largely free of obstacles. This page computes the zone radius at any point of the path, adds the earth bulge for a chosen k-factor, checks how far an obstacle top sits below the ray as a share of the first-zone radius, and gives the single knife-edge diffraction loss of ITU-R P.526 when it intrudes. It can also solve for the antenna or obstacle height that gives a clearance target.',
  },
  sections: [
    {
      title: 'Fresnel ellipsoids',
      html: `<p>The points $M$ for which the detour $AM + MB$ is $n$ half-wavelengths longer than the direct path $AB$ form the $n$-th Fresnel ellipsoid, with the antennas at its foci. Waves reflected or scattered from inside the first ellipsoid arrive within half a wavelength of the direct wave and carry most of the energy. At distances $d_1$ and $d_2$ from the two ends its radius is (ITU-R P.526-16 eq. 2)</p>
$$R_n = \\sqrt{\\frac{n\\,\\lambda\\,d_1 d_2}{d_1 + d_2}} \\qquad\\Big(R_n\\,[\\text{m}] = 550\\sqrt{\\frac{n\\,d_1 d_2}{(d_1+d_2)\\,f}}\\ \\text{with } d \\text{ in km, } f \\text{ in MHz}\\Big)$$
<p>It is largest at mid-path, $R_n = \\tfrac12\\sqrt{n\\lambda d}$, and shrinks with the square root of the frequency: 11 m at the middle of a 10 km hop at 5.8 GHz, 33 m at 700 MHz. The formula assumes $d_1, d_2 \\gg R_n$.</p>`,
    },
    {
      title: 'Clearance over an obstacle and the earth bulge',
      html: `<p>All heights are measured above one datum. The straight ray between antennas at $h_t$ and $h_r$ passes the obstacle at</p>
$$h_{ray} = h_t + (h_r - h_t)\\,\\frac{d_1}{d}$$
<p>On a path profile the earth itself rises between the antennas by the bulge $b = d_1 d_2 / (2 k a)$, $a = 6371$ km, which is added to the obstacle height $h_o$ (see the <a href="#/rf/line-of-sight">Line of Sight</a> page for the k-factor). The clearance is</p>
$$c = h_{ray} - (h_o + b), \\qquad \\frac{c}{F_1} = \\frac{c}{R_1}$$
<p><strong>Rules.</strong> The classic rule keeps at least 60 % of the first zone clear: there the knife-edge parameter is $\\nu = -0.85$ and the diffraction loss is practically zero. ITU-R P.530-19 §2.2.2.1 asks for 100 % at the median k (4/3 when unknown), and at the low k_e exceeded 99.9 % of the worst month (read from its Fig. 2 for the path length) 0 % (grazing) over a single isolated obstacle, 30 % over an obstruction extended along the path, 60 % on tropical paths longer than about 30 km. Check both with the k field and keep the higher antenna.</p>`,
    },
    {
      title: 'Knife-edge diffraction loss',
      html: `<p>When the obstacle can be idealised as a sharp edge, P.526 combines the geometry into one parameter (eq. 26), with $h = -c$ the height of the edge above the ray:</p>
$$\\nu = h\\sqrt{\\frac{2}{\\lambda}\\left(\\frac{1}{d_1}+\\frac{1}{d_2}\\right)} = -\\sqrt{2}\\,\\frac{c}{R_1}$$
<p>The loss relative to free space follows from the Fresnel integrals $C(\\nu)$ and $S(\\nu)$ (eq. 30):</p>
$$J(\\nu) = -20\\log_{10}\\frac{\\sqrt{\\left(1 - C(\\nu) - S(\\nu)\\right)^2 + \\left(C(\\nu) - S(\\nu)\\right)^2}}{2}\\ \\text{dB}$$
<p>The page evaluates $C$ and $S$ with the Boersma series whose coefficients P.526 lists in §2.7, and also shows the closed-form approximation for $\\nu \\gt -0.78$ (eq. 31):</p>
$$J(\\nu) \\approx 6.9 + 20\\log_{10}\\left(\\sqrt{(\\nu - 0.1)^2 + 1} + \\nu - 0.1\\right)$$
<p>A grazing edge ($\\nu = 0$) costs 6.0 dB. Deeper in the shadow the loss grows by about 6 dB per doubling of $\\nu$; with good clearance the exact curve oscillates around 0 dB, and around 85 % clearance the diffracted wave even adds in phase, up to 1.4 dB of gain (the negative losses on the graph). P.526 gives the formula for diffraction angles up to about 0.2 rad.</p>`,
    },
    {
      title: 'Solving for a height',
      html: `<p>Click ◎ beside the Tx height, the Rx height or the obstacle height to make it the unknown; the clearance then becomes the target. The ray height is linear in each antenna height, so the answer is exact: for example $h_t = \\big(c_{target} + h_o + b - h_r\\,d_1/d\\big) / (1 - d_1/d)$. An obstacle close to one end needs a large change at the far antenna and a small one at the near antenna.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Real obstacles are not knife edges.</strong> A rounded hill or a long ridge loses more than $J(\\nu)$; several obstacles add (P.526 §4.4–4.5 gives the Deygout and Bullington methods). Trees add foliage loss on top of diffraction and grow.</li>
<li><strong>Reflections.</strong> Over flat ground or water the even Fresnel zones decide whether a reflection cancels the direct wave; use the zone number to see where they fall.</li>
<li><strong>Low k.</strong> Sub-refraction raises the bulge: a path clear at k = 4/3 can be obstructed at k = 2/3. Check both before choosing mast heights.</li>
<li><strong>Datum.</strong> Use site elevation plus mast height for the antennas and the terrain or roof height for the obstacle, all from the same map datum.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>ITU-R Recommendation P.526-16 (11/2025), <em>Propagation by diffraction</em>: eqs. (1)–(3) Fresnel ellipsoids, (6)–(10) Fresnel integrals and Boersma coefficients, (26)–(31) single knife-edge.</li>
<li>ITU-R Recommendation P.530-19 (09/2025), <em>Propagation data and prediction methods required for the design of terrestrial line-of-sight systems</em> §2.2.2 (planning criteria for path clearance).</li>
<li>J. Boersma, “Computation of Fresnel integrals,” <em>Mathematics of Computation</em> 14 (1960), p. 380.</li>
<li>T. S. Rappaport, <em>Wireless Communications: Principles and Practice</em>, 2nd ed., Prentice Hall, 2002, §4.9 (Fresnel zones and knife-edge diffraction).</li>
</ul>`,
    },
  ],
};
