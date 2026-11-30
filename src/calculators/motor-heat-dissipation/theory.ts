import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Motor heat dissipation — how this calculator works',
    lead:
      'Every watt a motor does not deliver to the shaft becomes heat. This page finds that heat from the input and output power (or the efficiency), the winding temperature it causes through a measured thermal resistance, checks it against the insulation-class rise limits of IEC 60034-1 and NEMA MG 1, and sizes the cooling air that carries it away.',
  },
  sections: [
    {
      title: 'Losses and temperature',
      html: `<p>The heat is the difference between input and output, $P_L = P_{in} - P_{out} = P_{out}(1/\\eta - 1)$. In steady state it flows from the winding through the stator iron, the frame and the fan air to the surroundings. Lumped into one thermal resistance measured in a heat run,</p>
$$T_W = T_A + P_L R_{th},\\qquad R_{th} = \\frac{T_W - T_A}{P_L}$$
<p>$R_{th}$ is per watt of <em>total</em> loss, as a heat run measures it; the split between copper and iron loss and the hot spot inside the slot are not modelled. Because copper loss grows with the square of the current, the rise of an induction motor grows roughly with the square of the load. For transient (duty-cycle) heating with a two-body model see the BLDC thermal page.</p>`,
    },
    {
      title: 'Insulation classes and rise limits',
      html: `<p>Insulation is graded by the temperature it can withstand for its design life: class 130 (B), 155 (F) and 180 (H) °C. The standards limit the <em>average</em> winding temperature rise, measured by the resistance method, over a coolant of at most 40 °C:</p>
<table><tr><th>Rule</th><th>B</th><th>F</th><th>H</th></tr>
<tr><td>IEC 60034-1 Table 7, ≥ 600 W, items 1a–1c</td><td>80 K</td><td>105 K</td><td>125 K</td></tr>
<tr><td>IEC 60034-1, &lt; 600 W or IC40 / encapsulated (1d, 1e)</td><td>85 K</td><td>110 K</td><td>130 K</td></tr>
<tr><td>NEMA MG 1, SF 1.0</td><td>80 K</td><td>105 K</td><td>125 K</td></tr>
<tr><td>NEMA MG 1, SF ≥ 1.15</td><td>90 K</td><td>115 K</td><td>—</td></tr>
<tr><td>NEMA MG 1, TENV, SF 1.0</td><td>85 K</td><td>110 K</td><td>130 K</td></tr>
<tr><td>NEMA MG 1, encapsulated, SF 1.0</td><td>85 K</td><td>110 K</td><td>—</td></tr></table>
<p>40 °C plus the rise limit leaves 10–15 K below the class temperature for the hot spot. A common design practice is class F insulation run at a class B rise, which leaves about 25 K of thermal reserve and roughly quadruples insulation life. With cooling air below 40 °C (down to 0 °C) both standards allow a larger rise, $\\Delta = (40 - \\theta_a)\\left(1 - [T_{class} - (40 + \\text{limit})]/80\\right)$ (NEMA adds the full difference when it is 5 K or less); with hotter air the permitted rise falls by the excess, so the winding may not exceed 40 °C + limit. This page applies both corrections.</p>`,
    },
    {
      title: 'Cooling air',
      html: `<p>Air that warms by $\\Delta T_{air}$ while passing the motor (or a cabinet containing it) removes</p>
$$P_L = \\dot m\\,c_p\\,\\Delta T_{air} = \\rho\\,\\dot V\\,c_p\\,\\Delta T_{air}\\quad\\Rightarrow\\quad \\dot V = \\frac{P_L}{\\rho\\,c_p\\,\\Delta T_{air}}$$
<p>with $\\rho = p/(R_{air}T)$, $R_{air}$ = 287.05 J/(kg·K) and $c_p$ = 1007 J/(kg·K). At 40 °C and sea level $\\rho$ = 1.128 kg/m³, so each kilowatt needs about 317 m³/h for a 10 K rise. Halving the allowed rise doubles the flow.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>The winding temperature is the analysis option. Given a target winding temperature, the page solves for the thermal resistance the cooling must achieve, or for the hottest cooling air that still meets the target. All three are rearrangements of the same linear equation.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 60034-1:2010, <em>Rotating electrical machines — Part 1: Rating and performance</em>, Table 7 (limits of temperature rise of indirectly cooled windings) and clause 8.6.2 (resistance method).</li>
<li>NEMA, <em>NEMA vs. IEC Motor Standards</em> (presentation summarising NEMA MG 1 temperature-rise limits by service factor and enclosure).</li>
<li>F. P. Incropera, D. P. DeWitt et al., <em>Fundamentals of Heat and Mass Transfer</em>, 6th ed., Wiley, 2007, ch. 3 (thermal resistance) and Table A.4 (properties of air).</li>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives</em>, 4th ed., Newnes, 2013, ch. 11 (motor ratings and cooling).</li>
</ul>`,
    },
  ],
};
