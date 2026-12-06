import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Skin depth and AC resistance — how this calculator works',
    lead:
      'An alternating current does not use the whole conductor: the changing magnetic field inside the metal pushes the current toward the surface. This page gives the skin depth for any metal and frequency, and what it does to the resistance of a round wire (the exact Bessel-function solution) or a PCB trace (a uniform skin layer or the exact one-dimensional solution), plus how much of a trace’s current lies within a given depth.',
  },
  sections: [
    {
      title: 'Skin depth and surface resistance',
      html: `<p>In a good conductor the current density falls exponentially below the surface, $|J(z)| = |J_0|\\,e^{-z/\\delta}$, with the skin depth</p>
$$\\delta = \\sqrt{\\frac{\\rho}{\\pi f \\mu_0 \\mu_r}} = \\frac{1}{\\sqrt{\\pi f \\mu_0 \\mu_r \\sigma}}.$$
<p>For annealed copper at 20 °C this is 66.1 µm at 1 MHz, 8.5 mm at 60 Hz and 2.09 µm at 1 GHz. A conductor many skin depths thick behaves like a sheet one skin depth thick, so its resistance per square is the surface resistance $R_s = \\rho/\\delta = \\sqrt{\\pi f \\mu_0 \\mu_r \\rho}$.</p>
<p>The phase of the current also turns with depth, by one radian per skin depth. The page keeps the material in one model for both conductors: resistivity at 20 °C, a linear temperature coefficient, $\\rho(T) = \\rho_{20}[1 + \\alpha_{20}(T - 20\\,°\\text{C})]$, and the relative permeability $\\mu_r$. Ferromagnetic metals (iron, nickel, most steels) have a much smaller skin depth, but their $\\mu_r$ depends on the alloy, the field and the frequency, so treat their results as estimates. The formula assumes a good conductor, $\\sigma \\gg \\omega\\varepsilon_0$; the page warns when $\\sigma/(\\omega\\varepsilon_0)$ drops below 100.</p>`,
    },
    {
      title: 'Plating and sheet thickness',
      html: `<p>Since $|J|$ falls to $e^{-3} \\approx 5\\,\\%$ at $3\\delta$ and to $e^{-5} \\approx 0.7\\,\\%$ at $5\\delta$, a plating or shield three skin depths thick already carries almost all the current: its surface resistance is only about 0.34 % above that of a thick conductor, and at five skin depths within about 0.013 %. This is why a few micrometres of silver or gold on a waveguide or connector set its RF loss, and why the nickel under an ENIG finish (a magnetic, poorer conductor) adds loss at GHz frequencies. ENEPIG keeps that nickel layer; only nickel-free finishes such as immersion silver, OSP or EPIG avoid it.</p>`,
    },
    {
      title: 'Round wire: the exact solution',
      html: `<p>For an isolated straight solid wire of radius $a$ the internal impedance per metre is (Schelkunoff 1934)</p>
$$\\frac{Z_i}{R_{dc}} = \\frac{z}{2}\\,\\frac{J_0(z)}{J_1(z)},\\qquad z = (1 - j)\\,\\frac{a}{\\delta},\\qquad R_{dc} = \\frac{\\rho}{\\pi a^2}.$$
<p>The real part is $R_{ac}/R_{dc}$; the imaginary part is $\\omega L_{int}/R_{dc}$, the internal inductance, which falls from $\\mu/8\\pi$ (50 nH/m for copper) at DC toward zero as the current leaves the centre. The page evaluates the Bessel functions by their power series up to $a/\\delta = 30$ and by the Hankel asymptotic expansion above; the two agree to about $10^{-12}$ at the crossover. Two simpler estimates are shown with their error against the exact value:</p>
<ul>
<li>the <b>one-δ annulus</b>: all current uniform in a ring one skin depth thick, $R_{ac}/R_{dc} = a^2/(2a\\delta - \\delta^2)$; at most 5.4 % high (near $a \\approx 2\\delta$) and good for $a \\gg \\delta$;</li>
<li>the <b>large-wire series</b> $R_{ac}/R_{dc} \\approx a/2\\delta + 1/4 + 3\\delta/32a$, the asymptotic form of the exact result, shown for $a \\ge 2\\delta$.</li>
</ul>
<p>When the radius is below the skin depth the current is nearly uniform and $R_{ac}/R_{dc} \\approx 1 + (a/\\delta)^4/48$. Proximity to a return conductor, neighbouring turns in a coil, and stranding all change the result; litz wire exists precisely to defeat the skin effect with strands thinner than $\\delta$.</p>`,
    },
    {
      title: 'PCB trace: share within a depth',
      html: `<p>For a conductor much thicker than the skin depth the share of the current density magnitude within depth $x$, and the share of the loss (which goes with $|J|^2$), are</p>
$$p_{J} = 1 - e^{-x/\\delta},\\qquad p_{loss} = 1 - e^{-2x/\\delta},$$
<p>so the depth that holds a share $p$ is $x = -\\delta\\ln(1-p)$ (half that for the loss). These are the half-space values; in a trace only a few skin depths thick all the current is within the copper anyway, and the page warns when $T < 3\\delta$. The table lists the shares at $\\delta$, $2\\delta$, $3\\delta$, $5\\delta$, $x$ and $T$.</p>`,
    },
    {
      title: 'PCB trace: AC resistance',
      html: `<p>The return current in a plane pulls the trace current to the facing surface. Two models give $R_{ac}/R_{dc}$:</p>
<ul>
<li><b>Uniform δ layer</b> (the usual board estimate, Johnson & Graham): the current is uniform within one skin depth of each carrying face — the face toward the plane ($A = W\\min(\\delta, T)$), both broad faces between two planes ($W\\min(2\\delta, T)$), or a δ-thick ring round the perimeter with no plane nearby. It equals the DC value below the onset frequency, where $\\delta = T$ (one plane), $T/2$ (two planes) or half the smaller side, $\\min(W,T)/2$ (no plane).</li>
<li><b>Exact 1-D</b> (Dowell 1966): the field solution across the thickness of a slab with the field on one side,
$$\\frac{R_{ac}}{R_{dc}} = \\Delta\\,\\frac{\\sinh 2\\Delta + \\sin 2\\Delta}{\\cosh 2\\Delta - \\cos 2\\Delta},$$
with $\\Delta = T/\\delta$ for a plane on one side and $\\Delta = T/2\\delta$ when both faces carry current (each half then behaves as a one-sided slab). It rises smoothly as $1 + 4\\Delta^4/45$ and tends to $\\Delta$ at high frequency.</li>
</ul>
<p>The two agree at low and high frequency and differ most, by 8.56 %, at $\\Delta = 1$. Both ignore the extra current at the trace edges, the loss in the return plane and surface roughness, so a real microstrip is within some tens of percent; the trace-width page adds a roughness factor. The current-density graph compares this trace’s exact profile with the thick-conductor exponential.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<p>The forward calculation goes from the frequency to the skin depth, the AC/DC ratio and (for a trace) the share within $x$. The skin depth, the ratio and the share are shown as calculated rows; click ◎ on one to make it a target:</p>
<ul>
<li>skin depth → the frequency, from the exact inverse $f = \\rho/(\\pi\\mu_0\\mu_r\\delta^2)$;</li>
<li>AC/DC ratio → the frequency, by Brent’s method on the exact ratio (it rises with frequency; a ratio of exactly 1 has no frequency, so the page starts from 2, “where the resistance doubles”);</li>
<li>share → the depth $x$ that holds it; then ◎ on the frequency solves the frequency at which that share lies within the entered $x$.</li>
</ul>
<p>Switching the conductor, the return path, the model or the share type returns to the analysis, because the target would mean something else.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>For a digital signal use the knee frequency $0.5/t_r$ (Johnson & Graham), not $0.35/t_r$, which is the 3 dB bandwidth.</li>
<li>At GHz frequencies the skin depth in copper is a few micrometres, comparable with the roughness of standard foil, which can double the loss; use smooth (very-low-profile) foil for long high-speed lines.</li>
<li>Resistivity rises about 0.4 % per °C for copper, and the skin depth with its square root.</li>
<li>Busbars at mains frequency: copper thicker than about 10 mm (above one skin depth of 8.5 mm at 60 Hz) gains little; flat bars or tubes use the metal better.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>S. Ramo, J. R. Whinnery, T. Van Duzer, <i>Fields and Waves in Communication Electronics</i>, 3rd ed., Wiley, 1994, §3.16–3.17, §5.12.</li>
<li>S. A. Schelkunoff, “The electromagnetic theory of coaxial transmission lines and cylindrical shields,” <i>Bell System Technical Journal</i> 13 (1934) 532–579.</li>
<li>F. E. Terman, <i>Radio Engineers’ Handbook</i>, McGraw-Hill, 1943, sec. 2.</li>
<li>M. Abramowitz, I. A. Stegun, <i>Handbook of Mathematical Functions</i>, 1964, §9.1, 9.2.5–9.2.10, 9.9.</li>
<li>P. L. Dowell, “Effects of eddy currents in transformer windings,” <i>Proc. IEE</i> 113(8), 1966, 1387–1394.</li>
<li>H. W. Johnson, M. Graham, <i>High-Speed Digital Design</i>, Prentice Hall, 1993, §4.5.</li>
<li>E. Bogatin, <i>Signal and Power Integrity — Simplified</i>, 3rd ed., Pearson, 2018, ch. 9.</li>
<li>IEC 60028:1925 (annealed copper); IEC 60889:1987 (hard-drawn aluminium wire); <i>CRC Handbook of Chemistry and Physics</i> (resistivity of the elements); <i>ASM Handbook</i> vol. 2 (alloys).</li>
</ul>`,
    },
  ],
};
