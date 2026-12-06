import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Trace width, current and resistance — how this calculator works',
    lead:
      'A PCB trace has two jobs that pull its width in the same direction: it must not get too hot, and it must not drop too much voltage or waste too much power. This page sizes the trace for both at once. The heating comes from the IPC-2221 design charts, the copper temperature they give sets the resistance, and the resistance gives the voltage drop and the power loss. At AC, the skin effect narrows the current path and raises the resistance, which in turn adds heat.',
  },
  sections: [
    {
      title: 'Heating: the IPC-2221 curve fit',
      html: `<p>IPC-2221 gives the current a trace can carry for a given temperature rise as a fit to the charts first measured by the US National Bureau of Standards in 1956:</p>
$$I = k\\,\\Delta T^{0.44}\\,A^{0.725}$$
<p>with $I$ in amperes, the rise $\\Delta T$ in °C above ambient and the cross-section $A = W\\,T$ in square mils. The constant is $k = 0.048$ for traces on an outer layer and $k = 0.024$ for inner traces: buried in laminate, an inner trace sheds heat less well, and the standard simply halves the outer-layer current. Solving the same fit for the area or the rise gives</p>
$$A = \\left(\\frac{I}{k\\,\\Delta T^{0.44}}\\right)^{1/0.725},\\qquad \\Delta T = \\left(\\frac{I}{k\\,A^{0.725}}\\right)^{1/0.44}.$$
<p>The exponent 0.725 is an empirical result, not a law. It says that doubling the current needs $2^{1/0.725} \\approx 2.6$ times the cross-section. Keeping the current density constant would need 2 times, and keeping the heat per unit length ($I^2\\rho/A$) constant 4 times; the measured 2.6 lies between: the larger trace dissipates about 1.5 times more per metre (4/2.6), but being wider it spreads that heat over more board. No simple cooling law gives the 0.725: it is just what the measurements show.</p>
<p>The charts span rises of 10–100 °C, currents up to 35 A on outer layers (17.5 A inner), cross-sections up to 700 mil², widths up to 400 mil and copper from ½ to 3 oz. Outside that span the page still evaluates the fit but warns that it is extrapolating. The same fit converts the width between layers: for the same current and rise an inner trace needs $(0.048/0.024)^{1/0.725} \\approx 2.6$ times the width of an outer one.</p>`,
    },
    {
      title: 'Resistance, drop and loss',
      html: `<p>The DC resistance of a trace of length $\\ell$ is</p>
$$R_{dc} = \\frac{\\rho(T_c)\\,\\ell}{W\\,T},\\qquad \\rho(T_c) = \\rho_{20}\\,[1 + \\alpha_{20}\\,(T_c - 20\\,°\\text{C})]$$
<p>with annealed copper at $\\rho_{20} = 1/58\\ \\Omega\\,\\text{mm}^2/\\text{m} = 1.7241\\ \\mu\\Omega\\,\\text{cm}$ and $\\alpha_{20} = 0.00393$ /°C (IEC 60028, the International Annealed Copper Standard). The straight line stays within about 2 % of the recommended copper data of Matula from −50 °C to +300 °C. Electroplated board copper is often a few percent more resistive than annealed wire; enter its resistivity in the AC & material section if you know it.</p>
<p>The drop and the loss follow directly: $\\Delta V = I\\,R$ and $P = I^2 R$. A convenient board-level number is the sheet resistance $R_\\square = \\rho/T$, about 0.5 mΩ per square for 1 oz copper at 25 °C; the resistance is then $R_\\square$ times the number of squares $\\ell/W$.</p>`,
    },
    {
      title: 'The temperature chain',
      html: `<p>The two halves are linked through the copper temperature. By default the copper sits at</p>
$$T_c = T_A + \\Delta T,$$
<p>so a narrow trace is penalised twice: its smaller section has more resistance, and the extra heat raises the resistance further. When the copper temperature is known better than the IPC estimate (a measured value, a worst case, a board in a hot enclosure), click ◎ beside it and enter it. The page then takes the resistance at that temperature and still shows the IPC rise, with a note when the estimate is hotter than the entered value.</p>
<p>At AC the trace dissipates $I^2 R_{ac}$ instead of $I^2 R_{dc}$. The IPC charts were measured with direct current, so the page heats the trace with the DC current that dissipates the same power,</p>
$$I_{eq} = I\\,\\sqrt{R_{ac}/R_{dc}},$$
<p>which is energy conservation: the board only sees the heat per unit length. Because $R_{ac}/R_{dc}$ falls slightly as the copper warms (the skin depth grows with resistivity), $T_c$ is found as the single root of $T_c - T_A - \\Delta T_{IPC}(I_{eq}(T_c)) = 0$.</p>`,
    },
    {
      title: 'AC resistance: skin effect and roughness',
      html: `<p>At frequency $f$ the current crowds into a skin depth</p>
$$\\delta = \\sqrt{\\frac{\\rho}{\\pi f \\mu_0}}$$
<p>(66 µm at 1 MHz, 2.1 µm at 1 GHz in copper at 20 °C). The page takes the current as uniform within one skin depth of the surfaces that carry it, which depends on the return path chosen with the layer:</p>
<ul>
<li><b>plane on one side</b> (microstrip, or an inner trace above a plane): the face toward the plane, $A_{ac} = W\\min(\\delta, T)$;</li>
<li><b>planes on both sides</b> (stripline): both broad faces, $A_{ac} = W\\min(2\\delta, T)$;</li>
<li><b>no plane nearby</b>: a ring round the whole perimeter, $A_{ac} = WT - (W-2\\delta)^+(T-2\\delta)^+$.</li>
</ul>
<p>$R_{ac} = \\rho\\,\\ell / A_{ac}$ is continuous and equals $R_{dc}$ below the onset frequency, where the skin depth equals the copper thickness (one plane), half of it (two planes) or half the smaller side (no plane). Rough copper lengthens the current path; the Hammerstad–Jensen factor</p>
$$K = 1 + \\frac{2}{\\pi}\\arctan\\left[1.4\\left(\\frac{\\Delta_{rms}}{\\delta}\\right)^2\\right]$$
<p>multiplies $R_{ac}$ and saturates at 2 when the roughness is far above the skin depth; real foil keeps rising beyond that, so the page warns there.</p>
<p>This is an estimate good to some tens of percent: it ignores the extra current at the trace edges, the loss in the return plane and the distance to the plane. For a controlled-impedance line use a field solver or the conductor loss of the impedance calculators. The drop shown is the resistive part only; at AC the inductive drop $\\omega L\\,I$ often dominates.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<p>Every answer comes from one forward calculation: width, current, length, layer, copper and frequency give the rise, the copper temperature, the resistance, the drop and the loss. The ◎ buttons choose what to solve for:</p>
<ul>
<li><b>Width (W)</b> or <b>current (I)</b> for the temperature rise: the rise is then the design limit you enter.</li>
<li><b>Width</b> or <b>length (ℓ)</b> for a resistance or drop limit: click ◎ on R or ΔV to enter it as a maximum, then ◎ on W or ℓ. The page finds the narrowest width or the longest trace that meets it, with the copper temperature following the width.</li>
<li>Clicking ◎ on the rise (or on R or ΔV while it is a limit) returns to plain analysis of the entered trace.</li>
</ul>
<p>The width and the current are found with Brent’s method on the forward equations, so a solved value fed back in reproduces the target exactly. The length enters the resistance linearly and is solved exactly. When no width between 1 µm and 1 m (or no length between 1 µm and 100 m) meets a target, the page says which limit is out of reach instead of showing a number.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><b>IPC-2221 vs IPC-2152.</b> IPC-2152 (2009) replaced the old charts with new measurements that include board thickness, planes and copper area. It is not uniformly more permissive: Brooks and Adam show it allows about 25 % less current for an outer trace in still air, but much more for inner traces and traces near planes, which conduct heat away. This page uses IPC-2221 because its fit is public; treat the rise as a design guide, not a prediction.</li>
<li><b>Neighbours and enclosures.</b> The charts describe one trace alone. Parallel power traces, nearby hot parts, a closed box or high altitude all raise the real temperature.</li>
<li><b>Plated outer layers.</b> Outer copper is usually plated up by 20–35 µm, so a “1 oz” outer layer often finishes near 2 oz. Enter the finished thickness.</li>
<li><b>Laminate limit.</b> Keep the copper below about 105 °C for ordinary FR-4 unless the laminate’s maximum operating temperature says otherwise.</li>
<li><b>Vias and pads</b> in the path add resistance and are often the hot spot; short pulses and fusing are covered by the fusing-current calculator.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IPC-2221A, <i>Generic Standard on Printed Board Design</i>, IPC, 2003, §6.2 and Fig. 6-4 (conductor current and temperature rise).</li>
<li>IPC-2152, <i>Standard for Determining Current Carrying Capacity in Printed Board Design</i>, IPC, 2009 (context only).</li>
<li>D. G. Brooks, J. Adam, “Trace Currents and Temperatures Revisited,” UltraCAD Design, 2015.</li>
<li>IEC 60028:1925, <i>International standard of resistance for copper</i>.</li>
<li>R. A. Matula, “Electrical resistivity of copper, gold, palladium, and silver,” <i>J. Phys. Chem. Ref. Data</i> 8 (1979) 1147–1298.</li>
<li>S. Ramo, J. R. Whinnery, T. Van Duzer, <i>Fields and Waves in Communication Electronics</i>, 3rd ed., Wiley, 1994, §3.16–3.17.</li>
<li>H. W. Johnson, M. Graham, <i>High-Speed Digital Design: A Handbook of Black Magic</i>, Prentice Hall, 1993, §4.5.</li>
<li>E. Bogatin, <i>Signal and Power Integrity — Simplified</i>, 3rd ed., Pearson, 2018, ch. 9.</li>
<li>E. Hammerstad, Ø. Jensen, “Accurate models for microstrip computer-aided design,” IEEE MTT-S Int. Microwave Symp. Digest, 1980, pp. 407–409.</li>
<li>P. G. Huray et al., “Impact of copper surface texture on loss: a model that works,” DesignCon 2010.</li>
</ul>`,
    },
  ],
};
