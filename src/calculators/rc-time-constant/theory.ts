import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'RC time constant — how this calculator works',
    lead:
      'A resistor feeding a capacitor is the simplest circuit with memory. After a voltage step the capacitor voltage moves exponentially from where it was towards where the source is pulling it, with one time scale, $\\tau = RC$. This page gives the full step response (charge or discharge between any two voltages), the time to cross a threshold, and the matching frequency-domain view: the same $RC$ is a single-pole low-pass or high-pass filter with its corner at $1/2\\pi RC$.',
  },
  sections: [
    {
      title: 'Step response',
      html: `<p>Kirchhoff’s voltage law around the loop, with $i = C\\,dv/dt$, gives the first-order equation $RC\\,\\dfrac{dv}{dt} + v = V_\\infty$. With the capacitor at $V_0$ when the step is applied ($t = 0$), its solution is</p>
$$v(t) = V_\\infty + (V_0 - V_\\infty)\\,e^{-t/\\tau},\\qquad \\tau = RC$$
<p>and the current is $i(t) = \\dfrac{V_\\infty - V_0}{R}\\,e^{-t/\\tau}$. A plain charge from 0 V is the special case $V_0 = 0$: $v = V_\\infty(1-e^{-t/\\tau})$; a discharge to ground is $V_\\infty = 0$: $v = V_0e^{-t/\\tau}$. The same expression covers a capacitor that starts part-charged, or a step between two arbitrary rails.</p>
<p>After one time constant the voltage has covered $1 - e^{-1} = 63.2\\ \\%$ of the step; after 3τ 95.0 %, after 5τ 99.3 %. It never quite arrives, which is why a threshold close to $V_\\infty$ is a poor timing reference.</p>`,
    },
    {
      title: 'Time to reach a threshold',
      html: `<p>Solving the step response for $t$ gives the time at which the voltage crosses $V_{th}$:</p>
$$t = \\tau\\,\\ln\\frac{V_0 - V_\\infty}{V_{th} - V_\\infty}$$
<p>It exists only when $V_{th}$ lies between $V_0$ and $V_\\infty$. Some useful special values: 50 % at $\\tau\\ln 2 = 0.693\\,\\tau$; 90 % at $\\tau\\ln 10 = 2.303\\,\\tau$; and the 10–90 % rise time $t_r = \\tau\\ln 9 = 2.197\\,\\tau$.</p>
<p>The energy taken from the source during a full charge is $C\\,V_\\infty(V_\\infty - V_0)$; the capacitor keeps $\\tfrac12 C(V_\\infty^2 - V_0^2)$ and the resistor dissipates $\\tfrac12 C (V_\\infty - V_0)^2$ — whatever the value of $R$. So charging a capacitor from a voltage source through any resistor is exactly 50 % efficient from 0 V, and $(V_\\infty + V_0)/(2V_\\infty)$ efficient in general.</p>`,
    },
    {
      title: 'Frequency response',
      html: `<p>Driven by a sine wave, the same network is a single-pole filter. Taking the output across $C$ gives a low-pass, across $R$ a high-pass:</p>
$$H_{LP} = \\frac{1}{1 + j f/f_c},\\qquad H_{HP} = \\frac{j f/f_c}{1 + j f/f_c},\\qquad f_c = \\frac{1}{2\\pi RC}$$
<p>At $f_c$ both responses are 3.01 dB down with ±45° phase shift; far from it they roll off at 20 dB per decade. Rise time and bandwidth are tied together: $t_r \\cdot f_c = \\ln 9 / 2\\pi \\approx 0.35$, the familiar rule for any single-pole system.</p>`,
    },
    {
      title: 'Extra resistor: pull-up and pull-down',
      html: `<p>A resistor from the capacitor node to a supply (pull-up, $R_{pu}$ to $V_{pu}$) or to ground (pull-down, $R_{pd}$) keeps the circuit first order. By Thévenin’s theorem the node sees a single source</p>
$$V_T = \\frac{V_S/R + V_{pu}/R_{pu}}{1/R + 1/R_{pu} + 1/R_{pd}},\\qquad R_T = R\\,\\|\\,R_{pu}\\,\\|\\,R_{pd}$$
<p>so the capacitor still follows the same exponential, with $\\tau = R_T C$, but it starts at the divided voltage $V_T$ for the source before the step and settles at $V_T$ for the source after it, not at the source voltages themselves. A pull-down is also how to model a load, a bleeder or capacitor leakage. Because the divider is part of the answer, the time to a threshold that lies beyond the divided final voltage is infinite.</p>
<p><strong>Open-drain or switch.</strong> Many sources only pull low: an open-drain output, a push button to ground, an I²C line. At its high level such a source is open, so R drops out and only the pull resistors move the capacitor: $\\tau = C\\,(R_{pu}\\|R_{pd})$ on a release. Pulling low it works through $R \\| R_{pu} \\| R_{pd}$ as before.</p>
<p>With extra resistors, R changes both the time constant and the final voltage, so a solved R is found numerically (a scan from 1 mΩ to 1 TΩ, then bisection); C still has an exact solution. The time constant can never exceed $C$ times the extra resistors in parallel, however large R is.</p>`,
    },
    {
      title: 'Waveform: square (PWM) and sine',
      html: `<p>The Waveform graph drives the same circuit, extra resistors included, with a source that switches back and forth between the step’s two levels, $V_0$ and $V_\\infty$, for 4 cycles.</p>
<p><strong>Square / PWM.</strong> During each part of the period the capacitor relaxes exponentially towards that level’s Thévenin voltage. One period is therefore a chain of two maps $v \\to v\\,e^{-t_k/\\tau_k} + V_k(1 - e^{-t_k/\\tau_k})$; the steady state is the voltage that maps back onto itself after one period. The square wave sits at $V_\\infty$ for the duty fraction $D$ and at $V_0$ for the rest. Without extra resistors the average is exactly $D\\,V_\\infty + (1-D)\\,V_0$ and the ripple shrinks roughly as $T/\\tau$ once the period is short compared with τ: the basis of a PWM-to-DC filter.</p>
<p><strong>Sine.</strong> A linear first-order network passes a sine as a sine: the output is $k/\\sqrt{1 + (2\\pi f\\tau)^2}$ times the input swing, lagging by $\\arctan(2\\pi f\\tau)$, around the DC level $k V_{mid} + V_{pu} R_T/R_{pu}$ ($V_{mid}$ halfway between $V_0$ and $V_\\infty$), with $k = R_T/R$ ($k = 1$ without extra resistors). At $f_c$ that is −3 dB and 45°.</p>
<p><strong>Start-up</strong> shows the capacitor starting from rest with the source at $V_0$, so the settling over about $4.6\\,\\tau$ is visible; <strong>steady state</strong> shows the waveform after many cycles. The steady-state minimum, maximum, ripple and average are listed in Results.</p>`,
    },
    {
      title: 'Solving for R, C, τ or the threshold',
      html: `<p>Click the ◎ beside a value to make it the unknown:</p>
<ul>
<li><strong>t</strong> — time to reach $V_{th}$ from the given $R$ and $C$ (τ is computed).</li>
<li><strong>V_th</strong> — the capacitor voltage at the given time $t$.</li>
<li><strong>R</strong> or <strong>C</strong> — the part needed for a design target, the other part given. The target is either “reach $V_{th}$ at time $t$” (then $\\tau = t/\\ln[(V_0 - V_\\infty)/(V_{th} - V_\\infty)]$) or the time constant itself (click ◎ on the green τ to type it).</li>
</ul>
<p>All inversions are exact rearrangements of the step response, so a solved value typed back in reproduces the target. A solved R or C is also rounded to the nearest preferred value of the chosen E-series, with the timing it actually gives.</p>`,
    },
    {
      title: 'Practical design notes',
      html: `<ul>
<li><strong>Include every resistance.</strong> The driver’s output resistance, a series LED or a switch’s on-resistance all add to $R$; the capacitor’s ESR matters only when $R$ is a few ohms.</li>
<li><strong>Use the real capacitance.</strong> Class-2 ceramics (X5R, X7R) can lose 50–80 % of their capacitance at rated DC bias, Y5V/Z5U ceramics are often specified −20 %/+80 %, and aluminium electrolytics are typically ±20 %. For timing better than ~10 %, use C0G/NP0 ceramic or film capacitors.</li>
<li><strong>Loads change both τ and V∞.</strong> A resistor $R_L$ across the capacitor (an ADC input, a bleeder, a comparator’s input network) makes the Thévenin source $V_\\infty R_L/(R + R_L)$ with resistance $R\\|R_L$; enter it as a pull-down under Extra resistor.</li>
<li><strong>Avoid thresholds near V∞.</strong> Beyond about 3τ the slope is small, so leakage, supply drift and comparator offset turn into large timing errors. Many reset and delay circuits deliberately cross at 50–70 %.</li>
<li><strong>Very large R.</strong> Above a few MΩ, capacitor leakage, board contamination and the bias current of the circuit reading the node start to rival the charging current.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. K. Alexander, M. N. O. Sadiku, <em>Fundamentals of Electric Circuits</em>, 6th ed., McGraw-Hill, 2017, ch. 7 (first-order circuits: natural and step response of RC circuits).</li>
<li>P. Horowitz, W. Hill, <em>The Art of Electronics</em>, 3rd ed., Cambridge University Press, 2015, §1.4 (RC circuits: V and I versus time) and §1.7 (RC filters).</li>
<li>J. W. Nilsson, S. A. Riedel, <em>Electric Circuits</em>, 10th ed., Pearson, 2015, ch. 7 (response of first-order RL and RC circuits).</li>
<li>IEC 60063:2015, <em>Preferred number series for resistors and capacitors</em> (E-series).</li>
</ul>`,
    },
  ],
};
