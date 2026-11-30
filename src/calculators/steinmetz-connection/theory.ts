import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Steinmetz connection — how this calculator works',
    lead:
      'A three-phase induction motor can run from a single-phase supply. Two terminals go to the supply, and the third is fed through a capacitor from one of the supply lines. The capacitor shifts the voltage on the third terminal far enough that the motor sees a rotating field. The page gives the usual rule-of-thumb capacitor and where it comes from. With the motor’s equivalent circuit it also works out the unbalance, the winding currents, the starting torque and how far the motor must be derated.',
  },
  sections: [
    {
      title: 'Rule of thumb',
      html: `<p>This is a rule of thumb, taken here from secondary citations of German trade textbooks, which give about <strong>70 µF per kW</strong> of motor output for a 230 V supply (after the withdrawn DIN 48501). They allow a start capacitor up to <strong>twice</strong> the run capacitor, switched out after run-up. They expect about <strong>80 %</strong> of the rated output, and a starting torque of 20–50 % of rated (about 30 %) with the run capacitor alone. The capacitor scales with power over $f V^2$ (see below), so the page applies</p>
$$C_{run} \\approx 70\\ \\mu\\text{F/kW} \\times P_N \\times \\left(\\frac{230\\ \\text{V}}{V}\\right)^2 \\times \\frac{50\\ \\text{Hz}}{f}$$
<p>The motor goes in the connection whose rated voltage equals the supply: a 230 V Δ / 400 V Y motor runs in delta on 230 V. In star on 230 V each winding gets only 133 V, and the motor gives roughly a third of the torque.</p>`,
    },
    {
      title: 'Where the capacitor value comes from',
      html: `<p>Feed terminals 1–2 with $V$ and put a capacitor of susceptance $B_C = \\omega C$ from terminal 3 to terminal 1. The motor is a balanced load, a delta of admittance $Y$ per branch. Ask for perfectly balanced terminal voltages, $V_{23} = V\\angle{-120°}$ and $V_{31} = V\\angle 120°$. Kirchhoff’s current law at terminal 3 then requires</p>
$$Y\\,V\\,(1\\angle 60° + 1\\angle 120°) + jB_C\\,V\\angle 120° = 0\\ \\Rightarrow\\ Y = \\frac{B_C}{\\sqrt3}\\angle{-60°}$$
<p>A capacitor alone balances the motor exactly only when its power factor is 0.5 lagging. The capacitor is then</p>
$$C = \\frac{\\sqrt3\\,|Y_\\Delta|}{\\omega} = \\frac{I_L}{\\omega V}$$
<p>where $I_L$ is the motor line current at that point. With a small 230 V motor’s rated current it gives roughly 50–65 µF/kW, the same order as the per-kW rule, which itself is an empirical trade-textbook value, not this formula. The formula is exact only at the load where the motor runs at PF 0.5. A loaded motor has a higher power factor, so some unbalance remains; at light load a capacitor sized from the rated current is too large and overloads one winding. Check a capacitor with the equivalent-circuit method, which also gives the capacitor with the least unbalance.</p>`,
    },
    {
      title: 'Equivalent-circuit analysis',
      html: `<p>With the per-phase circuit ($R_1, X_1, R_2, X_2, X_M$, star equivalent) the page splits the unbalanced terminal voltages into positive- and negative-sequence parts. The motor offers $Z_+ = Z(s)$ to the first and $Z_- = Z(2-s)$ to the second, because the rotor slips at $2-s$ against the backward field. The voltage of the floating terminal follows from current balance at that node. The torque is the forward torque minus the braking torque of the backward field:</p>
$$T = \\frac{3}{\\omega_s}\\left(I_{2+}^2\\frac{R_2}{s} - I_{2-}^2\\frac{R_2}{2-s}\\right)$$
<p>The <strong>derated output</strong> is the largest output at which no winding carries more than its rated current. The rated current is the balanced three-phase current at the rated speed. In delta the winding currents are the branch currents; in star they are the line currents, so the two connections derate differently. The “best” run capacitor (◎ on C_run in circuit mode) minimises the voltage unbalance $|V_-|/|V_+|$ at the running speed.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Light load.</strong> A capacitor sized for full load over-compensates at light load: the capacitor voltage and one winding current rise. Check the capacitor voltage and the winding currents in circuit mode, and use run capacitors rated for it (IEC 60252-1).</li>
<li><strong>Rotation.</strong> Connecting the capacitor to the other supply line reverses the direction of rotation.</li>
<li><strong>Starting.</strong> With the run capacitor alone the starting torque is small, so fans and unloaded machines start but loaded machines may not. A start capacitor switched out at about 75 % of speed (centrifugal switch, current relay or timer) raises it.</li>
<li><strong>Size.</strong> The connection is used for small motors (up to about 2 kW). For larger motors use a rotary phase converter or a VFD with single-phase input.</li>
<li>The model leaves out saturation and the extra rotor heating from the negative-sequence current, which flows at almost twice the supply frequency. Treat the derating as a best case.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>G. Springer, <em>Fachkunde Elektrotechnik</em>, 18th ed., Europa-Lehrmittel, 1989, p. 295 (70 µF per kW at 230 V; DIN 48501).</li>
<li>H.-G. Boy, H. Flachmann, O. Mai, <em>Die Meisterprüfung Elektrische Maschinen und Steuerungstechnik</em>, 4th ed., Vogel, 1983, pp. 160–161 (start capacitor up to twice the run capacitor).</li>
<li>W. Hille, <em>Fachkunde für Elektroberufe</em>, 7th ed., Teubner, 1983, p. 251 (output about 80 %).</li>
<li>R. Fischer, H. Linse, <em>Elektrotechnik für Maschinenbauer</em>, 10th ed., Vieweg+Teubner, 2000, p. 273 (starting torque 20–50 %).</li>
<li>A. E. Fitzgerald, C. Kingsley Jr., S. D. Umans, <em>Electric Machinery</em>, 6th ed., McGraw-Hill, 2003, ch. 6 and 9 (induction machine circuit; unbalanced operation by symmetrical components).</li>
<li>P. C. Krause, O. Wasynczuk, S. D. Sudhoff, <em>Analysis of Electric Machinery and Drive Systems</em>, 2nd ed., Wiley-IEEE Press, 2002, ch. 6 (the 3 hp, 220 V example machine).</li>
<li>IEC 60252-1, <em>AC motor capacitors — Part 1: General</em>.</li>
</ul>`,
    },
  ],
};
