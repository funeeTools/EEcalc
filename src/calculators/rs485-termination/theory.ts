import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'RS-485 termination — how this calculator works',
    lead:
      'An RS-485 trunk is a twisted pair terminated at both ends in its characteristic impedance. Once every driver is off, those terminations pull the two lines together and the receivers see 0 V, which is inside their ±200 mV undecided band. This page sizes the fail-safe bias resistors that hold the idle bus at a defined level, and checks the bus loading, the termination, the cable length and the stubs against TIA/EIA-485-A and TI’s design guides.',
  },
  sections: [
    {
      title: 'Fail-safe biasing',
      html: `<p>A pull-up $R_B$ from line A to the bias supply and a pull-down $R_B$ from line B to ground, fitted once on the bus, form a divider with the DC load $R_{eq}$ between A and B:</p>
$$V_{AB} = V_{bus}\\,\\frac{R_{eq}}{2R_B + R_{eq}}, \\qquad \\frac{1}{R_{eq}} = \\frac{2}{R_T} + \\frac{N\\cdot UL}{24\\ \\text{k}\\Omega}$$
<p>Each unit load is about 12 kΩ from each line, so between A and B one unit load looks like 24 kΩ. With parallel termination the two $R_T$ dominate ($R_{eq} \\approx 60\\ \\Omega$ for 120 Ω terminators), which is why the bias resistors end up at only a few hundred ohms. With AC termination the capacitors block DC and only the receivers load the divider. Solving for the bias resistor gives</p>
$$R_B = \\frac{R_{eq}}{2}\\left(\\frac{V_{bus}}{V_{AB}} - 1\\right)$$
<p>Use the lowest bias supply (5 V − 5 % = 4.75 V) and a target of the 200 mV threshold plus the differential noise you expect. TI’s design guide writes this as $R_B = V_{bus}/[V_{AB}(1/375 + 4/Z_0)]$, which assumes the full 32 unit loads and leaves $R_{eq}$ out of the denominator; it gives a few percent more (528 Ω instead of 500 Ω for their example). The page shows both and solves the exact divider.</p>`,
    },
    {
      title: 'Loading, node count and the driver',
      html: `<p>A standard driver must deliver at least 1.5 V differential into 54 Ω (two 120 Ω terminators and 32 unit loads). The active driver sees the terminations, the receivers and also the bias pair, which appears as $2R_B$ across the lines through the supply:</p>
$$R_L = \\frac{R_T}{2} \\parallel \\frac{24\\ \\text{k}\\Omega}{N\\cdot UL} \\parallel 2R_B$$
<p>The page warns when $R_L$ falls below 54 Ω. For the node count TI books about 20 unit loads for a fail-safe network of a few hundred ohms, leaving $N_{max} = (32-20)/UL$ transceivers: 12 standard ones, 96 of 1/8 UL.</p>`,
    },
    {
      title: 'Termination, AC termination and power',
      html: `<p>Each end gets $R_T = Z_0$, so an edge is absorbed instead of reflected; the mismatch is $\\Gamma = (R_T - Z_0)/(R_T + Z_0)$. While a driver is on, each terminator dissipates $V_{OD}^2/R_T$.</p>
<p>AC termination puts a capacitor in series with $R_T$. TI’s AN-903 sizes it from the cable’s round-trip delay and limits the time constant to a tenth of a bit:</p>
$$C_T = \\frac{2\\,t_d}{Z_0}, \\qquad R_T C_T \\le 0.1\\,T_{bit}$$
<p>Each edge then dissipates $\\tfrac12 C_T (2V_{OD})^2$ in $R_T$, so the average power is about $2C_TV_{OD}^2 f_{bit}$ for alternating bits, far less than a parallel terminator at low rates. The page rounds $C_T$ down to E12.</p>`,
    },
    {
      title: 'Length, rate, stubs and spacing',
      html: `<p>TI’s rule of thumb keeps length × rate below $10^7$ m·bit/s; at low rates the cable resistance limits the trunk to about 1200 m (22 AWG), where it equals the termination and halves the signal. Real cable data usually allow more, so treat the curve as a safe guide.</p>
<p>A stub (the branch from the trunk to a transceiver) stays electrically short when its delay is under a tenth of the driver rise time: $L_{stub} \\le t_r\\,v\\,c/10$. Slew-limited drivers allow metres; fast 10 Mbit/s drivers only centimetres.</p>
<p>Node capacitance lowers the loaded impedance of the trunk. To keep it above $0.4\\,Z_0$ the nodes must be at least $d = C_L/(5.25\\,C')$ apart.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Choose the bias-resistor solve to get the largest $R_B$ that keeps the idle bus at your target, or the analysis to see what given resistors do. The divider is solved in closed form, so a solved $R_B$ fed back returns the target exactly. The Tables tab lists the neighbouring E24 values with their idle voltage; pick the one at or below the solved value.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Fit one bias network, at the master or a dedicated bus end. Several networks in parallel lower the effective $R_B$ and load the bus more each time.</li>
<li>Many modern transceivers have built-in idle-bus fail-safe with a shifted threshold (−200 mV … −10 mV). It needs no external bias, but its worst-case margin is small: add bias in noisy plant.</li>
<li>Split terminations (two 60 Ω with a capacitor to ground at the centre) filter common-mode noise; use 1 % resistors so the halves match.</li>
<li>The unit-load model is a linear approximation: the idle voltage moves a few percent with the receivers’ internal bias. Measure the idle bus when the margin is thin.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>TIA/EIA-485-A, <i>Electrical Characteristics of Generators and Receivers for Use in Balanced Digital Multipoint Systems</i> (1998).</li>
<li>Texas Instruments SLLA272D, <i>The RS-485 Design Guide</i> (2021): signal levels, termination, stub length (eq. 1), fail-safe (eq. 2), unit loads (eq. 3), node spacing (eq. 4), length vs rate (§9).</li>
<li>Texas Instruments SNLA034B (AN-903), <i>A Comparison of Differential Termination Techniques</i> (2013): AC termination.</li>
<li>Texas Instruments SLLA070D, <i>422 and 485 Standards Overview and System Configurations</i> (2010): unit-load definition.</li>
</ol>`,
    },
  ],
};
