import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Rise time and bandwidth — how this calculator works',
    lead:
      'A system that passes frequencies up to a bandwidth BW cannot make an edge faster than about 0.35/BW. This page converts between the 10–90 % rise time and the −3 dB bandwidth for a chosen response shape, gives the knee frequency of the edge, and follows the edge through a probe and a scope, whose rise times add root-sum-square, to give the measured rise time, its error, the scope bandwidth an allowed error needs, or the true rise time behind a measurement.',
  },
  sections: [
    {
      title: 'One pole: t_r = 0.35 / BW',
      html: `<p>A single-pole low-pass (an RC, a simple amplifier) with $\\tau = 1/(2\\pi\\,BW)$ answers a step with $v(t) = 1 - e^{-t/\\tau}$. It reaches 10 % at $\\tau\\ln(10/9)$ and 90 % at $\\tau\\ln 10$, so</p>
$$t_r = \\tau\\ln 9 = \\frac{\\ln 9}{2\\pi}\\,\\frac{1}{BW} = \\frac{0.3497}{BW}$$
<p>This is the familiar 0.35/BW. A 100 MHz single-pole amplifier has a 3.5 ns rise time.</p>`,
    },
    {
      title: 'Gaussian systems and scopes',
      html: `<p>Many cascaded stages approach a Gaussian response $H(f) = e^{-2\\pi^2\\sigma^2 f^2}$, whose impulse response is a Gaussian pulse of standard deviation $\\sigma$. Its −3 dB point gives $\\sigma = \\sqrt{\\ln 2}/(2\\pi\\,BW)$ and the step response is the normal distribution’s integral, which takes $2 z_{0.9}\\,\\sigma$ to go from 10 % to 90 % ($z_{0.9} = \\Phi^{-1}(0.9) = 1.2816$):</p>
$$t_r = \\frac{z_{0.9}\\sqrt{\\ln 2}}{\\pi}\\,\\frac{1}{BW} = \\frac{0.3396}{BW}$$
<p>A Gaussian response has no overshoot. Oscilloscopes below about 1 GHz roll off roughly like this, so their makers quote $t_r \\approx 0.35/BW$. Faster scopes use a flatter passband with a sharp roll-off, which gives more usable bandwidth but some overshoot; for them the product is about 0.40 to 0.45. These two figures are the scope makers’ conventions, not derivations: when the datasheet gives a rise time, use it (Custom K = $t_r \\times BW$).</p>`,
    },
    {
      title: 'Knee frequency',
      html: `<p>Johnson and Graham define the knee frequency of a digital edge as</p>
$$f_{knee} = \\frac{0.5}{t_r}$$
<p>Most of the edge’s energy lies below $f_{knee}$; a channel that is flat up to $f_{knee}$ passes the edge with little change, and features of the board that behave well below $f_{knee}$ will not disturb it. It is a design rule of thumb, not a filter corner.</p>`,
    },
    {
      title: 'Cascades and measurement error',
      html: `<p>When an edge passes through several stages, their rise times add root-sum-square:</p>
$$t_{meas} = \\sqrt{t_r^2 + t_p^2 + t_s^2 + t_x^2}$$
<p>For Gaussian stages this is exact, because their impulse responses convolve and the variances add. For single-pole or flat stages it is an approximation, good to a few per cent when the stages are similar or one dominates. The measurement error is $\\varepsilon = t_{meas}/t_r - 1$. A scope 3× faster than the edge reads 5.4 % slow; 5× faster, 2.0 % slow.</p>
<p>Turned around, an allowed error gives the scope rise time $t_s = \\sqrt{t_r^2(1+\\varepsilon)^2 - t_r^2 - t_p^2 - t_x^2}$ and the bandwidth $K_s/t_s$. A measured value can be corrected the same way, $t_r = \\sqrt{t_{meas}^2 - t_p^2 - t_s^2 - t_x^2}$, but only when the system is clearly faster than the edge: otherwise the answer is a small difference of large squares and inherits large errors from the scope and probe specifications.</p>`,
    },
    {
      title: 'Solving on this page',
      html: `<p>The rise time and bandwidth of the edge are one pair: type either and the other follows (◎ chooses which). The measured rise time and the error are normally computed; click ◎ on the measured rise time to type a reading and get the true rise time, or on the error to type an allowed error and get the scope bandwidth. Every answer is a closed-form inverse of the same root-sum-square sum, so a solved value fed back reproduces the input exactly.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Probes count.</strong> A 500 MHz passive probe on a 500 MHz scope gives a system near 350 MHz. The probe’s ground lead adds more: a long lead resonates and rings on fast edges, which no formula here includes.</li>
<li><strong>20–80 % rise times</strong> (common in SerDes specifications) are shorter: 0.22/BW for one pole. Convert to 10–90 % before using this page.</li>
<li><strong>Flat-response scopes</strong> ring on edges near their own rise time; root-sum-square then gives only a rough figure. Keep the scope at least 3× faster than the edge.</li>
<li>For the analog filters themselves see the <a href="#/signal/filter-designer">Filter Designer</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>H. Johnson and M. Graham, <em>High-Speed Digital Design: A Handbook of Black Magic</em>, Prentice Hall, 1993 — §1.1 (knee frequency) and Appendix B (rise time and bandwidth, cascaded rise times).</li>
<li>Keysight Technologies, “Evaluating Oscilloscope Bandwidths for Your Application,” application note 5989-5733EN — Gaussian and maximally flat scope responses.</li>
<li>Tektronix, “ABCs of Probes” and “XYZs of Oscilloscopes” primers — 0.35/BW and root-sum-square of system rise times.</li>
<li>A. V. Oppenheim and A. S. Willsky, <em>Signals and Systems</em>, 2nd ed., Prentice Hall, 1997 — first-order step response.</li>
</ul>`,
    },
  ],
};
