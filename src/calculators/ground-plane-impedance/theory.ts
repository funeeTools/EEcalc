import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Ground-plane return paths — how this calculator works',
    lead:
      'Every signal current comes back through the ground. This page works out the impedance of that return path in two common situations: a strip of plane the current has to squeeze through (a neck between plane areas, a ground finger or strap), and a signal trace crossing a slot or gap in its reference plane, which forces the return current round the end of the slot. It combines the skin-effect resistance of the copper with the partial inductance of the path and turns the inductance into ground bounce, V = L·ΔI/t_r. The impedance of a whole power/ground plane pair (cavity, spreading inductance) is on the power-plane impedance page.',
  },
  sections: [
    {
      title: 'Resistance and skin effect',
      html: `<p>A copper sheet of thickness $t$ carrying current on one face has the surface impedance (internal impedance of a plane conductor, Ramo–Whinnery–Van Duzer):</p>
$$Z_s = \\frac{1+j}{\\sigma\\delta}\\coth\\!\\Big((1+j)\\frac{t}{\\delta}\\Big),\\qquad \\delta = \\frac{1}{\\sqrt{\\pi f\\mu_0\\sigma}}$$
<p>At DC it is the sheet resistance $1/(\\sigma t)$ (0.49 mΩ/□ for 35 µm copper); once $t \\gg \\delta$ it is $(1+j)/(\\sigma\\delta)$ and grows as $\\sqrt f$ (1 oz copper is two skin depths thick at about 15 MHz). An isolated strip carries the current on both faces, so it is two half-thickness sheets in parallel. The resistance of a strip is $R_s$ times its number of squares, $\\ell/w$.</p>
<p>Under a signal trace at height $h$ the return current does not spread evenly; it concentrates under the trace (Ott):</p>
$$J(x) = \\frac{I}{\\pi h}\\,\\frac{1}{1 + (x/h)^2}$$
<p>Truncated to a plane of width $w$ ($U = w/2h$) and renormalised, the resistance per length is $R' = R_s\\,(U/(1+U^2) + \\arctan U)/(4h\\arctan^2U)$, which tends to $R_s/(2\\pi h)$ for a wide plane: only a strip about $2\\pi h$ wide is really used.</p>`,
    },
    {
      title: 'Partial inductance of a plane strip',
      html: `<p>The voltage between two points on one conductor is set by its <em>partial</em> inductance (Ruehli; Paul, <em>Inductance: Loop and Partial</em>). For two parallel filaments of length $\\ell$ a distance $d$ apart</p>
$$M(d) = \\frac{\\mu_0}{2\\pi}\\Big[\\ell\\,\\sinh^{-1}\\frac{\\ell}{d} - \\sqrt{\\ell^2 + d^2} + d\\Big]$$
<p>and a thin strip with uniform current is the average over every pair of filaments across its width:</p>
$$L_p = \\frac{2}{w^2}\\int_0^w (w - u)\\,M(u)\\,du$$
<p>evaluated numerically (64-point Gauss–Legendre). For $\\ell \\gg w$ it tends to Grover’s thin-tape formula $\\frac{\\mu_0\\ell}{2\\pi}[\\ln(2\\ell/w) + \\tfrac12 + 0.2235\\,w/\\ell]$, shown for comparison. The inductance falls only logarithmically with width: a strip 20 mm long is about 10 nH at 5 mm wide and still 2 nH at 120 mm. Above the crossover $f_x$ where $\\omega L_p = R(f)$ — tens of kHz for typical strips — the inductance dominates.</p>
<p>When the strip is the return of a trace above it, the trace’s current links the plane: the voltage along the plane is $(L_p - M)\\,dI/dt$, with both computed for the concentrated current $J(x)$ (the integrals use $x = h\\tan\\theta$, in which $J$ is uniform). For an infinitely wide, long plane the two cancel exactly — a solid plane under a trace has almost no ground bounce of its own; what remains comes from the plane’s finite size. That is the strongest argument for a solid reference plane.</p>`,
    },
    {
      title: 'A trace crossing a slot',
      html: `<p>If the plane under a trace has a slot, the return current cannot follow the trace across it and must go round the end. Seen from the crossing the slot is a slot line, shorted where it ends in copper, and the two sides are two stubs in parallel in the return path. Its inductance per length follows from the coplanar-strip conformal map (Gupta, Garg & Bahl) with the copper beside the slot $W_e$ wide:</p>
$$L' = \\mu_0\\frac{K(k)}{K(k')},\\quad k = \\frac{g}{g + 2W_e},\\qquad Z = jZ_{sl}\\tan\\beta a \\,\\|\\, jZ_{sl}\\tan\\beta b \;\\to\; j\\omega L'\\frac{ab}{a+b}$$
<p>with $a$ and $b$ the distances from the crossing to the two ends, $Z_{sl} = L'v$ and $v = c/\\sqrt{\\varepsilon_{eff}}$. A slot that runs off the plane edge (a split) leaves only the closed end: $j\\omega L'a$. $L'$ is about 0.4 nH/mm for a 0.5 mm slot, so a crossing 10 mm from the end of a 30 mm slot adds about 2.6 nH. Because $L'$ keeps falling (logarithmically) as $W_e$ grows, which is unphysical, $W_e$ is capped at the slot length.</p>
<p><b>How good is it?</b> This is an estimate. A published rule of thumb (Hall, Hall & McCall, <em>High-Speed Digital System Design</em>, 2000, ch. 6) gives $L \\approx 5D\\ln(D/W)$ nH with $D$ in inches — taken here as the detour each way (half the slot length; the distance to the closed end for a split) and $W$ the slot width — about 10 nH for a 30 mm × 0.5 mm slot, 2–4 times the slot-line model; Ott quotes “5 to 10 nH minimum” for a trace crossing a split. The page shows both and, by default, uses the larger for the ground bounce (the “Slot estimate” setting chooses). Treat the result as good to a factor of about 2–4 until it is checked with a field solver. At $\\ell_{slot} = \\lambda/2$ (a quarter wave with one open end) the slot resonates and radiates as a slot antenna, so the page warns as the frequency approaches it.</p>`,
    },
    {
      title: 'Ground bounce',
      html: `<p>A current step $\\Delta I$ with edge time $t_r$ through an inductance $L$ develops</p>
$$V_{gb} = L\\,\\frac{\\Delta I}{t_r}$$
<p>(Bogatin). With 100 mA switching in 1 ns, every nanohenry costs 100 mV, a large part of a logic noise margin. The knee frequency of the edge, $0.35/t_r$, shows where the impedance readout matters.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>For a target ground bounce the page finds the <b>strip width</b> or <b>strip length</b> (Brent’s method on the inductance, which falls with width and rises with length), the <b>longest slot</b> (the inductance rises with the far side $b$ towards the limit $L'a$), or in closed form the <b>fastest edge</b> $t_r = L\\Delta I/V$ and the <b>largest current step</b> $\\Delta I = Vt_r/L$. If the target can be met at any value, or at none, it says so.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Keep a solid plane under every fast trace; never route across a split or slot. If you must, place a stitching capacitor (or a copper bridge) right next to the crossing.</li>
<li>Width helps only logarithmically; length and edge rate help linearly. Short, wide returns and slower edges are the levers.</li>
<li>The models are quasi-static: the strip inductance assumes the strip is short compared with a wavelength, and the slot model needs the slot narrow compared with its length.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. E. Ruehli, “Inductance calculations in a complex integrated circuit environment”, <em>IBM J. Res. Dev.</em> 16(5), 1972, pp. 470–481 (partial inductance).</li>
<li>C. R. Paul, <em>Inductance: Loop and Partial</em>, Wiley, 2010 (partial inductance of filaments and strips).</li>
<li>F. W. Grover, <em>Inductance Calculations</em>, Van Nostrand, 1946 (thin-tape formula).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009 (ground-plane current distribution, slots in planes).</li>
<li>E. Bogatin, <em>Signal and Power Integrity — Simplified</em>, 3rd ed., Prentice Hall, 2018 (ground bounce, return-path discontinuities).</li>
<li>S. H. Hall, G. W. Hall, J. A. McCall, <em>High-Speed Digital System Design</em>, Wiley, 2000, ch. 6 (inductance of a slot in the return path).</li>
<li>K. C. Gupta, R. Garg, I. Bahl, P. Bhartia, <em>Microstrip Lines and Slotlines</em>, 2nd ed., Artech House, 1996 (coplanar strips, slot lines).</li>
<li>S. Ramo, J. R. Whinnery, T. Van Duzer, <em>Fields and Waves in Communication Electronics</em>, 3rd ed., Wiley, 1994 (internal impedance of plane conductors).</li>
</ul>`,
    },
  ],
};
