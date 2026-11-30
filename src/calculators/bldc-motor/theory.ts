import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'BLDC motor operating point — how this calculator works',
    lead:
      'Seen from its DC supply, a brushless DC motor with its drive behaves like a brushed DC motor: a back-EMF proportional to speed in series with the winding resistance. This page uses that DC-equivalent model in the line-to-line convention of motor datasheets to find the speed, current, power and efficiency at a load, the no-load, stall and peak-efficiency points, and the electrical and commutation frequencies, and solves for the supply voltage, the speed constant or the load for a target speed.',
  },
  sections: [
    {
      title: 'The DC-equivalent model',
      html: `<p>Under block (six-step) commutation two phases of the wye winding conduct in series at any moment, so the supply sees the line-to-line resistance $R_{LL}$ and the line-to-line back-EMF. For a trapezoidal motor that EMF is flat over each 60° step, $E_{LL} = K\\,\\omega$, and the steady-state equations are those of a DC motor:</p>
$$V_{dc} = K\\,\\omega + R_{LL}\\,I, \\qquad T = K\\,(I - I_0)$$
<p>Power balance $E_{LL} I = T_{em}\\,\\omega$ makes the torque constant and the back-EMF constant the same number in SI units, so</p>
$$K_t = K_e = \\frac{1}{K_v}\;[\\mathrm{rad/s/V}] = \\frac{60}{2\\pi\\,K_v\\,[\\mathrm{rpm/V}]}$$
<p>exactly; 1000 rpm/V is 9.549 mN·m/A. This is the convention of maxon and Faulhaber data sheets (terminal resistance phase to phase, torque constant per DC ampere) and of hobby $K_v$ ratings. The no-load current $I_0$ stands for friction and iron loss as a constant torque $K I_0$. From these follow the no-load speed $(V - R I_0)/K$, the stall current $V/R$, the stall torque $K(V/R - I_0)$, the maximum power at half the stall torque and the peak efficiency $(1-\\sqrt{I_0/I_A})^2$ at $I = \\sqrt{I_0 I_A}$ (maxon’s formulae, shared with the <a href="#/motor/dc-motor-speed">DC Motor Speed</a> page).</p>
<p>With a fan or propeller the load torque rises with the square of speed, $T = T_{ref}(n/n_{ref})^2$, and the speed settles where the motor line crosses the load parabola (a quadratic in $\\omega$ with one positive root).</p>`,
    },
    {
      title: 'Phase and line constants, block and sinusoidal drive',
      html: `<p>For a sinusoidal motor under field-oriented control ($i_d = 0$) the phase EMF is $E_{ph,rms} = K\\omega/\\sqrt6$ when $K$ is the line-to-line peak constant, and the torque is $T = 3E_{ph,rms}I_{rms}/\\omega = \\sqrt{3/2}\\,K\\,I_{rms}$. Space-vector PWM gives a line-to-line peak of up to $V_{dc}$, so per phase $V_{dc}/\\sqrt6 = E_{ph,rms} + (R_{LL}/2)\\,I_{rms}$ when the inductance is neglected. Substituting $I_{rms} = T/(\\sqrt{1.5}\\,K)$:</p>
$$V_{dc} = K\\,\\omega + R_{LL}\\,\\frac{T}{K}, \\qquad P_{Cu} = 1.5\\,I_{rms}^2R_{LL} = \\left(\\frac{T}{K}\\right)^2 R_{LL}$$
<p>— the same line and the same copper loss as block commutation. So one DC-equivalent current $I = I_0 + T/K$ describes both drives; only the phase current differs: $I_{rms} = I/\\sqrt{1.5} = 0.816\\,I$ with a peak of $1.155\\,I$ for sinusoidal drive, and $\\sqrt{2/3}\\,I$ rms with a flat top of $I$ for 120° blocks. Sine-triangle PWM reaches only $\\tfrac{\\sqrt3}{2}V_{dc}$ line to line, which the page applies as the factor $m$. The Tables tab lists the constant in each convention: per phase-rms ampere $K_{t,rms} = \\sqrt{1.5}\\,K$; servo data sheets quote $K_e$ in V<sub>rms</sub> line to line, $K/\\sqrt2$, which gives the familiar $K_{t,rms} = \\sqrt3\\,K_{e,LL,rms}$; per phase the trapezoidal flat top is $K/2$ and the sinusoidal peak $K/\\sqrt3$. Neglecting the inductance understates the voltage FOC needs: at the EC 45 flat default point $\\omega_e L_{ph} I_{rms} \\approx 1.9$ V against 9.8 V per phase, about 2 % more voltage (quadrature sum). A sinusoidal-EMF motor run on block commutation sees a slightly lower average EMF, so its $K_v$ measured that way differs by a few per cent.</p>`,
    },
    {
      title: 'Electrical frequency and commutation',
      html: `<p>With $p$ pole pairs the currents go through $p$ electrical cycles per revolution: $f_e = p\\,n/60$ (n in rpm), often quoted as electrical rpm $p\\,n$ against a controller’s limit. Block commutation steps six times per electrical cycle, at the edges of the three Hall signals, so the commutation rate is $6f_e$. The pole count does not enter the torque or speed equations, but iron loss and the inductive voltage drop grow with $f_e$.</p>`,
    },
    {
      title: 'Solving for a target speed',
      html: `<p>The model is linear in voltage and torque, so these inverses are exact: the supply $V_{dc} = (K\\omega + R_{LL}(I_0 + T/K))/m$ and the load $T = K((mV_{dc} - K\\omega)/R_{LL} - I_0)$ (for a fan, scaled back to $n_{ref}$). For the speed constant, $K^2\\omega - K(mV_{dc} - R I_0) + R T = 0$ has two roots when a solution exists. The page takes the larger $K$ (lower $K_v$), the low-current root whose operating point lies above half the no-load speed, and names the other in a note. The resistance is held fixed; in a real rewind $R$ scales with the square of the turns, so treat the answer as a first step and re-enter the new winding’s resistance.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Data-sheet nominal speeds are quoted with a warm winding and include iron losses that grow with speed, so they sit a little below this 25 °C line. Set the winding temperature (the <a href="#/motor/bldc-thermal">BLDC Thermal</a> page finds it).</li>
<li>Inductance, commutation overlap and inverter drops are not modelled. For the loss breakdown with the inverter, iron-loss scaling and the voltage limit with inductance use <a href="#/motor/bldc-efficiency">BLDC Efficiency</a>; for the winding that gives a $K_v$, <a href="#/motor/bldc-winding">BLDC Winding</a>.</li>
<li>At stall the drive sees $V/R$ unless it limits the current; most controllers do, and the page warns instead of modelling the limiter.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. Krishnan, <em>Permanent Magnet Synchronous and Brushless DC Motor Drives</em>, CRC Press, 2010, ch. 2 (PMSM phasor equations), ch. 9 (BLDC block commutation).</li>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives</em>, 4th ed., Newnes, 2013, ch. 3 (DC motor steady state) and ch. 9 (brushless motors).</li>
<li>maxon motor, <em>Key information — motor data and formulae</em>; catalogue page EC 45 flat 70 W (EN 21-299): K_v 236 rpm/V, R 0.573 Ω phase to phase, I₀ 270 mA, 8 pole pairs.</li>
<li>N. Mohan, T. M. Undeland, W. P. Robbins, <em>Power Electronics</em>, 3rd ed., Wiley, 2003, ch. 8 (three-phase inverters, linear modulation).</li>
<li>D. G. Holmes, T. A. Lipo, <em>Pulse Width Modulation for Power Converters</em>, IEEE Press/Wiley, 2003, ch. 5 (space-vector modulation).</li>
</ul>`,
    },
  ],
};
