import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'VFD motor speed — how this calculator works',
    lead:
      'A variable-frequency drive rectifies the mains onto a DC bus and switches it back into three-phase PWM at any frequency. An induction motor then turns a little below the synchronous speed of that frequency. This page uses the steady-state model of scalar V/f control to give the motor and output speed at a drive frequency, or the frequency for a target speed. It also shows the drive voltage and the torque the motor can deliver across the speed range.',
  },
  sections: [
    {
      title: 'Speed and slip under V/f control',
      html: `<p>The field turns at $n_s = 120f/p$. The rotor lags it by the slip speed $\\Delta n$, which depends on the torque and the air-gap flux. In the normal low-slip region the torque is proportional to the flux squared times the slip frequency, $T \\propto \\Phi^2 f_r$. The drive keeps $V/f$ constant up to the base frequency $f_N$, so the flux stays at its rated value. The torque–speed curve then keeps its shape and only slides along the speed axis. The slip speed for a given torque is therefore the same at every frequency:</p>
$$n = \\frac{120\\,f}{p} - \\Delta n_N\\,\\frac{T_L}{T_N},\\qquad \\Delta n_N = n_{sN} - n_N$$
<p>This is why a motor with a 1455 rpm nameplate (45 rpm slip) runs at about 1155 rpm, not 1164 rpm, at 40 Hz and full torque. A fixed slip percentage would give the second number, which is wrong. Above base frequency the voltage cannot rise further, so the flux falls as $f_N/f$ and the slip speed for the same torque grows as $(f/f_N)^2$.</p>`,
    },
    {
      title: 'Voltage, boost and available torque',
      html: `<p>The drive output follows a straight V/f line from the boost voltage at 0 Hz to $V_N$ at $f_N$. Above $f_N$ it stays at $V_N$:</p>
$$V(f) = V_{boost} + (V_N - V_{boost})\\frac{f}{f_N}\\ (f \\le f_N),\\qquad V = V_N\\ (f > f_N)$$
<p>The boost makes up for the stator resistance drop, which becomes a large part of the voltage at low frequency. Without it the flux, and with it the torque, collapses near standstill. Limited by rated current, the continuous torque is:</p>
<ul><li>below base: $T_N$ at every speed (the constant-torque region, where power grows with speed);</li>
<li>above base: $T_N f_N/f$ (the constant-power or field-weakening region);</li>
<li>at all speeds: no more than the pull-out torque, $T_b (f_N/f)^2$ above base. Beyond $f = (T_b/T_N) f_N$ this pull-out limit, not the current, sets the torque.</li></ul>
<p>A constant-torque load (a conveyor or hoist) asks for the same torque at every speed. A centrifugal fan or pump follows the affinity laws: its torque rises as speed² and its power as speed³.</p>`,
    },
    {
      title: 'Solving for the frequency',
      html: `<p>Click ◎ on the output frequency and enter the output speed you need. The page finds the frequency where (motor speed ÷ ratio) equals the target, using Brent’s method between 0 Hz and the drive maximum. The answer includes the slip at that load. If the target needs more than the maximum frequency, the page says so and gives the speed reached at $f_{max}$.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Cooling at low speed.</strong> A shaft-mounted fan loses most of its airflow at low speed, so continuous rated torque far below base frequency needs a derated motor or a separately powered fan.</li>
<li><strong>Slip compensation and vector control.</strong> Many drives add frequency in proportion to the load current, or run sensorless vector control. Either cancels most of the slip, so the real speed can be closer to $n_s$ than this page shows.</li>
<li><strong>Above base speed</strong> check the motor’s maximum mechanical speed (bearings and balance) on its data sheet, usually a little above twice base speed for small 4-pole motors.</li>
<li><strong>DC bus.</strong> A six-pulse diode bridge with a smoothing capacitor charges the bus to about the line-voltage peak, $\\sqrt2\\,V_{LL}$, at light load; under heavy load it sags towards the six-pulse average $3\\sqrt2/\\pi\\,V_{LL} \\approx 1.35\\,V_{LL}$, which is also the bus voltage with no capacitor.</li>
<li>For the equivalent-circuit torque–speed curve of the motor itself see the induction motor slip page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives: Fundamentals, Types and Applications</em>, 4th ed., Newnes, 2013, ch. 6–7 (induction motor torque–slip, inverter-fed operation, constant-torque and field-weakening regions, low-speed boost).</li>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, §7-9 (speed control by changing the line frequency; constant V/f below base, constant voltage above).</li>
<li>N. Mohan, T. Undeland, W. Robbins, <em>Power Electronics</em>, 3rd ed., Wiley, 2003, ch. 5 and 8 (diode rectifier DC bus, PWM inverter).</li>
</ul>`,
    },
  ],
};
