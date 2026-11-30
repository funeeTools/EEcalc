import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Motor efficiency — how this calculator works',
    lead:
      'This page measures a motor’s efficiency the direct way, from the electrical power going in and the shaft power coming out. It splits the losses into winding, iron/friction and the remainder, finds the IEC 60034-30-1 efficiency class (IE1–IE4) for the rated power, pole count and frequency, and prices the energy and the savings of a better class.',
  },
  sections: [
    {
      title: 'Input, output and efficiency',
      html: `<p>The electrical input power for a balanced sinusoidal supply is</p>
$$P_{in} = V I\\ \\text{(DC)},\\qquad P_{in} = V I\\cos\\varphi\\ \\text{(single-phase)},\\qquad P_{in} = \\sqrt{3}\\,V_L I_L\\cos\\varphi\\ \\text{(three-phase)}$$
<p>with $V_L$ the line-to-line voltage and $I_L$ the line current. The shaft power is $P_{out} = T\\omega$ with $\\omega = 2\\pi n/60$, and</p>
$$\\eta = \\frac{P_{out}}{P_{in}},\\qquad P_L = P_{in} - P_{out}$$
<p>This is the direct method of IEC 60034-2-1. Its weakness is that $\\eta$ is a ratio of two large, nearly equal numbers: a 1 % error in the torque or power reading moves $\\eta$ by about 1 %, while neighbouring IE classes of a large motor are only about 1 % apart. Classifying a motor therefore needs calibrated instruments at rated load, or the loss-segregation (summation-of-losses) method of the same standard.</p>`,
    },
    {
      title: 'Loss breakdown',
      html: `<p>The losses of an induction motor are the stator winding loss, the rotor winding loss, the iron loss, friction and windage, and the additional (stray) load loss. With the hot line-to-line resistance $R_{LL}$ the stator winding loss of a three-phase motor is</p>
$$P_{Cu1} = 1.5\\,I_L^2\\,R_{LL}$$
<p>for both star and delta: in star $R_{ph} = R_{LL}/2$ carries $I_L$; in delta $R_{ph} = 1.5R_{LL}$ carries $I_L/\\sqrt{3}$. Iron and friction losses come from a no-load test and stay nearly constant with load. What is left over is the rotor copper loss plus the stray load loss; a negative remainder means the entered losses (or the measured efficiency) are inconsistent.</p>`,
    },
    {
      title: 'Efficiency classes IE1–IE4 (IEC 60034-30-1)',
      html: `<p>IEC 60034-30-1:2014 defines four classes — IE1 standard, IE2 high, IE3 premium and IE4 super-premium efficiency — as minimum nominal efficiencies tabulated against rated power (0.12–1000 kW), pole count (2, 4, 6, 8) and supply frequency. The 60 Hz IE2 and IE3 values match the familiar NEMA energy-efficient and NEMA Premium levels. A motor belongs to the highest class whose limit its rated-load efficiency (determined to IEC 60034-2-1) meets.</p>
<p>For a power between two table rows the standard uses a midpoint rule at 60 Hz (from the midpoint up the higher row applies, below it the lower) and an interpolation formula at 50 Hz. This page applies the 60 Hz rule as written; at 50 Hz it uses the next higher row, which is the stricter limit, and says so. Standard ratings (7.5 kW, 11 kW…) are exact either way.</p>
<p>The table on this page covers 50 Hz from 0.12 to 1000 kW and 60 Hz from 1.1 to 375 kW. DC motors are outside the standard.</p>`,
    },
    {
      title: 'Energy cost and savings',
      html: `<p>At a constant operating point the yearly energy is $E = P_{in}\\,t_{op}$ and its cost $C = E\\,c_E$. Comparing classes at the same shaft output,</p>
$$P_{in,k} = \\frac{P_{out}}{\\eta_k},\\qquad \\Delta C = \\left(P_{in} - P_{in,k}\\right) t_{op}\\,c_E$$
<p>gives the yearly saving of a motor exactly at the class-$k$ limit. A real motor usually beats its class limit, and its part-load efficiency differs, so use catalogue data for a purchase decision. A slightly faster high-efficiency motor also loads a fan or pump harder (power grows with the cube of speed), which eats into the saving.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Efficiency is the analysis option. With a target efficiency the page instead gives the current that delivers the entered shaft power, $I = P_{out}/(\\eta\\,P_{in}/I)$, or the torque the motor delivers from the entered input, $T = \\eta P_{in}/\\omega$. Both are closed-form, so a solved value fed back returns the same efficiency.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 60034-30-1:2014, <em>Rotating electrical machines — Part 30-1: Efficiency classes of line operated AC motors (IE code)</em>. 50 Hz limits as tabulated in ABB, <em>Technical note: IEC 60034-30-1 standard on efficiency classes for low voltage AC motors</em>, 9AKK107319 EN 05-2018, Table 1; 60 Hz limits and the midpoint rule from SASO IEC 60034-30-1:2017 (draft, WTO TBT/SAU notification 2017), Tables 2–5 and clause 4.4.5.</li>
<li>IEC 60034-2-1:2014, <em>Standard methods for determining losses and efficiency from tests</em>.</li>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, ch. 7 (power flow and losses) and appendix A (three-phase power).</li>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives</em>, 4th ed., Newnes, 2013, ch. 6 (induction motor efficiency).</li>
</ul>`,
    },
  ],
};
