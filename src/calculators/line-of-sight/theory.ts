import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Radio line of sight — how this calculator works',
    lead:
      'Two antennas can only talk directly while the curved earth stays out of the way. This page finds each antenna’s radio horizon over a smooth earth whose radius is scaled by the refraction factor k, adds them to the line-of-sight distance, solves the antenna height a given distance needs, and reports the earth bulge, the ray height and the Fresnel clearance at any point along the path.',
  },
  sections: [
    {
      title: 'Effective earth radius',
      html: `<p>The refractive index of air falls with height, so radio rays bend gently downward. Instead of curving the rays, path planning straightens them and flattens the earth: the true radius $a = 6371$ km is replaced by the effective radius</p>
$$a_e = k\\,a, \\qquad k = \\frac{157}{157 + \\mathrm{d}N/\\mathrm{d}h}$$
<p>with the refractivity gradient $\\mathrm{d}N/\\mathrm{d}h$ in N-units per km (ITU-R P.453, P.834). The standard atmosphere, about −40 N/km, gives $k \\approx 4/3$ and $a_e \\approx 8500$ km, the value ITU-R P.526 recommends when nothing better is known. $k = 1$ is pure geometry (the optical horizon without refraction); $k \\lt 1$ (sub-refraction, e.g. 2/3) shrinks the horizon and is the planning worst case; a gradient below −157 N/km makes $k$ infinite or negative — a duct, where this model no longer applies.</p>`,
    },
    {
      title: 'Radio horizon and line-of-sight distance',
      html: `<p>The straight line from an antenna at height $h$ that just grazes a sphere of radius $a_e$ has length</p>
$$d_h = \\sqrt{2a_e h + h^2} \\;\\approx\\; \\sqrt{2a_e h}$$
<p>The approximation is the familiar rule $d_h\\,[\\text{km}] \\approx 4.12\\sqrt{h\\,[\\text{m}]}$ for $k = 4/3$ and $3.57\\sqrt{h}$ for $k = 1$; the page uses the exact tangent, which differs only for aircraft and balloons. Two antennas see each other as long as the path is no longer than</p>
$$d_{LOS} = d_{h1} + d_{h2}$$
<p>At exactly $d_{LOS}$ the ray grazes the earth at one point, which is far from enough for a working microwave link: the first Fresnel zone must also stay clear (below).</p>`,
    },
    {
      title: 'Earth bulge, ray height and clearance at a point',
      html: `<p>Seen from the straight line (chord) joining the feet of the two masts, the earth rises in the middle by the <strong>bulge</strong></p>
$$b(d_1) = \\frac{d_1 d_2}{2 a_e} \\qquad (b\\,[\\text{m}] = d_1 d_2 / 12.74\\,k \\text{ with } d \\text{ in km})$$
<p>at $d_1$ from antenna 1 and $d_2 = d - d_1$ from antenna 2; it is largest at mid-path. The direct ray sits at $h_1 + (h_2 - h_1)d_1/d$ above the chord, so above the local ground it is that minus $b$. The first Fresnel-zone radius there is $r_1 = \\sqrt{\\lambda d_1 d_2 / d}$ (ITU-R P.526 eq. 2), and an obstacle at the point may rise to</p>
$$h_{obs} = h_1 + \\frac{(h_2 - h_1)d_1}{d} - b - p\\,r_1$$
<p>above the local ground while keeping the clearance share $p$ of the first zone. The diffraction loss of an obstacle that intrudes, and the antenna height needed to clear a known obstacle, are on the <a href="#/rf/fresnel-zone">Fresnel Zone</a> page.</p>`,
    },
    {
      title: 'Solving for an antenna height',
      html: `<p>Click ◎ beside an antenna height to make it the unknown. The line-of-sight distance becomes the target: the other antenna’s horizon is subtracted and the remainder inverted exactly, $h = \\sqrt{a_e^2 + d^2} - a_e$. When the other antenna already reaches the target distance on its own, no height gives exactly that distance and the page says so.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Heights are above the ground under each antenna</strong> on a smooth earth. On real terrain draw the profile with the effective radius (P.526 recommends it) and check each ridge at its own distance.</li>
<li><strong>Plan for low k.</strong> ITU-R P.530-19 §2.2.2.1 asks for 100 % at the median k (4/3 when unknown), and at the low k_e exceeded 99.9 % of the worst month (read from its Fig. 2 for the path length) 0 % (grazing) over a single isolated obstacle, 30 % over an obstruction extended along the path, 60 % on tropical paths longer than about 30 km. P.530 takes k_e from the path length (it falls well below 1 on short paths). Use the larger of the two antenna heights.</li>
<li><strong>High antennas.</strong> A constant k describes the lowest kilometre or so of the atmosphere. For aircraft the true radio horizon lies between the k = 1 and k = 4/3 values.</li>
<li><strong>Low frequencies.</strong> Below about 30 MHz ground wave and the ionosphere carry signals far past the horizon, so line of sight is not the range limit there.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>ITU-R Recommendation P.526-16 (11/2025), <em>Propagation by diffraction</em>, §1 (equivalent earth radius 8500 km), eq. (2) (Fresnel ellipsoid radius), eq. (44) note ($a_e = k \\times 6371$ km).</li>
<li>ITU-R Recommendation P.834, <em>Effects of tropospheric refraction on radiowave propagation</em>; P.453, <em>The radio refractive index</em> (k from the refractivity gradient).</li>
<li>ITU-R Recommendation P.530-19 (09/2025), <em>Propagation data and prediction methods required for the design of terrestrial line-of-sight systems</em> §2.2.2 (planning criteria for path clearance).</li>
<li>R. L. Freeman, <em>Radio System Design for Telecommunications</em>, 3rd ed., Wiley, 2007, ch. 2 (horizon, k-factor and path profiles).</li>
</ul>`,
    },
  ],
};
