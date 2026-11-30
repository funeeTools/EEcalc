import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Antenna downtilt — how this calculator works',
    lead:
      'A base-station panel is tilted down so its beam serves its own cell and not the next ones. This page finds the tilt that puts the beam peak, or the upper −3 dB edge, on a target distance, over a flat or curved earth. It shows the inner and outer −3 dB footprint radii, splits the tilt into electrical and mechanical parts, and plots the relative signal along the ground with the 3GPP vertical pattern.',
  },
  sections: [
    {
      title: 'Geometry',
      html: `<p>The antenna is at height $h_{BS}$ and the user at $h_{UE}$. Over flat ground, a ray at depression angle $\\alpha$ below the horizontal reaches user height at</p>
$$d = \\frac{h_{BS}-h_{UE}}{\\tan\\alpha}$$
<p>Radio waves bend slightly toward the earth, which is modelled by an earth of effective radius $kR$ ($R$ = 6371 km, $k = 4/3$ in a standard atmosphere). The page then uses the exact geometry of a sphere. With $r_1 = kR + h_{BS}$, $r_2 = kR + h_{UE}$ and central angle $\\gamma = d/kR$, the depression to the target is</p>
$$\\alpha = \\operatorname{atan2}\\left(r_1 - r_2\\cos\\gamma,\\; r_2\\sin\\gamma\\right)$$
<p>Going the other way, a ray at angle $\\alpha$ meets the sphere of radius $r_2$ after a path length $t = (r_1^2-r_2^2)/(r_1\\sin\\alpha + \\sqrt{r_1^2\\sin^2\\alpha - r_1^2 + r_2^2})$. If the square root is imaginary, the ray passes over the radio horizon</p>
$$d_{LOS} = kR\\left[\\cos^{-1}\\frac{kR}{kR+h_{BS}} + \\cos^{-1}\\frac{kR}{kR+h_{UE}}\\right] \\approx \\sqrt{2kR}\\left(\\sqrt{h_{BS}}+\\sqrt{h_{UE}}\\right)$$
<p>The page stops a little earlier, at the <em>horizon at user height</em> $d_h = kR\\cos^{-1}(r_2/r_1) \\approx \\sqrt{2kR(h_{BS}-h_{UE})}$, where a ray just grazes user height. A user beyond it is still in line of sight of the ground, but the path skims the bulge lower than the user height, and every ray aimed at them comes down to user height nearer the mast first. Both distances are listed.</p>
<p>For short cells, curvature adds only $\\approx d/(2kR)$ radians to the flat-earth angle: 0.003° at 1 km. Over 10 km or more it matters, because an upper beam edge a few tenths of a degree below the horizontal may never reach the ground.</p>`,
    },
    {
      title: 'Choosing the tilt',
      html: `<p>With $\\alpha_d$ the depression to the target:</p>
<ul>
<li><strong>Beam peak on the target:</strong> $\\theta_{tilt} = \\alpha_d$.</li>
<li><strong>Upper −3 dB edge on the target (cell edge):</strong> $\\theta_{tilt} = \\alpha_d + \\theta_{3dB}/2$. This is the usual planning rule. The strongest signal then falls inside the cell, and the cell edge sees the antenna 3 dB down while the next cell sees much less.</li>
</ul>
<p>The −3 dB footprint runs from the inner edge (ray at $\\theta_{tilt}+\\theta_{3dB}/2$) to the outer edge (ray at $\\theta_{tilt}-\\theta_{3dB}/2$). With ◎ on the distance the page works the other way: it reports where the aimed ray lands for the tilt you enter. Both directions use the same closed-form geometry, so a round trip is exact.</p>`,
    },
    {
      title: 'Vertical pattern and relative signal',
      html: `<p>3GPP system simulations model the vertical pattern of a sector antenna as a parabola in dB with a floor:</p>
$$A_V(\\theta) = -\\min\\left[12\\left(\\frac{\\theta-\\theta_{tilt}}{\\theta_{3dB}}\\right)^2,\\; SLA_V\\right]$$
<p>Here $\\theta$ is the angle below the horizontal. TR 36.814 (Table A.2.1.1-2) uses $\\theta_{3dB} = 10^\\circ$ and $SLA_V = 20$ dB for a macro panel. TR 38.901 (Table 7.3-1) uses $\\theta_{3dB} = 65^\\circ$ and $SLA_V = 30$ dB for one element of an array, whose array factor then narrows the beam.</p>
<p>The first graph evaluates $A_V$ at the depression of every ground point. With a path-loss exponent $n$ it also plots $A_V - 10n\\log_{10}r$, where $r$ is the slant range, normalised to its own peak. This shows where the received level actually peaks once distance is included. The model has no nulls and no upper sidelobe, so it describes the main beam and a floor, not a measured pattern.</p>`,
    },
    {
      title: 'Electrical versus mechanical tilt',
      html: `<p>Electrical tilt shifts the phases across the column of radiators. The beam then tilts by the same amount in every azimuth direction, so the horizontal pattern keeps its shape.</p>
<p>Mechanical tilt rotates the whole panel about a horizontal axis. TR 38.901 §7.1.4 models it as a rotation of the antenna frame, $\\theta' = \\arccos(\\cos\\varphi\\sin\\theta\\sin\\beta + \\cos\\theta\\cos\\beta)$. The plane of the beam peak then dips by $\\arctan(\\tan\\beta\\cos\\varphi)$ at azimuth $\\varphi$: the full $\\beta$ on boresight, half of it at ±60°, and nothing at ±90°.</p>
<p>A heavily mechanically tilted panel therefore keeps radiating toward the horizon off to the sides. Its horizontal pattern at the horizon widens (“blooms”), and the sector edges overshoot into neighbouring cells. Planners put most of the tilt into electrical tilt and use a few degrees of mechanical tilt at most. The results list the tilt at ±60° and ±90° for the split you enter. Adding the electrical tilt to the mechanical part seen off boresight is an approximation that holds for small angles.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>3GPP TR 36.814 V9.2.0 (2017-03), <em>Further advancements for E-UTRA physical layer aspects</em>, Annex A.2.1.1, Table A.2.1.1-2 (antenna pattern), §A.2.1.6.2 (mechanical tilt).</li>
<li>3GPP TR 38.901 V16.1.0 (ETSI TR 138 901, 2020-11), <em>Study on channel model for frequencies from 0.5 to 100 GHz</em>, Table 7.3-1 and §7.1.4 eqs. (7.1-18)–(7.1-20).</li>
<li>Recommendation ITU-R F.1336-5 (01/2019), Annex 5: sector-antenna patterns with mechanical and electrical tilt.</li>
<li>Recommendation ITU-R P.834, effects of tropospheric refraction (effective earth radius, $k = 4/3$).</li>
</ul>
<p>For the beam footprint of a general antenna at any grazing angle, and the link between beamwidth and gain, see the <a href="#/antenna/antenna-beamwidth">antenna beamwidth</a> page.</p>`,
    },
  ],
};
