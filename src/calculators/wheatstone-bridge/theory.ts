import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Wheatstone bridge — how this calculator works',
    lead:
      'A Wheatstone bridge is two voltage dividers fed from the same excitation, with the output taken between their midpoints. The page solves the circuit exactly for any four arm values, with voltage or current excitation, a finite load and an optional amplifier and ADC, and it can find the arm that balances the bridge or gives a chosen output.',
  },
  sections: [
    {
      title: 'Output voltage',
      html: `<p>The arms are numbered around the ring as in Vishay Micro-Measurements TN-507: $R_1$ and $R_4$ form the left divider and meet at node A, $R_2$ and $R_3$ the right divider meeting at node B. The excitation enters where $R_1$ and $R_2$ meet and leaves where $R_3$ and $R_4$ meet. The output is $V_o = V_B - V_A$:</p>
$$V_o = E\\,\\frac{R_1R_3 - R_2R_4}{(R_1+R_4)(R_2+R_3)} \\qquad\\text{(constant voltage } E\\text{)}$$
$$V_o = I\\,\\frac{R_1R_3 - R_2R_4}{R_1+R_2+R_3+R_4} \\qquad\\text{(constant current } I\\text{)}$$
<p>The output is zero when $R_1R_3 = R_2R_4$: the bridge is balanced, whatever the excitation. Opposite arms ($R_1$, $R_3$) push the output the same way and adjacent arms oppose each other, which is why gauges with equal and opposite strain go in adjacent arms. The numerator is computed as a product, so the result stays accurate close to balance where $V_A$ and $V_B$ are almost equal.</p>`,
    },
    {
      title: 'Output resistance and loading',
      html: `<p>Seen from the output terminals the bridge is a Thévenin source. An ideal voltage source is a short between the excitation corners, an ideal current source an open circuit, so</p>
$$R_{th} = R_1\\parallel R_4 + R_2\\parallel R_3 \\quad (E), \\qquad R_{th} = (R_1+R_2)\\parallel(R_3+R_4) \\quad (I)$$
<p>A load $R_L$ (an amplifier’s differential input resistance, a meter) then sees $V_L = V_o\\,R_L/(R_L+R_{th})$. For a 350 Ω bridge an instrumentation amplifier with gigaohm inputs costs nothing; a 10 kΩ input on a 10 kΩ bridge loses half the signal. The input resistance seen by the excitation is $(R_1+R_4)\\parallel(R_2+R_3)$.</p>`,
    },
    {
      title: 'Sensitivity and nonlinearity',
      html: `<p>For the sensor arm the page gives the slope $\\partial V_o/\\partial R_k$ at the operating point and the output for a 1 % change. With voltage drive, for example,</p>
$$\\frac{\\partial V_o}{\\partial R_1} = E\\,\\frac{R_4}{(R_1+R_4)^2}$$
<p>which is largest when $R_1 = R_4$: a sensor works best with a completion resistor equal to its own value. Because the sensor arm also changes the current in its half, the output is not a straight line in $R_k$. The page compares it with the tangent at balance, $V_{lin} = (\\partial V_o/\\partial R_k)_{bal}(R_k - R_{k,bal})$, and reports $\\eta = 1 - V_o/V_{lin}$ (TN-507 writes $V_o = V_{lin}(1-\\eta)$). For an equal-arm bridge with one arm changed by $x = \\Delta R/R$:</p>
$$\\frac{V_o}{E} = \\frac{x}{4+2x},\\ \\ \\eta = \\frac{x}{2+x} \\qquad \\frac{V_o}{IR} = \\frac{x}{4+x},\\ \\ \\eta = \\frac{x}{4+x}$$
<p>so current drive halves the error. Two arms that change in opposite directions in the same half keep the current constant and remove it altogether (see the <a href="#/sensor/strain-gauge-bridge">strain-gauge bridge</a> page).</p>`,
    },
    {
      title: 'Solving for an arm',
      html: `<p>Choose ◎ beside an arm and type the output you want: 0 V finds the value that balances the bridge, the classic way to measure an unknown resistance against three known ones ($R_1 = R_2R_4/R_3$). Any other target finds the arm that produces it, across the load if one is given. The page inverts the same forward equation with Brent’s method, so a solved value fed back reproduces the target. One arm can only move its own node between the two excitation corners, so the reachable outputs are bounded; the error message gives the bounds.</p>`,
    },
    {
      title: 'Readout',
      html: `<p>With the amplifier and ADC switched on, the output is multiplied by $G$ and converted by an ideal $N$-bit ADC: code $= \\lfloor G V_o/\\mathrm{LSB}\\rfloor$ with $\\mathrm{LSB} = V_{ref}/2^N$ (unipolar) or $2V_{ref}/2^N$ (bipolar, two’s complement), clamped to the code range. The resolution in ohms is one LSB referred to the bridge, divided by the slope. Offset, drift and noise of real amplifiers are treated on the <a href="#/sensor/load-cell-amplifier">load-cell amplifier</a> page.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Ratiometric readout.</strong> Deriving the ADC reference from the excitation cancels excitation drift, since $V_o$ is proportional to $E$.</li>
<li><strong>Lead resistance</strong> adds to the arm it is in. Three-wire connection of a remote sensor puts one lead in each adjacent arm so they cancel; the strain-gauge page models this.</li>
<li><strong>Self-heating.</strong> Every arm dissipates $I^2R$. RTDs and thermistors read high when the excitation is too large; keep the sensor power in the microwatt to milliwatt range its datasheet allows.</li>
<li><strong>Thermal EMFs</strong> at dissimilar-metal junctions add microvolts of offset. Reversing the excitation (AC or chopped excitation) removes them.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Vishay Micro-Measurements, Tech Note TN-507-1, “Errors due to Wheatstone bridge nonlinearity” (arm numbering, nonlinearity definition, Table 1).</li>
<li>R. Pallás-Areny, J. G. Webster, <em>Sensors and Signal Conditioning</em>, 2nd ed., Wiley, 2001, §3.4 (Wheatstone bridge: balance and deflection measurements).</li>
<li>P. Horowitz, W. Hill, <em>The Art of Electronics</em>, 3rd ed., Cambridge, 2015, §1.2 (Thévenin equivalents).</li>
<li>W. Kester (ed.), <em>Practical Design Techniques for Sensor Signal Conditioning</em>, Analog Devices, 1999, section 2 “Bridge circuits” (constant-current drive, linearisation, ratiometric readout).</li>
</ul>`,
    },
  ],
};
