import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Thermal resistance network — how this calculator works',
    lead:
      'Steady heat flow obeys the same rules as current in a resistor network: temperature plays the part of voltage, power the part of current, and each layer or surface the part of a resistor. This page builds such a network from one heat source: a shared series path from the junction, then up to three parallel paths to the air. It computes every node temperature and the share of heat in each path, and inverts the network for the power, the ambient or one resistance that meets a junction-temperature target. Layer resistances can be entered directly or computed from geometry and material, following Incropera’s treatment of thermal circuits.',
  },
  sections: [
    {
      title: 'Series and parallel thermal resistances',
      html: `<p>A temperature difference $\\Delta T$ across a resistance $R_\\theta$ drives the heat $q = \\Delta T / R_\\theta$ (Incropera ch. 3). Resistances in series add; parallel paths combine through their conductances, and the heat divides in proportion to them:</p>
$$R_{par} = \\Bigl(\\sum_b \\frac{1}{R_b}\\Bigr)^{-1} \\qquad q_b = P\\,\\frac{R_{par}}{R_b}$$
$$T_J = T_A + P\\,\\bigl(R_{shared} + R_{par}\\bigr)$$
<p>where $R_b$ is the sum of the elements on path $b$ and $R_{shared}$ the sum of the shared elements between the junction and the split node. A typical power device has a shared die-to-case resistance, then path A through the interface and the heatsink and path B through the leads into the board. An exposed-pad package has the opposite emphasis: most heat goes down through vias and planes, a little leaves through the top.</p>
<p>The model is one-dimensional and steady: each element has one temperature on each face, and there is one heat source. Several sources on one network interact (the hot board under one part warms its neighbour) and are not handled here.</p>`,
    },
    {
      title: 'Conduction, convection and spreading',
      html: `<p><strong>Conduction</strong> through a layer of thickness $L$, area $A$ and conductivity $k$, and <strong>convection</strong> from a surface of area $A$ with heat transfer coefficient $h$ (Incropera eqs. 3.6 and 3.9):</p>
$$R_{cond} = \\frac{L}{k\\,A} \\qquad R_{conv} = \\frac{1}{h\\,A}$$
<p>The material list gives bulk conductivities at 300 K from Incropera’s tables (copper 401, aluminium 237, silicon 148, polycrystalline alumina 36 W/m·K…). Real joints add a contact resistance at each face, which depends on pressure, flatness and filler; enter it as its own element. For $h$, Incropera’s table 1.1 gives 2–25 W/m²K for free convection in gases and 25–250 W/m²K for forced convection; radiation adds a few W/m²K near room temperature.</p>
<p><strong>Spreading.</strong> When a small source sits on a larger plate, the heat must spread sideways before it reaches the whole base, and the 1-D formula underestimates the resistance. The <em>spreader on sink</em> element uses the closed form of Lee, Song, Au and Moran (1995) for a centred source of area $A_s$ on a plate of area $A_p$, thickness $t$ and conductivity $k$, cooled on its far side by a sink of average resistance $R_0$:</p>
$$\\varepsilon = \\sqrt{A_s/A_p},\\quad \\tau = t/b,\\quad Bi = \\frac{1}{\\pi k b R_0},\\quad \\lambda = \\pi + \\frac{1}{\\varepsilon\\sqrt{\\pi}}$$
$$\\Phi = \\frac{\\tanh(\\lambda\\tau) + \\lambda/Bi}{1 + (\\lambda/Bi)\\tanh(\\lambda\\tau)},\\qquad \\psi_{max} = \\frac{\\varepsilon\\tau}{\\sqrt{\\pi}} + \\frac{(1-\\varepsilon)\\,\\Phi}{\\sqrt{\\pi}}$$
$$R = R_0 + \\frac{\\psi_{max}}{\\sqrt{\\pi}\\,k\\,a}$$
<p>with $a = \\sqrt{A_s/\\pi}$ and $b = \\sqrt{A_p/\\pi}$ the radii of circles of equal area. The result is the resistance to the <em>peak</em> source temperature and includes the plain conduction through the plate (the $\\varepsilon\\tau$ term). Lee (1998) reports about 5 % accuracy when the source and plate aspect ratios do not exceed 2.5. A check against the exact series solution confirms that for plates that are not too thin on sinks that are not too good ($\\tau \\ge 0.1$, $Bi \\le 0.1$), but a thin plate on a very good sink is overestimated by up to about 25 % (a 1 mm copper spreader on a 0.01 °C/W cold plate: +16 %), and a very small source on a weakly cooled plate is underestimated by about 10 %; the page warns in those corners; a source off centre spreads worse (at a corner the spreading part can be more than three times larger in his example). Lee’s worked example, a 25 × 25 mm source on a 100 × 100 × 1.3 mm plate with $k = 200$ W/m·K and $R_0 = 1$ °C/W, gives about 0.66 °C/W of spreading, 1.66 °C/W in total; the matching example on this page reproduces it.</p>`,
    },
    {
      title: 'How the solve works',
      html: `<p>Maximum power and maximum ambient are exact inverses of the network equation, $P = (T_J - T_A)/R_{total}$ and $T_A = T_J - P\\,R_{total}$. Clicking ◎ on an element’s thermal resistance finds the value that puts the junction at the target by root finding on the same network, so the answer fed back gives the target again. For an element in series the answer always exists if the other elements leave room; for an element on a parallel path the junction temperature levels off as the element’s resistance grows (that path simply stops carrying heat), so a target above that level needs no limit on the element and the page says so.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Data-sheet $\\theta_{JA}$ already contains a board, so do not add a board path to it; build the network from $\\theta_{JC}$ and your own layers instead. The <a href="#/thermal/junction-temperature">Junction Temperature</a> page covers the data-sheet metrics θJA, θJC and Ψ.</li>
<li>The 1-D board path is optimistic: a copper plane is not at one temperature, and its effective area falls with distance from the part. For vias and traces see <a href="#/pcb/via-thermal-resistance">Via Thermal Resistance</a> and <a href="#/pcb/trace-width-current">Trace Width vs Current</a>.</li>
<li>Thermal-interface pads and laminates: use the data-sheet conductivity, which is far below the metals listed (FR-4 is well under 1 W/m·K through the thickness).</li>
<li>For several identical devices on one heatsink and measured interface values, use the <a href="#/thermal/heatsink-calculator">Heatsink Calculator</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>F. P. Incropera, D. P. DeWitt, <em>Fundamentals of Heat and Mass Transfer</em>, Wiley: ch. 3 (thermal circuits, eqs. 3.6 and 3.9), Table 1.1 (typical h), Tables A.1–A.2 (conductivities; 3rd ed. 1990 values as reproduced in Y. A. Çengel, A. J. Ghajar, <em>Heat and Mass Transfer</em>, 5th ed., McGraw-Hill, 2015, Tables A-3 and A-4).</li>
<li>S. Lee, S. Song, V. Au, K. P. Moran, “Constriction/spreading resistance model for electronics packaging,” <em>Proc. ASME/JSME Thermal Engineering Joint Conference</em>, vol. 4, 1995, pp. 199–206.</li>
<li>S. Lee, “Calculating spreading resistance in heat sinks,” <em>Electronics Cooling</em>, January 1998 (accuracy statement and worked example).</li>
<li>Texas Instruments, SPRA953D, “Semiconductor and IC Package Thermal Metrics”, 2024 (why θJA already includes a board).</li>
</ul>`,
    },
  ],
};
