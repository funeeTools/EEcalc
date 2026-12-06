import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Hollow waveguides — how this calculator works',
    lead:
      'A hollow metal pipe carries electromagnetic waves only in discrete field patterns (modes), each of which travels above its own cutoff frequency and decays below it. This page solves the textbook boundary-value problem for a rectangular or a round pipe with a uniform filling: cutoff, guide wavelength, velocities and wave impedance follow exactly, the wall loss comes from the power-loss (perturbation) method with smooth walls, and the number of propagating modes is counted exactly.',
  },
  sections: [
    {
      title: 'Modes and how they are named',
      html: `<p>Inside a hollow guide there is no TEM wave. The fields split into <b>TE</b> modes (no electric field along the guide, $E_z = 0$) and <b>TM</b> modes (no magnetic field along it, $H_z = 0$). Each mode carries two whole-number indices, and this page always enters them in the order they are written in the mode name:</p>
<ul>
<li><b>Rectangular</b>, broad wall $a$, narrow wall $b$: $\\mathrm{TE}_{mn}$, $\\mathrm{TM}_{mn}$ with $m$ half-wave variations across $a$ and $n$ across $b$. TE needs $(m,n) \\ne (0,0)$; TM needs $m, n \\ge 1$. The dominant mode is $\\mathrm{TE}_{10}$ when $a > b$.</li>
<li><b>Circular</b>, radius $a$: $\\mathrm{TE}_{nm}$, $\\mathrm{TM}_{nm}$ with $n$ full field cycles around the circumference and $m$ the radial order, the $m$-th root of a Bessel function. The dominant mode is $\\mathrm{TE}_{11}$, then $\\mathrm{TM}_{01}$. Every mode with $n \\ge 1$ exists in two polarisations rotated by $90°/n$; the mode count lists each name once and gives the number of field patterns separately.</li>
</ul>`,
    },
    {
      title: 'Cutoff, guide wavelength, velocities and impedance',
      html: `<p>Each mode has a cutoff wavenumber $k_c$ set by the cross-section alone:</p>
$$\\text{rect: } k_c = \\pi\\sqrt{\\left(\\frac{m}{a}\\right)^2 + \\left(\\frac{n}{b}\\right)^2},\\qquad \\text{circ: } k_c = \\frac{p'_{nm}}{a}\\ (\\mathrm{TE}),\\quad k_c = \\frac{p_{nm}}{a}\\ (\\mathrm{TM})$$
<p>where $p_{nm}$ is the $m$-th zero of $J_n(x)$ and $p'_{nm}$ the $m$-th zero of $J_n'(x)$ (not counting $x = 0$). With the wavenumber of the filling $k = 2\\pi f\\sqrt{\\varepsilon_r}/c$ and its intrinsic impedance $\\eta = \\eta_0/\\sqrt{\\varepsilon_r}$:</p>
$$f_c = \\frac{c\\,k_c}{2\\pi\\sqrt{\\varepsilon_r}},\\qquad \\beta = \\sqrt{k^2 - k_c^2} = k\\sqrt{1 - (f_c/f)^2},\\qquad \\lambda_g = \\frac{2\\pi}{\\beta}$$
$$v_p = \\frac{\\omega}{\\beta},\\qquad v_g = \\frac{c^2}{\\varepsilon_r v_p},\\qquad Z_{TE} = \\frac{k\\eta}{\\beta},\\qquad Z_{TM} = \\frac{\\beta\\eta}{k}$$
<p>A filling lowers every cutoff by $\\sqrt{\\varepsilon_r}$. The phase velocity exceeds the speed of light in the filling while the group velocity (the speed of energy and of a pulse) stays below it, and $v_p v_g = c^2/\\varepsilon_r$. Below cutoff $\\beta$ becomes imaginary: the field decays as $e^{-\\alpha z}$ with $\\alpha = \\sqrt{k_c^2 - k^2}$, about $8.686\\,\\alpha$ dB per metre, and the wave impedance is reactive — inductive for TE ($+j\\omega\\mu/\\alpha$), capacitive for TM. That decay is what makes a tube or honeycomb cell a vent that blocks RF: a cell several times longer than its width attenuates far below its cutoff by tens of dB.</p>`,
    },
    {
      title: 'Bessel zeros and the exact mode count',
      html: `<p>The circular zeros are computed, not looked up: $J_n(x)$ comes from Miller’s backward recurrence $J_{k-1} = (2k/x)J_k - J_{k+1}$, normalised with $J_0 + 2\\sum J_{2k} = 1$, and each zero is bracketed and bisected to about $10^{-15}$. They agree with Abramowitz &amp; Stegun Table 9.5 ($p'_{11} = 1.84118$, $p_{01} = 2.40483$, $p'_{01} = p_{11} = 3.83171$ …). Roots are tabulated to $n \\le 12$, $m \\le 12$, which covers every selectable mode and the 16 lowest modes of any pipe.</p>
<p>The number of propagating modes is counted exactly for any size and frequency. Rectangular modes are lattice points $(m/a, n/b)$ inside the circle of radius $2f\\sqrt{\\varepsilon_r}/c$, counted row by row. For the round pipe one recurrence pass at $x = ka$ gives the sign of $J_n(x)$ and $J_n'(x)$ for every order. Because the zeros of $J_n$ and $J_{n+1}$ interlace, the number of zeros below $x$ drops by 0 or 1 from one order to the next, and the sign of $J_{n+1}(x)$ (positive before its first zero, then alternating) says which; the zeros of $J_n'$ alternate with those of $J_n$, which fixes the TE count the same way. No table limit applies, and the count for a very large pipe approaches Weyl’s estimate $(ka)^2/2$ field patterns.</p>`,
    },
    {
      title: 'Loss',
      html: `<p>The walls are treated as smooth, thick good conductors with surface resistance $R_s = \\sqrt{\\omega\\mu_0/2\\sigma}$ (skin depth $\\delta = \\sqrt{2/\\omega\\mu_0\\sigma}$). The power-loss method integrates $\\tfrac12 R_s |H_{tan}|^2$ of the lossless fields around the walls and divides by twice the power flow: $\\alpha_c = P_{loss}/2P$. For a rectangular mode, with $X = m\\pi/a$, $Y = n\\pi/b$ and the wall integrals $c_m = \\int\\cos^2$, $s_m = \\int\\sin^2$ along a wall ($L/2$ each, or $L$ and $0$ when the index is 0):</p>
$$\\alpha_{c,TE} = \\frac{R_s\\left[X^2 s_m(a) + Y^2 s_n(b) + \\frac{k_c^4}{\\beta^2}\\big(c_m(a) + c_n(b)\\big)\\right]}{Z_{TE}\\left[X^2 s_m(a)\\,c_n(b) + Y^2 c_m(a)\\,s_n(b)\\right]},\\qquad \\alpha_{c,TM} = \\frac{2R_s\\,(Y^2 a + X^2 b)}{Z_{TM}\\,k_c^2\\,a\\,b}$$
<p>For $\\mathrm{TE}_{10}$ this is the familiar $\\alpha_c = R_s(2b\\pi^2 + a^3k^2)/(a^3 b\\,\\beta k\\eta)$. In the round pipe:</p>
$$\\alpha_{c,TE_{nm}} = \\frac{R_s}{a\\eta\\sqrt{1-(f_c/f)^2}}\\left[\\left(\\frac{f_c}{f}\\right)^2 + \\frac{n^2}{p'^2_{nm} - n^2}\\right],\\qquad \\alpha_{c,TM_{nm}} = \\frac{R_s}{a\\eta\\sqrt{1-(f_c/f)^2}}$$
<p>The $\\mathrm{TE}_{0m}$ modes have no longitudinal wall current, so their loss keeps falling as $f^{-3/2}$ — the basis of low-loss millimetre-wave and long-haul round guides. The filling adds $\\alpha_d = k^2\\tan\\delta/2\\beta$ for any mode (valid for $\\tan\\delta \\ll 1$). Both terms grow without limit as $f \\to f_c$ because the group velocity goes to zero; the formulas assume the operating point is not within a few per cent of cutoff, and the page warns there. Real guides measure 10–50 % above the smooth-wall value because of roughness, plating and joints.</p>`,
    },
    {
      title: 'Single-mode band and power handling',
      html: `<p>A guide is used single-mode between the dominant cutoff and the next distinct one. A standard rectangular guide ($b \\approx a/2$) has an octave, $f_{c,TE_{10}}$ to $f_{c,TE_{20}} = 2f_{c,TE_{10}}$, but the recommended working band is about $1.25$ to $1.9\\,f_{c,TE_{10}}$: lower and the loss and dispersion climb, higher and $\\mathrm{TE}_{20}$ / $\\mathrm{TE}_{01}$ are close enough for any step to excite them. The EIA WR sizes are chosen so their published bands sit in this window. A square guide has no single-mode band at all, because $\\mathrm{TE}_{10}$ and $\\mathrm{TE}_{01}$ share one cutoff. The round pipe is single-mode from $p'_{11}$ to $p_{01}$, a ratio of only 1.306.</p>
<p>The rectangular page also rates $\\mathrm{TE}_{10}$ power: the field peaks at the centre of the broad wall, $E_y = E_0\\sin(\\pi x/a)$, so the power that puts the breakdown field $E_{bd}$ there is</p>
$$P_{max} = \\frac{a\\,b\\,E_{bd}^2}{4 Z_{TE_{10}}} = \\frac{a\\,b\\,E_{bd}^2}{4\\eta}\\sqrt{1 - (f_c/f)^2}$$
<p>This is the theoretical figure for a matched, dry, clean guide; a standing wave raises the peak field by up to $(1+|\\Gamma|)$, and humidity, altitude and dust lower $E_{bd}$, so derate by at least 2.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<p>The cutoff and guide-wavelength boxes are normally answers (green). Click ◎ on the cutoff to make it a target: the page then solves the broad wall (or the radius) of the selected mode exactly, $a = m/\\sqrt{(2f_c\\sqrt{\\varepsilon_r}/c)^2 - (n/b)^2}$ or $a = p\\,c/(2\\pi f_c\\sqrt{\\varepsilon_r})$. Click ◎ on the guide wavelength to make it a target: the frequency is solved from $k = \\sqrt{(2\\pi/\\lambda_g)^2 + k_c^2}$; click ◎ on the size after that to keep the frequency and solve the size instead, from $k_c = \\sqrt{k^2 - (2\\pi/\\lambda_g)^2}$. Every inverse is the closed-form inverse of the same cutoff relation, so a solved value fed back reproduces the target. Some targets have no answer: a mode with no variation across the broad wall ($m = 0$) cannot be tuned by it, the narrow wall alone may already set a higher cutoff, and a guide wavelength can never be shorter than the wavelength in the filling. Switching the shape or the mode type returns to the analysis, because the old target belonged to another mode.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Stay at least 25 % above the cutoff of the mode you use and below the next cutoff by a similar margin; near cutoff the loss and the group delay climb steeply.</li>
<li>In an overmoded guide (the low-loss $\\mathrm{TE}_{01}$ round guide, a waveguide used far above its band) bends, flanges and dents convert power into the other propagating modes; such runs need mode filters and very straight pipe.</li>
<li>$\\mathrm{TE}_{01}$ and $\\mathrm{TM}_{11}$ have the same cutoff in a round pipe, so any bend couples them. $\\mathrm{TM}_{01}$ is rotationally symmetric, which is why rotary joints use it.</li>
<li>A vent or honeycomb panel works because every mode is far below cutoff: the dominant mode’s decay rate sets the attenuation per unit depth, roughly $27.3/w$ dB per unit length for a square cell of width $w$ ($\\mathrm{TE}_{10}$) and $32/d$ for a round hole of diameter $d$ ($\\mathrm{TE}_{11}$), well below cutoff.</li>
<li>Plated, rough or corroded walls raise the conductor loss above the smooth-wall value; use the guide maker’s attenuation data for a budget and this page to compare sizes and modes.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <i>Microwave Engineering</i>, 4th ed., Wiley, 2012 — §3.1 (TE/TM solutions, wave impedance, dielectric loss eq. 3.29), §3.3 (rectangular guide, TE₁₀ loss eq. 3.96, example 3.1), §3.4 (circular guide, TE₁₁ loss eq. 3.133, Tables 3.4–3.5, example 3.2); App. F (conductivities), G (dielectrics), I (WR guide data).</li>
<li>R. E. Collin, <i>Foundations for Microwave Engineering</i>, 2nd ed., IEEE Press / McGraw-Hill, 1992 — ch. 3, perturbation method for conductor loss.</li>
<li>S. Ramo, J. R. Whinnery, T. Van Duzer, <i>Fields and Waves in Communication Electronics</i>, 3rd ed., Wiley, 1994 — §8.4, attenuation of rectangular TE and TM modes.</li>
<li>N. Marcuvitz, <i>Waveguide Handbook</i>, MIT Radiation Laboratory Series vol. 10, McGraw-Hill, 1951 — §2.2 and §2.3, rectangular and circular guide data.</li>
<li>M. Abramowitz, I. A. Stegun, <i>Handbook of Mathematical Functions</i>, NBS AMS 55, 1964 — Table 9.5, zeros of $J_n$ and $J_n'$.</li>
<li>NIST Digital Library of Mathematical Functions — §3.6(vi) Miller’s algorithm, §10.6 recurrences, §10.21(i) interlacing of Bessel zeros.</li>
<li>EIA RS-261-B, <i>Rectangular Waveguides (WR3 to WR2300)</i>; IEC 60153-2, hollow metallic waveguides, ordinary rectangular guides.</li>
</ul>`,
    },
  ],
};
