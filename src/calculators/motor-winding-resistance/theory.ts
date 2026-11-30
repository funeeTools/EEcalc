import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Motor winding resistance — how this calculator works',
    lead:
      'The resistance of a motor winding tells you three things: whether the winding is intact and balanced, its average temperature (the IEC 60034-1 resistance method), and its copper loss. This page finds the cold resistance from a terminal measurement or from the wire, converts between line-to-line and per-phase values for star and delta, and turns a hot reading into a winding temperature.',
  },
  sections: [
    {
      title: 'Resistance of the wire',
      html: `<p>One phase of $L$ metres of wire of cross-section $A$, with $a$ wires in parallel (wires in hand times parallel paths), has at 20 °C</p>
$$R_{ph,20} = \\frac{\\rho_{20}\\,L}{a\\,A}$$
<p>with $\\rho_{20}$ = 1/58 Ω·mm²/m for annealed copper (IEC 60028) and 0.028264 Ω·mm²/m for aluminium. AWG sizes use the ASTM B258 diameter $d = 0.005\\,\\text{in}\\cdot 92^{(36-n)/39}$; the area is that of the bare conductor, without enamel.</p>`,
    },
    {
      title: 'Line-to-line and per-phase',
      html: `<p>An ohmmeter between two terminals of a three-phase motor sees</p>
$$\\text{star: } R_{LL} = 2R_{ph},\\qquad \\text{delta: } R_{LL} = R_{ph}\\parallel 2R_{ph} = \\tfrac{2}{3}R_{ph}$$
<p>Measure all three pairs (U–V, V–W, W–U) with a four-wire (Kelvin) meter: they should agree within about 1–2 %. A larger spread points to a shorted turn, a poor joint or a wrong connection. The copper loss is the same expression for both connections,</p>
$$P_{Cu} = 3I_{ph}^2R_{ph} = 1.5\\,I_L^2R_{LL}$$`,
    },
    {
      title: 'Temperature by the resistance method',
      html: `<p>The resistance of copper and aluminium rises almost linearly with temperature and extrapolates to zero at $-k$. IEC 60034-1 (clause 8.6.2.2) therefore gives the average winding temperature $\\theta_2$ from a cold reading $R_1$ at known temperature $\\theta_1$ and a hot reading $R_2$:</p>
$$\\frac{\\theta_2 + k}{\\theta_1 + k} = \\frac{R_2}{R_1}\\quad\\Rightarrow\\quad \\theta_2 = \\frac{R_2}{R_1}(k + \\theta_1) - k$$
<p>with $k$ = 235 for copper and 225 for aluminium (IEEE 112 uses 234.5 for copper, from the IEC 60028 coefficient 0.00393 /K at 20 °C; the difference is under 0.1 K for a typical heat run). The temperature rise is $\\theta_2 - \\theta_a$, the value the insulation-class limits refer to. The same law corrects the wire resistance from 20 °C to $\\theta_1$. A copper winding gains about 0.39 % per kelvin, so a class-F winding at 120 °C has about 40 % more resistance and copper loss than at 20 °C.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>The cold reading is only as good as its temperature: let the motor stand until the winding has the room temperature, or measure the winding with a sensor.</li>
<li>The winding starts cooling the moment the motor is switched off. Take readings every 30 s and extrapolate back to the switch-off instant; IEC 60034-1 gives the allowed delays (30 s up to 50 kW).</li>
<li>Use a measuring current small enough not to heat the winding, and wait for the inductive settling before reading.</li></ul>`,
    },
    {
      title: 'Solving',
      html: '<p>The hot temperature is the analysis option. Given a winding temperature, the page instead predicts the hot resistance, for example the value to expect at the end of a heat run or the resistance to use in a loss calculation.</p>',
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 60034-1:2010, <em>Rotating electrical machines — Part 1: Rating and performance</em>, clause 8.6.2 (determination of winding temperature by the resistance method).</li>
<li>IEC 60028, <em>International standard of resistance for copper</em>; ASTM B258, <em>Standard Specification for Standard Nominal Diameters and Cross-Sectional Areas of AWG Sizes of Solid Round Wires</em>.</li>
<li>IEEE Std 112, <em>Standard Test Procedure for Polyphase Induction Motors and Generators</em> (temperature from resistance, k = 234.5 for copper).</li>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, §7-7 (DC test for the stator resistance).</li>
</ul>`,
    },
  ],
};
