import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Line of sight and Fresnel clearance — how this calculator works',
    lead:
      'A terrestrial radio path needs two things: the antennas must see each other over the curved earth, and the ray must pass far enough above any obstacle that the first Fresnel zone stays mostly clear. This page models the earth as a smooth sphere whose radius is scaled by the refraction factor k, follows the straight ray between the antennas exactly on that sphere, and reports the radio horizons, the clearance over one obstacle in percent of the first Fresnel radius, and the single knife-edge diffraction loss.',
  },
  sections: [
    {
      title: 'The effective earth and the k-factor',
      html: `<p>The refractive index of air falls slowly with height, so a radio ray bends gently back towards the ground. When the gradient is constant the ray has a constant curvature, and the geometry is the same as a straight ray over an earth of larger radius:</p>
$$a_e = k\\,a,\\qquad a = 6371\\ \\text{km},\\qquad k = \\frac{1}{1 + a\\,\\mathrm{d}n/\\mathrm{d}h}$$
<p>A standard atmosphere ($\\mathrm{d}N/\\mathrm{d}h \\approx -40$ N-units/km) gives $k \\approx 4/3$ and $a_e \\approx 8495$ km. Sub-refraction (fog over cold ground, warm dry air aloft) lowers $k$ towards 2/3 and lifts the earth bulge into the path; super-refraction raises it, and at $\\mathrm{d}N/\\mathrm{d}h = -157$ N-units/km the ray curves exactly with the earth ($k = \\infty$), beyond which it is trapped in a duct and no k describes it. Distances along the ground are kept; only the radius changes.</p>
<p>On that sphere the page does exact plane geometry. Antenna 1 sits at radius $r_1 = a_e + h_1$, antenna 2 at $r_2 = a_e + h_2$, an angle $\\theta = d/a_e$ apart. The straight ray between them, at angle $\\varphi = x/a_e$ from antenna 1, has radius</p>
$$\\frac{1}{r(\\varphi)} = \\frac{\\sin(\\theta-\\varphi)/r_1 + \\sin\\varphi/r_2}{\\sin\\theta}$$
<p>and its height above the ground is $r(\\varphi) - a_e$. For paths much shorter than the earth radius this reduces to the textbook profile used in ITU-R P.530 and P.452: the straight line between the antenna tops minus the earth bulge</p>
$$b(x) \\approx \\frac{x\\,(d - x)}{2 a_e}$$
<p>(about 1.5 m at mid-path on a 10 km path for $k = 4/3$, 9.2 m on a 25 km path). The page uses the exact form so that the clearance at the tangent point and the horizon distances agree to the last digit; on a 300 km path the two differ by less than 0.1 %.</p>`,
    },
    {
      title: 'Radio horizon and line of sight',
      html: `<p>From a height $h$ the tangent to the sphere is $\\sqrt{h(2a_e + h)}$ long and touches it a ground distance</p>
$$d_h = a_e \\arctan\\frac{\\sqrt{h(2a_e+h)}}{a_e} \\approx \\sqrt{2 a_e h}$$
<p>away. The approximation is the familiar rule $d_h \\approx 4.12\\sqrt{h/\\text{m}}$ km for $k = 4/3$ and $3.57\\sqrt{h/\\text{m}}$ km without refraction. Two antennas see each other over the smooth earth exactly when the path is no longer than the sum of their horizons:</p>
$$d \\le d_{LOS} = d_{h1} + d_{h2}$$
<p>The page compares the path length with this ground distance, and gives the straight tangent lengths beside it (they are slightly longer: 0.1 % at 10 km height, 0.8 % at 100 km). Inverting $d_h$ gives the antenna height for a horizon distance exactly: $h = a_e\\,(1/\\cos(d_h/a_e) - 1)$.</p>
<p>Line of sight is necessary but not sufficient. At $d = d_{LOS}$ the ray grazes the earth at the tangent point and the path loses at least 6 dB: 6 dB is the grazing loss of a sharp knife edge, and a smooth, rounded earth that fills the lower half of the Fresnel zone over a long stretch loses more (ITU-R P.530 gives about 10 dB for average terrain at grazing); the smooth-earth clearance row shows how close the earth itself comes to the ray, in percent of the local Fresnel radius.</p>`,
    },
    {
      title: 'Fresnel zones and clearance',
      html: `<p>The $n$-th Fresnel zone is the ellipsoid around the ray on which the path via a point is $n\\lambda/2$ longer than the direct path. At distances $d_1$ and $d_2$ from the two ends its radius is (ITU-R P.526-16 eq. 2)</p>
$$F_n = \\sqrt{\\frac{n\\,\\lambda\\, d_1 d_2}{d_1 + d_2}}$$
<p>valid while $d_1, d_2 \\gg F_n$ (the page warns when the radius exceeds 10 % of the distance to the nearer antenna). The practical form $F_1 = 17.3\\sqrt{d_1 d_2/(f\\,d)}$ m with distances in km and $f$ in GHz is the same equation. The clearance is the gap between the ray and the obstacle top, both measured from the same datum with the earth bulge added to the obstacle:</p>
$$c = \\frac{h_{ray}(d_1) - h_o}{F_1}\\times 100\\ \\%$$
<p>Heights are above one datum, the smooth earth: put each site’s ground elevation into its antenna height, and the obstacle’s full height above the datum into $h_o$. With all sites at the datum these are simply mast and obstacle heights above the local ground.</p>
<p><b>Clearance criteria</b> (ITU-R P.530-19 §2.2.2.1, for links in temperate climates): clear 100 % of $F_1$ at the median $k$ (4/3 when nothing better is known); at the low $k_e$ exceeded 99.9 % of the worst month (P.530 Fig. 2, about 0.5–0.8 depending on path length), keep 0 % over a single isolated obstacle and 30 % over an extended obstruction, and 60 % for tropical paths longer than about 30 km. Many smaller links simply keep 60 % of $F_1$ clear at $k = 4/3$, about where the knife-edge loss reaches 0 dB. Enter the rule you design to as the <b>required clearance</b> (60 % by default): it sets the CLEAR verdict (at least the required clearance), PARTLY CLEAR (0 % up to it) and OBSTRUCTED (below 0 %), the highest-obstacle row and the advice. Check a P.530 design twice, at 100 % with $k = 4/3$ and at the low-$k$ rule with $k_e$.</p>`,
    },
    {
      title: 'Knife-edge diffraction loss',
      html: `<p>An obstacle reaching into the zone diffracts part of the wave. For one sharp, thin edge the Fresnel–Kirchhoff theory gives the loss through a single parameter (P.526-16 eq. 26):</p>
$$v = h\\sqrt{\\frac{2}{\\lambda}\\left(\\frac{1}{d_1}+\\frac{1}{d_2}\\right)} = -\\sqrt2\\,\\frac{c}{F_1}$$
<p>where $h$ is the height of the edge above the ray (negative when it is below). The loss relative to free space is (eq. 30)</p>
$$J(v) = -20\\log_{10}\\frac{\\sqrt{[1 - C(v) - S(v)]^2 + [C(v) - S(v)]^2}}{2}$$
<p>with the Fresnel integrals $C(v) = \\int_0^v \\cos(\\pi t^2/2)\\,\\mathrm dt$ and $S(v) = \\int_0^v \\sin(\\pi t^2/2)\\,\\mathrm dt$. The page evaluates them to machine precision (power series up to $v = 1.5$, the continued fraction of the complementary error function beyond), so $J(v)$ is exact for the knife-edge model everywhere: 6.02 dB at grazing ($v = 0$), about 0 dB at 55–60 % clearance, a ripple with up to about 1.4 dB gain near 85 % clearance, and about $13 + 20\\log_{10} v$ dB deep in the shadow. The closed-form approximation (eq. 31)</p>
$$J(v) \\approx 6.9 + 20\\log_{10}\\left(\\sqrt{(v-0.1)^2+1} + v - 0.1\\right),\\quad v > -0.78$$
<p>is shown beside it; it stays within about 0.15 dB of the exact curve above $v = -0.7$ and cannot show the gain.</p>
<p>A rounded hill, a wide building or several obstacles lose more than a knife edge; P.526 §4 has the corrections. Beyond the radio horizon the smooth earth itself diffracts (P.526 §3), which this page does not compute.</p>`,
    },
    {
      title: 'Solving for heights and the obstacle',
      html: `<p>Click ◎ beside a quantity to make it the unknown. With the clearance or the line-of-sight distance as the answer (the default), everything follows from the heights. The other solves are exact inverses of the same geometry:</p>
<ul>
<li><b>Antenna height for a clearance:</b> the target ray height at the obstacle is $h_o + c\\,F_1$; the polar ray equation is linear in $1/r_1$, so $h_1$ (or $h_2$) follows in closed form. If even 0 m clears by more than asked, or the antenna would have to be higher than 100 km, the page says so.</li>
<li><b>Highest obstacle:</b> $h_o = h_{ray} - c_{req}\\,F_1$, for the required clearance.</li>
<li><b>Antenna height for a line-of-sight distance:</b> the one antenna needs a horizon of $d_{LOS} - d_{h,other}$, and $h = a_e(1/\\cos(d_h/a_e) - 1)$. To choose this target, solve an antenna height and then click ◎ on the line-of-sight distance; clicking ◎ on the clearance makes the clearance the target again.</li>
</ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Check the clearance at the lowest k you expect, not only at 4/3: the bulge grows as $1/k$, and on long paths a cold, foggy morning can block a link that is clear at noon.</li>
<li>Trees grow and buildings go up: leave a few metres of margin over the obstacle height.</li>
<li>The model assumes one k along a nearly horizontal ray. For steep paths (more than about 5° from the horizontal) or antennas above a few kilometres, the real refractivity profile matters; the true horizon then lies between the k = 1 and the chosen-k values.</li>
<li>Below about 30 MHz the ground wave and the ionosphere carry signals far beyond the horizon, so line of sight is not the range limit there.</li>
<li>The knife-edge loss is a figure to add to the free-space loss; enter it as “other losses” on the link-budget page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>ITU-R P.526-16 (11/2025), <i>Propagation by diffraction</i>: §1 (effective earth radius), eq. 2 (Fresnel zone radius), eqs. 26–31 (single knife edge), §3–4 (spherical earth, rounded and multiple obstacles).</li>
<li>ITU-R P.530-19 (09/2025), <i>Propagation data and prediction methods required for the design of terrestrial line-of-sight systems</i>, §2.2.2 (clearance criteria, $k_e$ by path length).</li>
<li>ITU-R P.834, <i>Effects of tropospheric refraction on radiowave propagation</i>; ITU-R P.453, <i>The radio refractive index</i> (k from the refractivity gradient).</li>
<li>T. S. Rappaport, <i>Wireless Communications: Principles and Practice</i>, 2nd ed., Prentice Hall, 2002, §4.9 (Fresnel zones and knife-edge diffraction).</li>
<li>R. L. Freeman, <i>Radio System Design for Telecommunications</i>, 3rd ed., Wiley, 2007, ch. 2 (line-of-sight path profiles).</li>
<li>M. Abramowitz and I. A. Stegun, <i>Handbook of Mathematical Functions</i>, NBS, 1964, §7.3 (Fresnel integrals); W. H. Press et al., <i>Numerical Recipes</i>, §6.9 (their evaluation).</li>
</ul>`,
    },
  ],
};
