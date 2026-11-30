import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Servo motors — how this calculator works',
    lead:
      'Two kinds of servo share the name. An RC (hobby) servo is a geared motor with its own position loop, commanded by the width of a pulse repeated every frame; this page maps pulse width to angle with the maker’s stated range, and turns the spec-sheet speed and torque into move times and load capacity. An industrial servo is sized from the move it must make: this page computes the torque of a trapezoidal move profile, its RMS value over the cycle, the peak torque and speed, and the inertia ratio, and checks them against the motor ratings.',
  },
  sections: [
    {
      title: 'RC servo: pulse width and angle',
      html: `<p>The servo compares the pulse width $t_p$ with its own potentiometer and drives the horn until they agree. The mapping is linear between two end pulses $t_{min}$ and $t_{max}$, which turn the horn through the stated travel $\\Theta$:</p>
$$\\theta = (t_p - t_c)\\,\\frac{\\Theta}{t_{max} - t_{min}},\\qquad t_c = \\frac{t_{min} + t_{max}}{2}$$
<p>There is no single standard for the range. 1000–2000 µs is a common convention, many servos accept 500–2500 µs, and the Hitec HS-422 spec sheet gives 900–2100 µs for ±60° with a 1500 µs centre. Enter what your servo’s sheet says; past the stated travel some servos keep turning and others hit an end stop and stall at full current.</p>
<p>The pulse repeats every frame $T_F$, classically 20 ms (50 Hz), so the duty cycle is only $t_p/T_F$ ≈ 5–10 %. The dead band (5 µs on the HS-422) is the smallest change the servo answers, $\\Theta\\,t_{db}/(t_{max}-t_{min})$ in angle. If the pulse comes from a timer, its step sets the command resolution the same way: a 16-bit timer spanning 20 ms has 0.305 µs steps.</p>`,
    },
    {
      title: 'RC servo: speed and torque',
      html: `<p>Speed is rated as the time to turn 60° with no load, $t_{60}$, so $\\omega = 60°/t_{60}$ and a move of $\\Delta\\theta$ takes about $t_{60}\\,\\Delta\\theta/60°$ (plus acceleration, and more under load). Torque is usually given in kgf·cm: 1 kgf is exactly 9.806 65 N, so 1 kgf·cm = 0.098 066 5 N·m (and 1 oz·in = 7.0616 mN·m). A load of mass $m$ at arm length $r$ needs, with the arm horizontal,</p>
$$T_L = m\\,g\\,r$$
<p>The stall torque is the torque at which the servo stops; it draws its stall current there and heats quickly. A brushed motor’s speed falls roughly linearly with torque, so maximum power is near half stall torque and half speed. Keep the running torque well below stall: the margin is yours to choose (the spec sheet’s “peak efficiency torque”, about a fifth of stall on the HS-422, shows where it runs best). The speed–torque line of the motor itself is on the DC Motor Speed page.</p>`,
    },
    {
      title: 'Industrial servo: sizing a move',
      html: `<p>A point-to-point move of $\\theta_m$ in $t_m$ with a trapezoidal speed profile accelerates for $t_a = a\\,t_m$, runs at constant speed for $t_c = t_m - 2t_a$ and decelerates for $t_a$. Its peak speed and acceleration are</p>
$$\\omega_{pk} = \\frac{\\theta_m}{t_m - t_a},\\qquad \\alpha = \\frac{\\omega_{pk}}{t_a}$$
<p>($a = 1/3$ is the 1/3–1/3–1/3 trapezoid, which for a pure-inertia load needs the least RMS torque and peak power, since $a(1-a)^2$ is largest at $a = 1/3$; $a = 1/2$ is a triangle, which needs the lowest peak speed). With the total inertia at the motor shaft $J = J_M + J_L$ and friction $T_f$ opposing the motion, the motor torque in the three segments is</p>
$$T_{acc} = J\\alpha + T_f,\\qquad T_{run} = T_f,\\qquad T_{dec} = -J\\alpha + T_f$$
<p>The motor’s temperature follows the mean of $T^2$ (copper loss ∝ $I^2$ ∝ $T^2$), so the thermal check uses the RMS torque over the whole cycle, dwell included (this is simply the definition of the RMS value applied to the piecewise-constant torque):</p>
$$T_{rms} = \\sqrt{\\frac{T_{acc}^2\\,t_a + T_{run}^2\\,t_c + T_{dec}^2\\,t_a}{t_m + t_{dw}}}$$
<p>A motor fits when $T_{rms} \\le T_N$ (rated), the peak torque $\\le T_{max}$, the peak speed $\\le n_{max}$, and the load-to-motor inertia ratio is within the limit you accept; the status badge shows the verdict and the cards which check fails.</p>`,
    },
    {
      title: 'Solving',
      html: `<ul><li><b>RC</b>: ◎ on the angle (default) gives the angle for a pulse; ◎ on the pulse width gives the pulse for an angle.</li>
<li><b>Industrial</b>: the RMS torque is computed from the move (default). ◎ on the move time finds the shortest move whose RMS torque equals the value entered for $T_{rms}$, usually the rated torque. Shorter moves need much more torque ($T_{rms}^2$ grows as $1/t_m^3$), while a slow move still pays the friction, so the RMS torque has a lowest value; below it there is no answer. The root is found by a logarithmic scan and Brent’s method, and the shortest root is kept.</li></ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Spec-sheet speeds and torques are at a stated voltage (4.8 V and 6 V for the HS-422) and 25 °C; at the other voltage pick the other preset.</li>
<li>Many digital servos accept frames much shorter than 20 ms; analogue ones may jitter or overheat. Check before raising the rate.</li>
<li>Refer every load to the motor shaft: through a gear of ratio $i$ the load inertia divides by $i^2$ and the torque by $i$ (times the gear efficiency); a mass $m$ on a screw of lead $p$ adds $m\\,(p/2\\pi)^2$.</li>
<li>A vertical axis needs holding torque during the dwell too, which raises the RMS value; the friction input here is applied only while moving.</li>
<li>Peak power $T_{acc}\\,\\omega_{pk}$ at the end of the acceleration sizes the drive and the supply (plus losses).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Hitec RCD, HS-422 Deluxe Standard Servo spec sheet, v2.2 (2023): pulse range, travel, dead band, speed and stall torque at 4.8 V and 6.0 V.</li>
<li>NIST SP 811 (2008), <i>Guide for the Use of the International System of Units</i>, Appendix B: kilogram-force, ounce-force, inch.</li>
<li>BIPM, <i>The International System of Units</i>, 9th ed. (2019): standard acceleration of gravity $g_n$ = 9.806 65 m/s².</li>
<li>A. Hughes, B. Drury, <i>Electric Motors and Drives</i>, 3rd ed., Newnes, 2006 (inertia referred through gears, servo drives).</li>
</ul>`,
    },
  ],
};
