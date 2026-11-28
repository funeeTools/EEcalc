import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Shielding effectiveness — how this calculator works',
    lead:
      'A metal wall weakens a field in two ways: it reflects most of the wave at its surface, and it absorbs what enters as the induced currents die away over a few skin depths. This page computes both for a flat sheet with Schelkunoff’s transmission-line model, for a plane wave or for the near field of an electric or magnetic source, and then adds the leakage through slots, holes and waveguide-below-cutoff vents, which in a real enclosure usually set the answer.',
  },
  sections: [
    {
      title: 'Solid sheet: SE = A + R + B',
      html: `<p>Shielding effectiveness is the ratio of the field at a point without the shield to the field with it, in decibels. Schelkunoff treated a flat sheet as a short length of transmission line: the incident wave, with wave impedance $Z_w$, meets the metal, whose intrinsic impedance is</p>
$$\\eta_m = \\frac{1+j}{\\sigma\\delta},\\qquad |\\eta_m| = \\sqrt{\\frac{\\omega\\mu}{\\sigma}},\\qquad \\delta = \\frac{1}{\\sqrt{\\pi f\\mu_0\\mu_r\\sigma}}$$
<p>With $K = Z_w/\\eta_m$ and the propagation constant in the metal $\\gamma = (1+j)/\\delta$, the result splits into three terms:</p>
$$A = 20\\log_{10}|e^{\\gamma t}| = 8.686\\,\\frac{t}{\\delta}\\ \\text{dB},\\qquad R = 20\\log_{10}\\left|\\frac{(1+K)^2}{4K}\\right|,\\qquad B = 20\\log_{10}\\left|1-\\left(\\frac{K-1}{K+1}\\right)^2 e^{-2\\gamma t}\\right|$$
<p>$A$ is the absorption (8.7 dB per skin depth), $R$ the reflection at the two faces and $B$ the correction for the wave that bounces back and forth inside the sheet. $B$ is negative and matters only for sheets thinner than a few skin depths; once $A$ exceeds about 10 dB it is negligible. For a good conductor $|K| \\gg 1$ and $R \\approx 20\\log_{10}(|Z_w|/4|\\eta_m|)$, which with Ott’s relative conductivity $\\sigma_r$ (copper = 1) becomes his familiar shortcuts:</p>
$$R_{\\text{plane}} = 168 + 10\\log\\frac{\\sigma_r}{\\mu_r f},\\quad R_E = 322 + 10\\log\\frac{\\sigma_r}{\\mu_r f^3 r^2},\\quad R_H = 14.6 + 10\\log\\frac{f r^2\\sigma_r}{\\mu_r}$$
<p>The page evaluates the exact expression (the product of the three terms is $\\cosh\\gamma t + \\tfrac12(K + 1/K)\\sinh\\gamma t$) and shows Ott’s value for comparison. The two agree within about 0.1 dB while $|K| \\gg 1$. For low-frequency magnetic fields $|K|$ approaches 1, the shortcut $R_H$ goes negative and only the exact form is meaningful.</p>
<p><strong>Thin films.</strong> For $t \\ll \\delta$ the result tends to $SE \\approx 20\\log_{10}(1 + Z_w\\sigma t/2)$. This is why a 1 µm copper film still gives about 80 dB against a plane wave at 10 MHz, although it absorbs almost nothing.</p>`,
    },
    {
      title: 'Wave impedance: plane wave and near field',
      html: `<p>Far from a source (beyond about $\\lambda/2\\pi$) every field is a plane wave with $Z_w = \\eta_0 = 377\\ \\Omega$. Closer in, a short wire or a high-voltage node produces a mostly electric, high-impedance field, and a current loop a mostly magnetic, low-impedance field. The page takes the broadside wave impedance of a small electric dipole or a small loop exactly from their field equations:</p>
$$Z_E = \\eta_0\\,\\frac{1 + \\frac{1}{jkr} - \\frac{1}{(kr)^2}}{1 + \\frac{1}{jkr}},\\qquad Z_H = \\frac{\\eta_0^2}{Z_E}$$
<p>For $kr \\ll 1$ these tend to $|Z_E| = 1/(2\\pi f\\varepsilon_0 r)$ and $|Z_H| = 2\\pi f\\mu_0 r$, the values Ott and Paul use, and for $kr \\gg 1$ both become 377 Ω, so there is no jump at $\\lambda/2\\pi$. High-impedance fields are reflected very strongly, while low-impedance magnetic fields are hardly reflected at all. Low-frequency magnetic fields are therefore the hard case: the shielding must come from absorption, which needs thickness and permeability.</p>
<p>Putting a near-field wave impedance into the plane-sheet formula is the standard engineering estimate, but it is an approximation: a real near field is not uniform over the sheet. Treat near-field results as estimates good to a few dB, not as exact values.</p>`,
    },
    {
      title: 'Apertures and waveguides below cutoff',
      html: `<p>A slot or hole leaks like a slot antenna, and what matters is its <em>longest dimension</em> $L$, not its area. A long thin seam leaks as much as a square hole of the same length. Ott’s estimate for one aperture is</p>
$$SE_{\\text{ap}} = 20\\log_{10}\\frac{\\lambda}{2L}\\ \\ (L \\le \\lambda/2)$$
<p>It is 0 dB when $L = \\lambda/2$, where the slot resonates. That is why $\\lambda/20$ (about 20 dB) is the usual upper limit for an opening. $n$ equal apertures close together (within $\\lambda/2$) reduce the shielding by a further $20\\log_{10}\\sqrt n$. This is why a vent made of many small holes still beats one large opening.</p>
<p>A hole deeper than its width acts as a waveguide below its cutoff frequency, and the field decays along it:</p>
$$A_{wg} = 8.686\\,\\alpha\\,d,\\qquad \\alpha = \\frac{2\\pi}{\\lambda_c}\\sqrt{1-(f/f_c)^2}$$
<p>Here $\\lambda_c = 2L$ for a rectangular hole and $\\lambda_c = \\pi D/1.841 = 1.706\\,D$ for a round one. Well below cutoff this is Ott’s $27.3\\,d/L$ and $32\\,d/D$ dB. Honeycomb vents use exactly this. The page adds $A_{wg}$ to the aperture term. Above cutoff the hole is an open waveguide and the depth adds nothing.</p>
<p>The sheet and the apertures are two paths in parallel. The page adds their leaking fields in phase, which is the worst case:</p>
$$SE = -20\\log_{10}\\left(10^{-SE_{\\text{sheet}}/20} + 10^{-SE_{\\text{ap}}/20}\\right)$$
<p>So a wall is never better than its weakest path. At high frequency the solid metal gives thousands of dB, and the apertures set the answer.</p>`,
    },
    {
      title: 'Solving for thickness or aperture length',
      html: `<p>Click ◎ on the sheet thickness or the aperture length to make the shielding effectiveness the target. The page then finds the thickness (or the longest aperture) that gives exactly that total, by root finding (a scan, then Brent’s method) on the same forward model. Feeding the answer back therefore reproduces the target. A target the apertures cannot reach, or one the solid sheet alone cannot reach, is reported with the limiting value.</p>`,
    },
    {
      title: 'Practical notes and limits',
      html: `<ul>
<li><strong>Permeability is not constant.</strong> Steel’s μr ≈ 1000 and mu-metal’s ≈ 20 000 are low-frequency values. They fall with frequency (mu-metal is little better than steel above about 100 kHz) and with field strength (saturation near strong magnets or transformers), and mu-metal loses much of its permeability if it is bent or machined after annealing.</li>
<li><strong>Seams and joints</strong> are apertures: a seam between screws is a slot as long as the screw spacing, unless a gasket bridges it. Painted or anodised mating faces do not conduct.</li>
<li><strong>Cables</strong> that pass through a shield without filtering or a 360° bond carry interference straight through it and usually defeat everything computed here.</li>
<li>Values above about 100–120 dB are theoretical. Real enclosures are limited by their joints and penetrations.</li>
<li>The model assumes an infinite flat sheet at normal incidence. Oblique incidence, curvature, enclosure resonances and the aperture’s position relative to the source are not included.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>S. A. Schelkunoff, <em>Electromagnetic Waves</em>, Van Nostrand, 1943 (transmission-line theory of shielding by plane sheets).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 6 (absorption, reflection, near-field shielding, apertures, waveguide below cutoff, the relative conductivity and permeability table).</li>
<li>C. R. Paul, <em>Introduction to Electromagnetic Compatibility</em>, 2nd ed., Wiley, 2006, ch. 11 (exact far-field shielding effectiveness, near-field sources, apertures).</li>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 3rd ed., Wiley, 2005, §4.2 and §5.2 (fields of the infinitesimal dipole and the small loop).</li>
</ol>`,
    },
  ],
};
