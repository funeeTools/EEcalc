import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'BLDC winding temperature — how this calculator works',
    lead:
      'A motor’s continuous rating is a thermal limit: the copper loss heats the winding until it can pass the heat to the housing and the air as fast as it is made. This page uses the two-body thermal model of motor data sheets (winding and housing, with their thermal resistances and time constants) and copper resistance that rises with temperature to find the steady and transient winding temperature for a constant or on/off load, the continuous current for a temperature limit, the time to reach the limit from cold, and the hottest ambient allowed.',
  },
  sections: [
    {
      title: 'Thermal network',
      html: `<p>maxon and Faulhaber give four thermal figures: $R_{th1}$ winding to housing, $R_{th2}$ housing to ambient, and the time constants of the winding $\\tau_w$ and of the motor $\\tau_s$. Reading them as two lumped bodies, $C_w = \\tau_w/R_{th1}$ and $C_s = \\tau_s/R_{th2}$:</p>
$$C_w\\dot T_W = P_{Cu}(T_W) - \\frac{T_W - T_H}{R_{th1}}, \\qquad C_s\\dot T_H = \\frac{T_W - T_H}{R_{th1}} - \\frac{T_H - T_A}{R_{th2}} + P_o$$
<p>The copper loss is $P_{Cu} = k\\,I^2R(T_W)$ with $R(T) = R_{25}[1 + \\alpha_{20}(T - 20)]/[1 + 5\\alpha_{20}]$, $\\alpha_{20} = 0.00393$ /K for annealed copper (IEC 60028), and $k = 1$ for a block-commutated or data-sheet (DC-equivalent) current with the phase-to-phase resistance, $k = 1.5$ for a sinusoidal phase current in rms. $P_o$ collects iron and friction loss, which heat the stator rather than the winding.</p>`,
    },
    {
      title: 'Steady state and continuous current',
      html: `<p>In steady state the same heat crosses both resistances, so with $R_{th} = R_{th1} + R_{th2}$ and $P_{Cu} = a + bT_W$ (affine in temperature):</p>
$$T_W = \\frac{T_A + R_{th2}P_o + R_{th}\\,a}{1 - R_{th}\\,b}$$
<p>When $R_{th}\\,b \\ge 1$ there is no steady state: each kelvin raises the loss by more than the motor can shed — thermal runaway. Setting $T_W = \\vartheta_{max}$ gives the continuous current in closed form, $I_{cont} = \\sqrt{(\\vartheta_{max} - T_A - R_{th2}P_o)/(R_{th}\\,k\\,R(\\vartheta_{max}))}$, the formula behind data-sheet continuous currents. With $P_o$ set to the no-load power at nominal speed, the maxon RE 40 48 V winding comes out at 3.22 A against the catalogue’s 3.17 A (1.5 % high; without $P_o$ it would be 3.40 A) (the example and the tests check it).</p>`,
    },
    {
      title: 'Transients and duty cycles',
      html: `<p>Because $P_{Cu}$ is affine in $T_W$, the network is linear, $\\dot x = Ax + u$, and each stretch of constant current has the exact solution $x(t) = x^* + e^{At}(x_0 - x^*)$ with the 2×2 matrix exponential; its two time constants are the coupled-network versions of $\\tau_w$ and $\\tau_s$. For an on/off cycle the page finds the periodic state directly: the cycle map $x \\mapsto \\Phi_{off}\\Phi_{on}x + c$ has the fixed point $x_0 = (I - \\Phi_{off}\\Phi_{on})^{-1}c$, and the peak winding temperature over that cycle is the answer. The graph runs the same equations from cold. An rms-current estimate is fine when the cycle is short against $\\tau_w$; for longer cycles the winding follows the pulses and the page reports the true peak.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>The continuous current for a winding temperature is the closed form above; with a duty cycle the on-time current is found by Brent’s method on the cycle peak, which rises monotonically with current. The winding temperature is affine in the ambient for a fixed current, so the hottest ambient follows from two evaluations. The time to the limit is the first crossing of $\\vartheta_{max}$ at a constant current from cold, found by bisection.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>$R_{th2}$ on a data sheet is for the motor alone in still air; a metal mounting flange or forced air can halve it. Measure it if the margin is small.</li>
<li>Magnets weaken as they warm (NdFeB about −0.1 %/K), so a hot motor needs more current for the same torque; iterate with the <a href="#/motor/bldc-motor">BLDC Motor</a> page, whose winding temperature field takes this page’s answer.</li>
<li>Insulation classes (IEC 60085): B 130 °C, F 155 °C, H 180 °C. Data sheets give the motor’s own maximum winding temperature; use it.</li>
<li>Losses by type for an operating point: <a href="#/motor/bldc-efficiency">BLDC Efficiency</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>maxon motor, catalogue pages EC 45 flat 70 W (EN 21-299) and RE 40 150 W: thermal data R_th1, R_th2, τ_w, τ_s, maximum winding temperature, nominal current; maxon <em>Key information</em> (thermal model and continuous current).</li>
<li>Faulhaber, technical information for DC and BLDC motors (thermal resistances R_th1, R_th2 and time constants τ_w1, τ_w2).</li>
<li>F. P. Incropera, D. P. DeWitt et al., <em>Fundamentals of Heat and Mass Transfer</em>, Wiley (lumped-capacitance transient conduction).</li>
<li>IEC 60028, International standard of resistance for copper (α₂₀ = 0.00393 /K); IEC 60085, thermal classes of electrical insulation.</li>
</ul>`,
    },
  ],
};
