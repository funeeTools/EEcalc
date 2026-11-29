import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Digital filter order — how this calculator works',
    lead:
      'A filter specification — passband edge, stopband edge, passband ripple and stopband attenuation — fixes how long an FIR filter or how many poles an IIR filter must have. This page estimates the order of six designs at once: an FIR filter by the Kaiser window and by an equiripple (Parks–McClellan) design, and Butterworth, Chebyshev I and II and elliptic IIR filters through the bilinear transform. It also gives the multiplies per output sample, and solves for the attenuation or the transition band a chosen order reaches.',
  },
  sections: [
    {
      title: 'Specification and tolerances',
      html: `<p>The transition band runs from $f_p$ to $f_{stop}$; its width relative to the sample rate, $\\Delta f/f_s$, matters most for FIR filters. Ripple is expressed two ways. For FIR filters the passband gain stays within $1 \\pm \\delta_p$, with peak-to-peak ripple $R_p = 20\\log_{10}[(1+\\delta_p)/(1-\\delta_p)]$, and the stopband gain stays below $\\delta_s = 10^{-A_s/20}$. For IIR filters the passband gain stays between 1 and $10^{-R_p/20}$.</p>`,
    },
    {
      title: 'FIR: Kaiser window and equiripple estimates',
      html: `<p>A Kaiser-window design has the same ripple $\\delta = \\min(\\delta_p, \\delta_s)$ in both bands. With $A = -20\\log_{10}\\delta$ and $\\Delta\\omega = 2\\pi\\Delta f/f_s$, Kaiser’s empirical formulas give the order and shape parameter (Oppenheim &amp; Schafer §7.5.3):</p>
$$N = \\frac{A - 8}{2.285\\,\\Delta\\omega},\\qquad \\beta = \\begin{cases}0.1102(A-8.7) & A > 50\\\\ 0.5842(A-21)^{0.4} + 0.07886(A-21) & 21 \\le A \\le 50\\\\ 0 & A < 21\\end{cases}$$
<p>An optimal equiripple design lets the two bands have different ripples and needs fewer taps; Kaiser’s estimate of its order is (O&amp;S §7.7)</p>
$$N \\approx \\frac{-10\\log_{10}(\\delta_p\\delta_s) - 13}{2.324\\,\\Delta\\omega}$$
<p>It is usually within a tap or two of what the Parks–McClellan algorithm needs. harris’s rule of thumb, taps $\\approx A_s/(22\\,\\Delta f/f_s)$, is shown as a quick cross-check. A linear-phase FIR filter of order $N$ has $N + 1$ taps; folding its symmetric coefficients halves the multiplies.</p>`,
    },
    {
      title: 'IIR: Butterworth, Chebyshev and elliptic',
      html: `<p>IIR filters are designed as an analog prototype and mapped with the bilinear transform. The band edges are pre-warped, $\\Omega = \\tan(\\pi f/f_s)$, so they land exactly where specified. Two numbers then fix the order (Orfanidis; Parks &amp; Burrus): the selectivity $k = \\Omega_p/\\Omega_s$ (low-pass; $\\Omega_s/\\Omega_p$ for high-pass) and the discrimination $k_1 = \\sqrt{(10^{R_p/10}-1)/(10^{A_s/10}-1)}$:</p>
$$N_{Butterworth} = \\frac{\\ln(1/k_1)}{\\ln(1/k)},\\qquad N_{Chebyshev} = \\frac{\\operatorname{acosh}(1/k_1)}{\\operatorname{acosh}(1/k)},\\qquad N_{elliptic} = \\frac{K(k)\\,K'(k_1)}{K'(k)\\,K(k_1)}$$
<p>$K$ is the complete elliptic integral of the first kind and $K'(k) = K(\\sqrt{1-k^2})$; the page computes it with the arithmetic-geometric mean, $K = \\pi/(2\\,\\mathrm{AGM}(1, k'))$. Chebyshev I (ripple in the passband) and II (ripple in the stopband) need the same order. The elliptic filter, with ripple in both bands, always needs the fewest poles; Butterworth, flat in both, the most.</p>
<p>The graph draws each design at its whole order: Butterworth and Chebyshev I meet the passband edge exactly and beat the stopband spec, Chebyshev II meets the stopband edge exactly, and the elliptic design keeps $R_p$ and $A_s$ and moves its stopband edge a little closer (its selectivity is refitted to the whole order). The elliptic response uses the elliptic rational function evaluated with real Jacobi functions; the Kaiser FIR response comes from its actual windowed-sinc coefficients.</p>`,
    },
    {
      title: 'Cost per sample',
      html: `<p>An FIR filter of order $N$ in direct form needs $N + 1$ multiplies per output sample, or $\\lceil (N+1)/2\\rceil$ when its symmetric taps are folded. An IIR filter built as second-order sections needs 5 multiplies per biquad (and 3 for a first-order section when $N$ is odd). IIR filters are far cheaper for the same magnitude response but have non-linear phase; FIR filters have exactly linear phase and are unconditionally stable.</p>`,
    },
    {
      title: 'Solving on this page',
      html: `<p>The analysis gives the order of every design, with the one chosen under Design written into the Order box. Click ◎ on the stopband attenuation or the stopband edge, type an order, and the page finds the attenuation, or the closest stopband edge, that order reaches for the chosen design — by bisection on the same order formulas, so analysing the result gives the order back. Changing the design type returns to the analysis, because an order means something different for each type.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Estimates, not designs.</strong> The FIR formulas are empirical fits, good to a few per cent for normal specifications and less reliable for very narrow or very wide transition bands; check the final design’s response.</li>
<li><strong>High-order IIR filters</strong> must be built as cascaded biquads; a single high-order polynomial is ruined by coefficient rounding.</li>
<li><strong>Narrow transitions</strong> at a high sample rate make FIR filters very long: decimate in stages (multirate design) so each stage’s transition is a larger fraction of its rate.</li>
<li>For analog LC filters see the <a href="#/signal/filter-designer">Filter Designer</a>; for the anti-alias filter in front of an ADC see <a href="#/signal/sampling-nyquist">Sampling / Nyquist</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. V. Oppenheim and R. W. Schafer, <em>Discrete-Time Signal Processing</em>, 3rd ed., Pearson, 2010 — §7.2 (bilinear transform, Butterworth example), §7.5.3 (Kaiser window method), §7.7 (Parks–McClellan, Kaiser’s order estimate).</li>
<li>J. F. Kaiser, “Nonrecursive digital filter design using the I₀-sinh window function,” <em>Proc. IEEE Int. Symp. Circuits and Systems</em>, 1974.</li>
<li>S. J. Orfanidis, “Lecture Notes on Elliptic Filter Design,” Rutgers University, 2006.</li>
<li>T. W. Parks and C. S. Burrus, <em>Digital Filter Design</em>, Wiley, 1987.</li>
<li>f. j. harris, <em>Multirate Signal Processing for Communication Systems</em>, Prentice Hall, 2004.</li>
<li>W. H. Press et al., <em>Numerical Recipes</em>, 3rd ed., Cambridge, 2007, §6.12 (elliptic integrals and Jacobi functions).</li>
</ul>`,
    },
  ],
};
