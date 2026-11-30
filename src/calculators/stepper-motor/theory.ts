import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Stepper motors — how this calculator works',
    lead:
      'A stepper turns a fixed angle for every STEP pulse, so speed and position follow from the pulse count and rate. What limits it is torque: a chopper driver holds the phase current only up to the corner speed, above which the winding inductance and back-EMF eat the supply voltage and the torque falls. This page works out the steps, resolution and speeds, the available torque at speed from the data-sheet R, L, holding torque and supply voltage, and the ramp time, top speed, load or supply voltage that fits with a safety factor.',
  },
  sections: [
    {
      title: 'Steps, resolution and speed',
      html: `<p>A two-phase hybrid motor with full-step angle $\\theta_s$ makes $N_{fs} = 360°/\\theta_s$ full steps per revolution (200 for 1.8°, 400 for 0.9°). A driver set to $\\mu$ microsteps per full step needs</p>
$$N = \\frac{360°}{\\theta_s}\\,\\mu\\ \\text{pulses/rev},\\qquad f_{STEP} = N\\,\\frac{n}{60},\\qquad v = s\\,\\frac{n}{60}$$
<p>with $n$ in rpm and $s$ the travel per motor revolution: the lead of a screw (pitch × starts) or teeth × belt pitch for a timing pulley. The travel per microstep is $s/N$. A 1/16-step NEMA 17 on a GT2 20-tooth pulley moves 40 mm/rev in 3200 pulses: 12.5 µm per pulse.</p>
<p>Microsteps are a resolution of the command, not of the position. The static torque–angle curve is roughly sinusoidal, $T = T_0\\sin\\left(\\frac{\\pi}{2}\\frac{\\theta}{\\theta_s}\\right)$, peaking one full step from rest, so one microstep moves against only</p>
$$T_\\mu = T_0\\sin\\frac{\\pi}{2\\mu}$$
<p>(10 % of $T_0$ at 1/16 step), and a steady load $T_L$ leaves the rotor $\\frac{2\\theta_s}{\\pi}\\arcsin(T_L/T_0)$ behind its commanded angle. Where friction exceeds $T_\\mu$ the rotor moves in groups of microsteps.</p>`,
    },
    {
      title: 'Why the torque falls with speed',
      html: `<p>A chopper drive applies the full supply $V_S$ to a winding and switches it off when the current reaches its set value, so at low speed the current, and the torque, are constant. Each phase is an inductance $L$ in series with a resistance $R$ and a back-EMF $E = K_e\\omega$. With sine/cosine microstepping the phase current has amplitude $\\hat I = \\sqrt2\\,I_D$ at the electrical frequency $\\omega_e = N_r\\,\\omega$, where $N_r = 90°/\\theta_s$ is the number of rotor teeth (50 for 1.8°). The motor is treated as a two-phase permanent-magnet synchronous machine; in the rotor frame, with $i_q$ the torque-producing current and $i_d$ the current along the magnet axis,</p>
$$v_d = R\\,i_d - \\omega_e L\\,i_q,\\qquad v_q = R\\,i_q + \\omega_e L\\,i_d + K_e\\omega,\\qquad T = K_t\\,i_q - T_D$$
<p>The driver limits $|i| \\le \\hat I$, and its bridge can put at most $V_m = k_V V_S$ on a phase. At full duty a chopper bridge applies a $\\pm V_S$ square wave whose fundamental is $\\frac{4}{\\pi}V_S$, so $k_V = 4/\\pi$ by default (set 1 for a drive that stays in sine PWM). An open-loop stepper has no commutation control: the rotor simply settles at whatever load angle the load needs. Its pull-out torque is therefore the largest $K_t i_q$ that any current vector meeting both limits can give. In the current plane the voltage limit is a disc of radius $V_m/|Z|$ centred at $-jE/Z$ ($Z = R + j\\omega_e L$), the current limit a disc of radius $\\hat I$; the answer is the highest point of their intersection, which the page finds in closed form.</p>
<p>Up to the corner speed $n_c$, where $(\\hat I R + K_e\\omega)^2 + (\\omega_e L\\hat I)^2 = V_m^2$, the full set current flows in phase with the back-EMF and the torque is flat. Above it the best current leads the back-EMF ($i_d < 0$, like field weakening), which lets the motor keep some torque well past the speed where $K_e\\omega = V_S$; the torque falls roughly as $1/n$ (the constant-power region of a step-motor curve). Against the Minebea 23KY-K040B and K740B pull-out curves (24 V chopper, 2.8 A) this model is within about ±15 % from 30 to 1200 rpm: up to 15 % high near standstill and in the corner region, and 10–15 % low at the highest speeds.</p>
<p>$K_t = K_e$ in SI units (N·m/A = V·s/rad). Stepper data sheets rarely give it, so it is estimated from the holding torque, measured with both phases at the rated current: two phases at $I_R$ make a torque vector $\\sqrt2\\,K_t I_R$, so $K_t = T_H/(\\sqrt2\\,I_R)$. This is the usual back-EMF estimate $E_{pk} = \\sqrt2\\,\\pi\\,T_H\\,(\\text{rev/s})/I_R$. With $I_D = I_R$ (rms) the low-speed torque is $T_0 = T_H$ and the winding heating is the same as full-step drive at rated current. The detent torque $T_D$ is subtracted as a constant loss while the rotor turns.</p>`,
    },
    {
      title: 'The rise-time rule',
      html: `<p>Ignoring $R$ and the back-EMF, the current can change no faster than $V_S/L$, so it needs $t_r = L\\hat I/V_S$ to rise to its set value. The corner of that inductance-only model is where $\\omega_e L\\hat I = V_S$, i.e. where the full-step period has shrunk to $(\\pi/2)\\,t_r$:</p>
$$n_{c,L} = \\frac{60}{2\\pi}\\,\\frac{V_S}{N_r L \\hat I}$$
<p>It explains why a higher supply and a lower-inductance winding raise the usable speed (step-motor guides put the output power above the corner at about $V_S/\\sqrt L$: a winding with half the turns has a quarter of the inductance and needs twice the current). But it ignores the back-EMF, which for a typical NEMA 17 at 24 V matters as much as the inductance, so it overstates the corner (by about a third for the default motor at 24 V, more at higher voltage). The graph shows it dashed for comparison; the page uses the full equation.</p>`,
    },
    {
      title: 'Ramp, safety factor and solving',
      html: `<p>For a linear speed ramp from standstill to $\\omega$ in $t_{acc}$ the motor must supply the load torque plus $J\\,\\omega/t_{acc}$, with $J = J_R + J_L$ referred to the motor shaft (a mass $m$ on a screw or belt: $J = m\\,(s/2\\pi)^2$). The available torque only falls with speed, so the worst point of the ramp is its end:</p>
$$T(\\omega) \\ge SF\\left(T_L + J\\,\\frac{\\omega}{t_{acc}}\\right)$$
<p>Steppers are open-loop: a motor that runs short of torque loses steps or stalls instead of slowing down, which is why sizing guides add a safety factor of about 1.5–2. Each ◎ option makes this an equality:</p>
<ul><li><b>Ramp time</b> (default): $t_{acc} = J\\omega/(T(\\omega)/SF - T_L)$.</li>
<li><b>Top speed</b>: the speed where the falling torque curve meets the rising requirement (bisection; the orange curve on the graph).</li>
<li><b>Load torque</b>: $T_L = T(\\omega)/SF - J\\omega/t_{acc}$.</li>
<li><b>Supply voltage</b>: the current needed is $\\hat I = (T_{req} + T_D)/K_t$, and the voltage follows from the equation above in closed form. No voltage helps when the requirement exceeds the low-speed torque $T_0 - T_D$.</li></ul>
<p>The speed can be entered as rpm, as STEP rate or as linear speed; click a computed one to enter that instead.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The model was checked against maker’s curves up to an electrical frequency of 2 kHz (1200 rpm for a 0.9° motor, 2400 rpm for 1.8°); beyond that the page warns, and its torque is an upper bound. Because the pull-out torque only tails off, the page reports the speed where the net torque falls to 10 % of $T_0$ rather than a top speed.</li>
<li>The model gives the drive-limited (pull-out) torque. Real curves also lose torque to iron losses and the chopper’s current decay, and dip at mid-band resonance (typically a few hundred rpm), which this page does not predict; compare with the maker’s pull-out curve at your voltage.</li>
<li>The data-sheet inductance is measured at 1 kHz and small signal; at full current it is often lower, which raises the corner somewhat.</li>
<li>The pull-in (start without ramp) rate is much lower than the pull-out speed; always ramp.</li>
<li>Run the driver at many times the rated voltage $I_R R$: that headroom is what lets the chopper force the current at speed. Stay within the driver’s and motor’s insulation rating.</li>
<li>Copper loss at rest is $2 I_D^2 R$; many drivers reduce the hold current to cut it.</li>
<li>A brushed motor’s speed–torque line is on the DC Motor Speed page; closed-loop servo sizing on the Servo Motor page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. Hughes, <i>Electric Motors and Drives</i>, 3rd ed., Newnes, 2006, ch. 9 (stepping motors: hybrid motor, chopper drives, pull-out torque); 4th ed. with B. Drury, 2013.</li>
<li>N. Mohan, T. M. Undeland, W. P. Robbins, <i>Power Electronics</i>, 3rd ed., Wiley, 2003, ch. 8 (square-wave operation: fundamental $\\frac{4}{\\pi}V_d$).</li>
<li>Minebea 23KY-K series data sheet, p. 2: torque/speed characteristics at 24 V, chopper dual (the curves this page is compared with).</li>
<li>Geckodrive, <i>Step Motor Basics</i> (corner speed, constant-torque and constant-power regions, detent torque as a running loss, sinusoidal restoring torque).</li>
<li>D. W. Jones, <i>Control of Stepping Motors</i>, University of Iowa (statics: holding and detent torque; dynamics: torque versus speed).</li>
<li>STEPPERONLINE 17HS19-2004S1 drawing A0842 rev. 0 (2025); Minebea 23KY-K series data sheet (rated current, resistance, holding and detent torque, inductance, rotor inertia).</li>
</ul>`,
    },
  ],
};
