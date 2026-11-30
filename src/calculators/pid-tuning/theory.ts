import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'PID tuning rules — how this calculator works',
    lead:
      'Most process and many motion loops can be described well enough by three numbers from an open-loop step test: the gain K, the time constant τ and the dead time θ. From that first-order-plus-dead-time model this page gives the controller settings of five classic rules, converts them between the ideal, parallel and series forms, and simulates the closed loop so you can see what each rule really does.',
  },
  sections: [
    {
      title: 'The process model',
      html: `<p>The first-order-plus-dead-time (FOPDT) model is</p>
$$G(s) = \\frac{K\\,e^{-\\theta s}}{\\tau s + 1}$$
<p>After a unit step of the controller output (loop open) the measurement does nothing for $\\theta$, then rises as $K\\,(1 - e^{-(t-\\theta)/\\tau})$. The two-point fit of Smith reads the times at which the response has made 28.3 % and 63.2 % of its final change, which for this model are $\\theta + \\tau/3$ and $\\theta + \\tau$:</p>
$$\\tau = 1.5\\,(t_{63} - t_{28}),\\qquad \\theta = t_{63} - \\tau$$
<p>Higher-order lags show up as extra dead time; that is why the dead time in a fitted model is often longer than the pure transport delay. The ratio $\\theta/\\tau$ (or the normalised dead time $\\theta/(\\theta+\\tau)$) decides how hard the loop can be pushed.</p>`,
    },
    {
      title: 'Controller forms',
      html: `<p>All gains on this page are given first in the <strong>ideal</strong> (standard, ISA, non-interacting) form, then converted:</p>
$$u = K_p\\left(e + \\frac{1}{T_i}\\int e\\,dt + T_d\\frac{de}{dt}\\right) = K_p\\,e + K_i\\int e\\,dt + K_d\\frac{de}{dt}$$
<p>with the <strong>parallel</strong> gains $K_i = K_p/T_i$ and $K_d = K_p T_d$. The <strong>series</strong> (interacting) form $K_c\\,(1 + 1/\\tau_I s)(1 + \\tau_D s)$ is related by $K_p = K_c(1 + \\tau_D/\\tau_I)$, $T_i = \\tau_I + \\tau_D$, $T_d = \\tau_I\\tau_D/(\\tau_I + \\tau_D)$ (Skogestad 2003, eq. 36). It only exists when $T_i \\ge 4T_d$. Entering ideal-form numbers into a series-form controller (or the reverse) is a common tuning mistake: check which form your PLC or drive uses.</p>`,
    },
    {
      title: 'The tuning rules',
      html: `<p>With $a = K\\theta/\\tau$ and $r = \\theta/\\tau$:</p>
<table>
<tr><th>Rule</th><th>P</th><th>PI</th><th>PID</th></tr>
<tr><td>Ziegler–Nichols step</td><td>$K_p = 1/a$</td><td>$0.9/a$, $T_i = \\theta/0.3 = 3.33\\theta$</td><td>$1.2/a$, $T_i = 2\\theta$, $T_d = \\theta/2$</td></tr>
<tr><td>Ziegler–Nichols ultimate</td><td>$0.5K_u$</td><td>$0.45K_u$, $T_i = P_u/1.2$</td><td>$0.6K_u$, $T_i = P_u/2$, $T_d = P_u/8$</td></tr>
<tr><td>Cohen–Coon</td><td>$\\frac{1}{a}(1 + \\frac{r}{3})$</td><td>$\\frac{1}{a}(0.9 + \\frac{r}{12})$, $T_i = \\theta\\frac{30+3r}{9+20r}$</td><td>$\\frac{1}{a}(\\frac{4}{3} + \\frac{r}{4})$, $T_i = \\theta\\frac{32+6r}{13+8r}$, $T_d = \\frac{4\\theta}{11+2r}$</td></tr>
<tr><td>SIMC</td><td>$\\frac{\\tau}{K(\\tau_c+\\theta)}$</td><td>same $K_p$, $T_i = \\min(\\tau, 4(\\tau_c+\\theta))$</td><td>PI (see below)</td></tr>
<tr><td>AMIGO</td><td>—</td><td>$\\frac{0.15}{K} + \\left(0.35 - \\frac{\\theta\\tau}{(\\theta+\\tau)^2}\\right)\\frac{\\tau}{K\\theta}$, $T_i = 0.35\\theta + \\frac{13\\theta\\tau^2}{\\tau^2+12\\theta\\tau+7\\theta^2}$</td><td>$\\frac{1}{K}(0.2 + 0.45\\frac{\\tau}{\\theta})$, $T_i = \\theta\\frac{0.4\\theta+0.8\\tau}{\\theta+0.1\\tau}$, $T_d = \\frac{0.5\\theta\\tau}{0.3\\theta+\\tau}$</td></tr>
</table>
<p>The ultimate gain $K_u$ and period $P_u$ are what a P-only controller would show at the edge of oscillation. For the FOPDT model they follow exactly from the frequency $\\omega_u$ where the phase reaches −180°: $\\arctan(\\omega_u\\tau) + \\omega_u\\theta = \\pi$, $K_u = \\sqrt{1+(\\omega_u\\tau)^2}/K$, $P_u = 2\\pi/\\omega_u$.</p>
<p><strong>Ziegler–Nichols</strong> (1942) aims at a quarter-amplitude decay: fast, but oscillatory, with little robustness. The step-response PI integral time is the paper’s $\\theta/0.3$; later tables (Åström and Hägglund) round it to $3\\theta$. <strong>Cohen–Coon</strong> (1953) adds a dependence on $\\theta/\\tau$ and is similarly aggressive. <strong>SIMC</strong> (Skogestad 2003) has one tuning knob, the desired closed-loop time constant $\\tau_c$; $\\tau_c = \\theta$ is the recommended trade-off between speed and robustness. For a lag-dominant process it shortens the integral time to $4(\\tau_c+\\theta)$ so that load disturbances are rejected quickly. For a first-order model SIMC gives a PI controller; derivative action appears only for a second-order model, so with PID selected the PI values are shown. <strong>AMIGO</strong> (Åström and Hägglund) was fitted to give a maximum sensitivity of about 1.4 over a large batch of test processes; its PID rule is conservative, especially when $\\theta/(\\theta+\\tau) < 0.3$.</p>`,
    },
    {
      title: 'The simulation',
      html: `<p>Each rule is simulated in closed loop on the same FOPDT model. The plant is integrated exactly over each time step for a held input ($y_{k+1} = e^{-h/\\tau}y_k + K(1-e^{-h/\\tau})u$), and the dead time is a buffer of past controller outputs. The controller acts on the error with its P and I terms, and on the measurement alone with its D term (so a setpoint step gives no derivative kick), filtered with $T_d/10$. The load step enters at the process input, ahead of the dead time, as in the drawing. There is no output limit and no anti-windup, so the peak controller output is worth checking against your actuator. The simulated time covers the slowest loop: at least ten times $\\tau_c + \\theta$ and five times the longest integral time.</p>
<p>Overshoot is the peak above the final value (for a load step: the peak deviation as a share of the open-loop change $K$). The settling time is the last time the measurement is outside a 2 % band; IAE is the integral of the absolute distance from the final value (for a P-only loop that leaves out the steady offset, which would otherwise grow with the simulated time). The overshoot limit marks each rule green or red.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>The model sets the result.</strong> A dead time read 30 % short makes every rule more aggressive by about as much. Repeat the step test, in both directions, around the operating point.</li>
<li><strong>Setpoint vs load.</strong> Rules tuned for load rejection (ZN, AMIGO PID) overshoot on setpoint steps; set-point weighting or a setpoint ramp removes most of it without slowing load rejection.</li>
<li><strong>Digital controllers</strong> add about half a sample period of dead time; sample at least ten times faster than the closed-loop time constant.</li>
<li><strong>Motor speed and position loops</strong> are usually tuned from the motor and load model rather than a step test, but a speed loop with a filtered sensor often fits an FOPDT model well.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>S. Skogestad, “Simple analytic rules for model reduction and PID controller tuning”, <em>Journal of Process Control</em> 13 (2003) 291–309 (SIMC rules, series/ideal conversion, Ziegler–Nichols ultimate-gain settings, worked cases).</li>
<li>K. J. Åström, T. Hägglund, <em>Advanced PID Control</em>, ISA, 2006, ch. 7 “A Ziegler–Nichols replacement” (AMIGO rules 7.5 and 7.7, example 7.1).</li>
<li>T. Hägglund, K. J. Åström, “Revisiting the Ziegler–Nichols step response method for PID control”, <em>Journal of Process Control</em> 14 (2004) 635–650.</li>
<li>J. G. Ziegler, N. B. Nichols, “Optimum settings for automatic controllers”, <em>Trans. ASME</em> 64 (1942) 759–768.</li>
<li>G. H. Cohen, G. A. Coon, “Theoretical consideration of retarded control”, <em>Trans. ASME</em> 75 (1953) 827–834.</li>
<li>D. E. Seborg, T. F. Edgar, D. A. Mellichamp, F. J. Doyle, <em>Process Dynamics and Control</em>, 4th ed., Wiley, 2016, ch. 7 (Smith’s two-point step-test fit) and ch. 12 (tuning tables).</li>
</ul>`,
    },
  ],
};
