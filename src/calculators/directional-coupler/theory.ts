import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Directional couplers — how this calculator works',
    lead:
      'A directional coupler taps a set fraction of the power travelling one way along a line and sends it to a separate port, while the wave travelling the other way is (ideally) not coupled at all. This page designs the two printed forms: the quarter-wave coupled-line coupler, for loose coupling, and the branch-line hybrid, for tight coupling. It finds the trace width and gap on your substrate, then solves the exact even/odd-mode response, including the directivity that microstrip loses because its two modes travel at different speeds.',
  },
  sections: [
    {
      title: 'Coupled-line coupler',
      html: `<p>Two parallel lines a quarter wavelength long couple through their two normal modes: the even mode (both lines at the same voltage) with impedance $Z_{0e}$ and the odd mode (opposite voltages) with $Z_{0o}$. For a voltage coupling $c = 10^{-C/20}$ and port impedance $Z_0$ (Pozar §7.6)</p>
$$Z_{0e} = Z_0\\sqrt{\\frac{1+c}{1-c}},\\qquad Z_{0o} = Z_0\\sqrt{\\frac{1-c}{1+c}},\\qquad Z_{0e}Z_{0o} = Z_0^2$$
<p>A 20 dB, 50 Ω coupler needs $Z_{0e} = 55.28$ Ω and $Z_{0o} = 45.23$ Ω (Pozar example 7.7). The coupled port is at the same end as the input (a backward-wave coupler); the through port is the far end of the driven line and the isolated port the far end of the other. The coupling is largest when the lines are $\\lambda/4$ long and repeats every half wavelength; within about ±1 dB it holds over roughly 60 % of $f_0$.</p>`,
    },
    {
      title: 'Exact response and directivity',
      html: `<p>Because the coupler is symmetric, any excitation splits into an even and an odd half. Each half is a single line, $Z_m$ and $\\theta_m = \\beta_m\\ell$, between two $Z_0$ terminations, with</p>
$$\\Gamma_m = \\frac{j\\sin\\theta_m\\,(Z_m/Z_0 - Z_0/Z_m)}{2\\cos\\theta_m + j\\sin\\theta_m\\,(Z_m/Z_0 + Z_0/Z_m)},\\qquad T_m = \\frac{2}{2\\cos\\theta_m + j\\sin\\theta_m\\,(Z_m/Z_0 + Z_0/Z_m)}$$
<p>and the four ports are $S_{11} = (\\Gamma_e+\\Gamma_o)/2$, coupled $S_{31} = (\\Gamma_e-\\Gamma_o)/2$, through $S_{21} = (T_e+T_o)/2$ and isolated $S_{41} = (T_e-T_o)/2$. In stripline, a homogeneous medium, $\\theta_e = \\theta_o$ and $S_{41} = 0$ at every frequency. In microstrip the odd mode has more of its field in air, so $\\varepsilon_{eff,o} < \\varepsilon_{eff,e}$ and the odd mode runs ahead: $T_e \\ne T_o$ and some power leaks to the isolated port. The directivity $D = |S_{31}|/|S_{41}|$ of a loosely coupled microstrip coupler is often only 5–15 dB, which this page predicts from the two modes’ $\\varepsilon_{eff}$. The line length is a quarter wave for the mean phase constant, $\\ell = c_0/(2f_0(\\sqrt{\\varepsilon_{eff,e}}+\\sqrt{\\varepsilon_{eff,o}}))$.</p>
<p>Common remedies, not modelled here: a dielectric overlay or solder mask (which slows the odd mode), stripline, wiggly (saw-tooth) edges, or lumped capacitors across the line ends.</p>`,
    },
    {
      title: 'Width and gap',
      html: `<p>The page finds the width $W$ and gap $S$ whose even and odd impedances equal the targets. It uses the forward models of the coupled-line pages: Kirschning & Jansen’s coupled-microstrip equations with Jansen’s thickness correction, or Cohn’s coupled stripline. An inner Brent search finds the width that gives $\\sqrt{Z_{0e}Z_{0o}} = Z_0$ at a given gap, and an outer search finds the gap that gives the coupling. Solving for $C$ instead analyses your own width and gap. Couplings tighter than about 8–10 dB need gaps below what PCB processes etch reliably (about 75–100 µm); the page warns, and suggests the branch-line hybrid or a Lange or broadside coupler.</p>`,
    },
    {
      title: 'Branch-line hybrid',
      html: `<p>Four quarter-wave lines form a square: two series arms $Z_a$ along the through path and two shunt arms $Z_b$ across it. For the equal-split (3 dB) hybrid $Z_a = Z_0/\\sqrt{2}$ and $Z_b = Z_0$ (Pozar §7.5); the through and coupled outputs are equal and 90° apart, and port 4 is isolated. For a general coupling $c$ the even/odd analysis gives</p>
$$Z_a = Z_0\\sqrt{1-c^2},\\qquad Z_b = \\frac{Z_a}{c},\\qquad \\left(\\frac{Z_0}{Z_a}\\right)^2 - \\left(\\frac{Z_0}{Z_b}\\right)^2 = 1$$
<p>which this page derives and confirms by solving the network: at $f_0$ the input is matched, port 4 is isolated, $|S_{21}| = \\sqrt{1-c^2}$ and $|S_{31}| = c$. Loose couplings need very high shunt impedances (10 dB: $Z_b \\approx 150$ Ω), so the branch-line is used from 3 to about 10 dB. Its band is narrow: about 10 % for 20 dB return loss and isolation. Each arm is a quarter wave at its own $\\varepsilon_{eff}$, so the wide series arms are a little shorter than the shunt arms in microstrip.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>The bends that lead the coupled lines out to the ports add a little coupling and capacitance at the ends; keep them short and at 45° or larger.</li><li>Losses (a few tenths of a dB on FR-4) are not modelled.</li><li>The T-junctions at the corners of a branch-line hybrid shift its centre frequency down a few per cent; designers shorten the arms slightly or check the layout in a field solver.</li><li>Termination of the isolated port: its load’s match sets the real-world directivity as much as the coupler does.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §7.5 (branch-line), §7.6 (coupled-line couplers, example 7.7).</li>
<li>J. Reed, G. J. Wheeler, “A Method of Analysis of Symmetrical Four-Port Networks”, <em>IRE Trans. Microwave Theory Tech.</em>, vol. 4, no. 4, pp. 246–252, Oct. 1956.</li>
<li>M. Kirschning, R. H. Jansen, “Accurate Wide-Range Design Equations for the Frequency-Dependent Characteristic of Parallel Coupled Microstrip Lines”, <em>IEEE Trans. Microwave Theory Tech.</em>, vol. 32, no. 1, pp. 83–90, Jan. 1984.</li>
<li>S. B. Cohn, “Shielded Coupled-Strip Transmission Line”, <em>IRE Trans. Microwave Theory Tech.</em>, vol. 3, no. 5, pp. 29–38, Oct. 1955.</li>
</ul>`,
    },
  ],
};
