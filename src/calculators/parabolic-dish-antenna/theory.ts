import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Parabolic dish antennas — how this calculator works',
    lead:
      'A paraboloid turns the spherical wave of a feed at its focus into a plane wave across its aperture, so its gain grows with the aperture area in square wavelengths. This page computes the gain and beamwidth of a prime-focus dish from its diameter, focal ratio and feed, with the illumination, spillover and surface losses, and finds the diameter for a target gain or beamwidth.',
  },
  sections: [
    {
      title: 'Gain and efficiency',
      html: `<p>A uniformly lit, lossless aperture of diameter $D$ has a gain of $(\\pi D/\\lambda)^2$. A real dish reaches a fraction $\\eta$ of it:</p>
$$G = \\eta_{ap}\\,\\eta_r\\,\\eta_o \\left(\\frac{\\pi D}{\\lambda}\\right)^2,\\qquad A_e = \\frac{G\\lambda^2}{4\\pi}$$
<p>$\\eta_{ap}$ is the aperture efficiency of the feed and dish geometry (illumination × spillover), $\\eta_r$ the surface-error loss and $\\eta_o$ the other losses you enter (blockage by the feed and struts, feed ohmic and mismatch loss).</p>`,
    },
    {
      title: 'Geometry',
      html: `<p>For a paraboloid of focal length $F$ the depth and the half-angle the rim subtends at the focus are</p>
$$c = \\frac{D^2}{16F},\\qquad \\theta_0 = 2\\arctan\\frac{D}{4F}$$
<p>A ray leaving the focus at angle $\\theta'$ hits the dish at distance $r' = 2F/(1+\\cos\\theta')$ and leaves parallel to the axis at radius $\\rho = 2F\\tan(\\theta'/2)$. At $f/D = 0.25$ the focus lies in the rim plane ($\\theta_0 = 90°$).</p>`,
    },
    {
      title: 'Feed taper, illumination and spillover',
      html: `<p>The feed is modelled, as in Balanis §15.4.1, by a power pattern $G_f(\\theta') = 2(n+1)\\cos^n\\theta'$ in front and nothing behind. You give it either as the exponent $n$ or as its level at the rim, $10\\,n\\log_{10}\\cos\\theta_0$ dB. The rim also gets less power than the centre because it is further from the feed, so the edge illumination of the aperture is</p>
$$EI = 10\\,n\\log_{10}\\cos\\theta_0 + 20\\log_{10}\\frac{1+\\cos\\theta_0}{2}\\ \\text{dB}$$
<p>Feed power that misses the dish is lost (spillover); a tapered aperture uses its area less well (illumination):</p>
$$\\eta_s = 1-\\cos^{n+1}\\theta_0,\\qquad \\eta_{ap} = \\eta_s\\eta_t = \\cot^2\\frac{\\theta_0}{2}\\left|\\int_0^{\\theta_0}\\sqrt{G_f(\\theta')}\\tan\\frac{\\theta'}{2}\\,d\\theta'\\right|^2$$
<p>The two pull in opposite directions; the best compromise is $\\eta_{ap} \\approx 82$–83 % at an edge illumination of about −11 dB, whatever $n$ (for $n = 2$ at $\\theta_0 = 66°$, for $n = 4$ at 54°). The first graph shows this trade-off for your $f/D$. Real feeds, blockage and cross-polarisation bring practical dishes to 55–70 %.</p>`,
    },
    {
      title: 'Beamwidth and sidelobes',
      html: `<p>The aperture field follows the feed amplitude and the path length, $E(\\rho) \\propto \\sqrt{G_f(\\theta')}/r'$. Its far field is the radiation integral of a circular aperture,</p>
$$F(u) = \\int_0^1 E(t)\\,J_0(u t)\\,t\\,dt,\\qquad u = \\frac{\\pi D}{\\lambda}\\sin\\theta,$$
<p>which the page evaluates numerically to find the half-power point $u_3$, the first minimum and the first sidelobe. The beamwidth is $\\theta_{HP} = 2\\arcsin(u_3\\lambda/\\pi D) \\approx k\\,\\lambda/D$. A uniform aperture gives $u_3 = 1.616$ ($k = 58.9°$) and −17.6 dB sidelobes; a −10 to −12 dB edge illumination gives $k \\approx 65$–70° and sidelobes of about −25 to −28 dB (before blockage). In the “entered efficiency” mode you give $\\eta_{ap}$ and $k$ directly (70° is the usual rule of thumb).</p>`,
    },
    {
      title: 'Surface accuracy (Ruze)',
      html: `<p>Random deviations of the surface from the paraboloid, of rms value $\\varepsilon$ normal to the surface, scatter power out of the main beam:</p>
$$\\eta_r = \\exp\\left[-\\left(\\frac{4\\pi\\varepsilon}{\\lambda}\\right)^2\\right]$$
<p>$\\varepsilon = \\lambda/16$ costs 2.7 dB, $\\lambda/30$ about 0.7 dB. This sets the highest useful frequency of a dish: a mesh or a panel dish good to 1 mm rms is fine at 10 GHz but loses most of its gain at 100 GHz.</p>`,
    },
    {
      title: 'Solving for the diameter',
      html: `<ul>
<li><strong>Target gain</strong> (◎ on the gain while it is computed, or the diameter): every efficiency depends only on $f/D$, the feed and $\\varepsilon/\\lambda$, not on $D$, so $D = (\\lambda/\\pi)\\sqrt{G/\\eta}$ exactly.</li>
<li><strong>Target beamwidth</strong> (◎ on the beamwidth): $D = u_3\\lambda/(\\pi\\sin(\\theta_{HP}/2))$, or $k\\lambda/\\theta_{HP}$ in the entered mode.</li></ul>
<p>Both are the exact inverses of the forward equations, so the solved diameter fed back gives the target again.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Measure the gain in the far field, at least $2D^2/\\lambda$ away.</li>
<li>Below about 10 wavelengths across, aperture theory is rough and the feed blocks a large part of the dish.</li>
<li>Offset-fed dishes (most TV dishes) avoid blockage; their efficiency is similar, but their geometry differs from the prime-focus sketch here.</li>
<li>The phase centre of the feed must sit at the focus; an axial error of a fraction of a wavelength defocuses the beam (not modelled).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 4th ed., Wiley, 2016, §15.4 (prime-focus paraboloid, cosⁿ feed, aperture, spillover and taper efficiency).</li>
<li>S. Silver (ed.), <em>Microwave Antenna Theory and Design</em>, MIT Radiation Laboratory Series vol. 12, McGraw-Hill, 1949, ch. 6 (aperture theory) and ch. 12 (paraboloids).</li>
<li>J. Ruze, “Antenna tolerance theory — a review,” <em>Proc. IEEE</em>, vol. 54, no. 4, pp. 633–640, Apr. 1966.</li>
<li>W. L. Stutzman and G. A. Thiele, <em>Antenna Theory and Design</em>, 3rd ed., Wiley, 2012, ch. on reflector antennas (edge illumination and spherical spreading loss).</li>
</ul>`,
    },
  ],
};
