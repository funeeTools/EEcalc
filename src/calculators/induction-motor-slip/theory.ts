import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Induction motor slip and torque — how this calculator works',
    lead:
      'The stator field of an induction motor turns at the synchronous speed set by the supply frequency and the pole count; the rotor always runs a little slower, and that slip is what induces the rotor current and the torque. From the nameplate the page gives the synchronous speed, slip and rotor frequency. With the per-phase equivalent circuit it also gives the whole torque–speed curve, the breakdown and starting torque, the currents and power flow, and the speed at which the motor carries a given load.',
  },
  sections: [
    {
      title: 'Synchronous speed, slip and rotor frequency',
      html: `<p>A winding with $p$ poles fed at frequency $f$ produces a field that turns at</p>
$$n_s = \\frac{120\\,f}{p}\\ \\text{rpm}$$
<p>(1500 rpm for 4 poles at 50 Hz, 1800 rpm at 60 Hz). The rotor turns at $n$; the slip and the frequency of the rotor currents are</p>
$$s = \\frac{n_s - n}{n_s},\\qquad f_r = s\\,f$$
<p>A loaded motor runs at 1–5 % slip (larger for small motors and high-slip designs), so the nameplate speed gives the pole count at once: the largest even $p$ whose $n_s$ is above the nameplate speed. The page shows this and warns when the entered pole count implies an implausibly large slip. Above synchronous speed the slip is negative and the machine generates.</p>`,
    },
    {
      title: 'The equivalent circuit and its torque',
      html: `<p>Per phase, the motor is the IEEE-recommended circuit in the drawing: stator resistance and leakage $R_1 + jX_1$, the magnetising reactance $X_M$, and the rotor leakage $X_2$ with the rotor resistance seen as $R_2/s$, all referred to the stator. The air-gap power is the power in $R_2/s$; a share $s$ of it is lost as rotor copper loss and the rest is converted:</p>
$$P_{AG} = 3I_2^2\\frac{R_2}{s},\\quad P_{RCL} = s\\,P_{AG},\\quad P_{conv} = (1-s)\\,P_{AG},\\quad T_{ind} = \\frac{P_{AG}}{\\omega_s}$$
<p>Replacing the stator side by its Thevenin equivalent, $V_{TH} = V_\\phi\\,\\frac{jX_M}{R_1 + j(X_1+X_M)}$ and $Z_{TH} = \\frac{jX_M(R_1+jX_1)}{R_1+j(X_1+X_M)}$, gives the torque at any slip and the breakdown (pull-out) point:</p>
$$T_{ind} = \\frac{3V_{TH}^2\\,R_2/s}{\\omega_s\\left[(R_{TH}+R_2/s)^2 + (X_{TH}+X_2)^2\\right]}$$
$$s_{max} = \\frac{R_2}{\\sqrt{R_{TH}^2+(X_{TH}+X_2)^2}},\\qquad T_{max} = \\frac{3V_{TH}^2}{2\\omega_s\\left[R_{TH}+\\sqrt{R_{TH}^2+(X_{TH}+X_2)^2}\\right]}$$
<p>The breakdown torque does not depend on $R_2$ (only its slip does) and grows with the square of the voltage. The page uses the exact Thevenin impedance; textbooks often take $X_{TH} \\approx X_1$, which moves $s_{max}$ and $T_{max}$ by one or two percent. Friction, windage and core loss are lumped into $P_{rot}$ and taken off the converted power, so the shaft torque is $T_{ind} - P_{rot}/\\omega_m$. Because $P_{rot}$ is a constant power, this loss torque grows without limit towards standstill; real friction and windage fall with speed, so near standstill (high-resistance rotors, whose torque peaks there) the shaft torque and the stall limit are pessimistic.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Click ◎ on the slip to get it from the rotor speed, or on the speed to get it from the slip. With the equivalent circuit, entering the load torque (◎ on the speed or slip while the torque is given, or the option “speed and slip for a load torque”) finds the slip at which the shaft torque equals the load, with Brent’s method on the stable branch between the generating and the motoring pull-out slips. A load above the breakdown torque has no steady operating point: the motor stalls.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Getting the parameters.</strong> $R_1$ comes from a DC resistance test; the no-load test gives $X_1 + X_M$ and the rotational loss; the locked-rotor test (at reduced voltage, ideally reduced frequency) gives $R_1 + R_2$ and $X_1 + X_2$, usually split by the NEMA design class (IEEE Std 112).</li>
<li><strong>Constant parameters.</strong> Deep-bar and double-cage rotors raise $R_2$ at standstill, so real starting torque (and design B/C locked-rotor torque) is higher than this single-cage model predicts; saturation raises the starting current.</li>
<li><strong>Slip and temperature.</strong> Rotor resistance rises with temperature, so the full-load slip of a hot motor is larger than of a cold one; nameplate speeds are at rated temperature.</li>
<li><strong>Delta windings.</strong> With the Δ option the circuit is per Δ phase at the line voltage; the line current is √3 times the phase current.</li>
<li>For speed control by frequency see the VFD motor speed page; for running a three-phase motor on one phase see the Steinmetz connection and rotary phase converter pages.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, ch. 7 (equivalent circuit, power flow, torque–speed characteristic; its 25 hp, 460 V worked example is the default; example numbering not checked).</li>
<li>A. E. Fitzgerald, C. Kingsley Jr., S. D. Umans, <em>Electric Machinery</em>, 6th ed., McGraw-Hill, 2003, ch. 6 (polyphase induction machines, Thevenin torque analysis).</li>
<li>IEEE Std 112, <em>Standard Test Procedure for Polyphase Induction Motors and Generators</em> (equivalent-circuit tests).</li>
<li>NIST SP 811 (2008), Appendix B (1 hp = 745.699 87 W; 1 lbf·ft = 1.355 818 N·m).</li>
</ul>`,
    },
  ],
};
