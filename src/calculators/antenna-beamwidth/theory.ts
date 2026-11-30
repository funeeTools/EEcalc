import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Antenna beamwidth — how this calculator works',
    lead:
      'A narrow beam puts the radiated power into a small solid angle, so beamwidth and gain are two views of the same thing. This page estimates directivity and gain from the −3 dB beamwidths (or a beamwidth from a target gain) with the classic closed forms, finds the aperture that produces a beam for a chosen illumination taper, works out the beam footprint at a distance, and analyses a uniform linear array.',
  },
  sections: [
    {
      title: 'Directivity from the beamwidths',
      html: `<p>Directivity is the peak radiation intensity divided by its average over the sphere, $D = 4\\pi/\\Omega_A$, where $\\Omega_A$ is the beam solid angle. Kraus approximates $\\Omega_A$ by the product of the two half-power widths (in radians):</p>
$$D \\approx \\frac{4\\pi}{\\Theta_E\\Theta_H} = \\frac{41\\,253}{\\theta_E^\\circ\\,\\theta_H^\\circ}$$
<p>Tai and Pereira instead assume a Gaussian main lobe, which gives</p>
$$D \\approx \\frac{32\\ln 2}{\\Theta_E^2+\\Theta_H^2} = \\frac{72\\,815}{\\theta_E^{\\circ 2}+\\theta_H^{\\circ 2}}$$
<p>For a round beam this is $16\\ln2/\\Theta^2$, 0.54 dB below Kraus. Both assume a single main lobe with negligible sidelobes. Real antennas put some power in sidelobes and spillover, so their directivity is lower than either formula. The <em>Tables</em> tab lists every estimate side by side, together with the exact directivity of a sidelobe-free beam of the same width: $U = \\cos^n\\theta$ with $n = \\ln 0.5/\\ln\\cos(\\Theta/2)$ has $D = 2(n+1)$. For narrow beams that reference lies between the two formulas, closer to Tai & Pereira.</p>
<p><strong>Sector antennas.</strong> ITU-R F.1336 (Annex 2) models a sector as a flat azimuth sector of width $\\varphi_s$ with a Gaussian elevation beam of width $\\theta_3$. Integrating over the sphere gives</p>
$$D = \\frac{4\\pi}{\\varphi_s\\theta_3\\sqrt{\\pi/(4\\ln2)}}\\,e^{\\theta_3^2/(16\\ln 2)} = \\frac{38\\,750}{\\varphi_s^\\circ\\theta_3^\\circ}\\,e^{\\theta_3^{\\circ2}/36\\,400}$$
<p>On this page $\\theta_E$ is the elevation width and $\\theta_H$ the azimuth sector.</p>`,
    },
    {
      title: 'Omnidirectional antennas',
      html: `<p>An antenna that is uniform in azimuth has only an elevation beamwidth $\\theta$ (in degrees). Three forms are offered:</p>
<ul>
<li>Pozar’s curve fit, used by ITU-R F.1336-5 (eq. 5a), was derived for a $\\cos^m$ elevation pattern of a broadside dipole array: $D = 191.0\\sqrt{0.818 + 1/\\theta} - 172.4$.</li>
<li>McDonald’s form $D \\approx 101/(\\theta - 0.0027\\,\\theta^2)$ is quoted by Balanis for omnidirectional patterns with minor lobes.</li>
<li>A Gaussian elevation beam over the full 360° (F.1336 eq. 23a): $D = (107.64/\\theta)\\,e^{\\theta^2/36\\,400}$. Below about 45° the exponential is within 6 % of 1.</li>
</ul>
<p>The exact reference is the directivity of $\\cos^m(e)$ in elevation, $D = 2\\,\\Gamma\\!\\left(\\tfrac{m+3}{2}\\right)/\\left(\\sqrt\\pi\\,\\Gamma\\!\\left(\\tfrac{m+2}{2}\\right)\\right)$. Pozar’s fit follows it closely. A half-wave dipole (78°, 2.15 dBi) and a short dipole (90°, 1.76 dBi) are good sanity checks.</p>`,
    },
    {
      title: 'Gain, and solving for a beamwidth',
      html: `<p>Gain is directivity times radiation efficiency, $G = \\eta D$. The aperture taper is already accounted for in the beamwidth, so $\\eta$ here covers only the conductor, dielectric and mismatch losses.</p>
<p>With ◎ on a beamwidth, the page holds the other beamwidth and finds the one that gives the target gain, with Brent’s method on the same forward formula. Feeding the answer back reproduces the target exactly. A target below 0 dBi of directivity (after removing the efficiency) has no answer, because a peak can never be below the average.</p>`,
    },
    {
      title: 'Aperture size for a beamwidth',
      html: `<p>A line source of length $L$ with illumination $a(x)$ radiates the Fourier transform of $a$. In $u = (L/\\lambda)\\sin\\theta$ its pattern is fixed by the taper alone:</p>
<ul>
<li>uniform: $\\operatorname{sinc} u$;</li>
<li>cosine: $\\cos(\\pi u)/(1-4u^2)$;</li>
<li>cosine²: $\\operatorname{sinc}u/(1-u^2)$;</li>
<li>Taylor $\\bar n$: $\\operatorname{sinc}u\\,\\prod_{n<\\bar n}(1-u^2/u_n^2)/(1-u^2/n^2)$, with $u_n = \\sigma\\sqrt{A^2+(n-\\tfrac12)^2}$, $A = \\cosh^{-1}(R)/\\pi$ and $\\sigma = \\bar n/\\sqrt{A^2+(\\bar n-\\tfrac12)^2}$.</li>
</ul>
<p>The page solves each pattern for its half-power point $u_h$, so that</p>
$$\\sin\\frac{\\theta}{2} = \\frac{k\\lambda}{L},\\qquad L = \\frac{k\\lambda}{\\sin(\\theta/2)}$$
<p>The beam factor is $k = 0.443$ for a uniform taper ($\\theta \\approx 50.8^\\circ\\lambda/L$), 0.594 for cosine and 0.720 for cosine². A circular aperture with $(1-r^2)^n$ illumination has the pattern $2^{n+1}(n+1)!\\,J_{n+1}(x)/x^{n+1}$ with $x = \\pi(D/\\lambda)\\sin\\theta$. Its uniform version gives $k = x_h/\\pi = 0.514$ ($\\theta \\approx 59.0^\\circ\\lambda/D$).</p>
<p>The aperture directivity $4\\pi A\\,\\varepsilon_t/\\lambda^2$ uses the taper efficiency $\\varepsilon_t$, which is 1, 0.81 and 0.67 for a uniform, cosine and cosine² line, and 1, 0.75 and 0.56 for the circular tapers. It is a useful cross-check on the beamwidth formulas. Reflector feeds, spillover and blockage are modelled on the <a href="#/antenna/parabolic-dish-antenna">parabolic dish</a> page.</p>`,
    },
    {
      title: 'Footprint',
      html: `<p>On a plane square to the beam axis at slant range $R$, the −3 dB contour is an ellipse with full widths $w = 2R\\tan(\\theta/2)$.</p>
<p>On flat ground, with the axis meeting the ground at grazing angle $\\varepsilon$, the antenna is at height $h = R\\sin\\varepsilon$. The near and far edges are the rays $\\varepsilon \\pm \\theta_E/2$ below the horizontal:</p>
$$x_{near} = \\frac{h}{\\tan(\\varepsilon + \\theta_E/2)},\\qquad x_{far} = \\frac{h}{\\tan(\\varepsilon-\\theta_E/2)}$$
<p>When $\\varepsilon \\le \\theta_E/2$ the upper edge never reaches the ground. The width across the beam is $2R\\tan(\\theta_H/2)$ at the footprint centre, and it grows toward the far edge. For base-station tilt with earth curvature, see the <a href="#/antenna/antenna-downtilt">antenna downtilt</a> page.</p>`,
    },
    {
      title: 'Uniform linear array',
      html: `<p>$N$ equal elements with spacing $d$ and progressive phase $\\beta$ have the array factor</p>
$$AF = \\frac{\\sin(N\\psi/2)}{N\\sin(\\psi/2)},\\qquad \\psi = kd\\cos\\theta + \\beta$$
<p>Here $\\theta$ is measured from the array axis. A beam at $\\theta_0$ needs $\\beta = -kd\\cos\\theta_0$: broadside is $\\beta = 0$, ordinary endfire $\\beta = -kd$.</p>
<p>The page finds the −3 dB points of $|AF|$ numerically. An endfire beam is a cone around the axis, so its width is twice the half-width. The directivity of isotropic elements is exact:</p>
$$D = \\frac{N^2}{N + 2\\sum_{m=1}^{N-1}(N-m)\\,\\frac{\\sin(mkd)}{mkd}\\cos(m\\beta)}$$
<p>For long arrays this tends to $2Nd/\\lambda$ broadside and $4Nd/\\lambda$ endfire. Balanis’ approximate widths $2[\\pi/2-\\cos^{-1}(1.391\\lambda/\\pi Nd)]$ and $2\\cos^{-1}(1-1.391\\lambda/\\pi Nd)$ are shown for comparison.</p>
<p>Grating lobes appear where $\\psi = 2\\pi m$ ($m \\ne 0$) falls in visible space. They are avoided when $d/\\lambda < 1/(1+|\\cos\\theta_0|)$: $\\lambda$ broadside, $\\lambda/2$ endfire. Real elements multiply $AF$ by their own pattern, which can suppress a grating lobe but not remove it.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 4th ed., Wiley, 2016: §2.7 (directivity from beamwidths, Kraus, Tai & Pereira, McDonald, Pozar), ch. 6 (uniform linear arrays, broadside and endfire beamwidths and directivity), §7.6 (Taylor line source), ch. 12 (aperture distributions).</li>
<li>J. D. Kraus, R. J. Marhefka, <em>Antennas for All Applications</em>, 3rd ed., McGraw-Hill, 2002, ch. 2 (beam solid angle and directivity).</li>
<li>C. T. Tai, C. S. Pereira, “An approximate formula for calculating the directivity of an antenna,” <em>IEEE Trans. Antennas Propag.</em>, vol. 24, no. 2, p. 235, 1976.</li>
<li>D. M. Pozar, “Directivity of omnidirectional antennas,” <em>IEEE Antennas Propag. Mag.</em>, vol. 35, no. 5, pp. 50–51, 1993.</li>
<li>Recommendation ITU-R F.1336-5 (01/2019), Annex 1 eq. (5a) and Annex 2 eqs. (21)–(23).</li>
<li>T. T. Taylor, “Design of line-source antennas for narrow beamwidth and low side lobes,” <em>IRE Trans. Antennas Propag.</em>, vol. 3, no. 1, pp. 16–28, 1955.</li>
<li>W. L. Stutzman, G. A. Thiele, <em>Antenna Theory and Design</em>, 3rd ed., Wiley, 2012 (aperture tapers and beam factors).</li>
</ul>`,
    },
  ],
};
