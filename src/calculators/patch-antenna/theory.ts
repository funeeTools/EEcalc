import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Rectangular patch antennas — how this calculator works',
    lead:
      'A rectangular patch is a sheet of copper on a grounded substrate, about half a guided wavelength long. It radiates from the fringing fields at its two open ends, which act like two slots of width W spaced by the patch length. This page sizes the patch with the transmission-line model of Balanis (ch. 14), finds the edge resistance from the two slot conductances and the feed point from the cos² law, and adds the bandwidth, efficiency and directivity from the Jackson–Alexopoulos CAD formulas, which account for substrate loss and surface waves.',
  },
  sections: [
    {
      title: 'Width, effective permittivity and length',
      html: `<p>For an efficient radiator the width is chosen as</p>
$$W = \\frac{c}{2f}\\sqrt{\\frac{2}{\\varepsilon_r + 1}}$$
<p>Part of the field under the patch runs in air, so the wave sees an effective permittivity (valid for $W/h > 1$)</p>
$$\\varepsilon_{reff} = \\frac{\\varepsilon_r + 1}{2} + \\frac{\\varepsilon_r - 1}{2}\\left(1 + 12\\frac{h}{W}\\right)^{-1/2}$$
<p>The fringing field makes each radiating edge look longer by (Hammerstad)</p>
$$\\frac{\\Delta L}{h} = 0.412\\,\\frac{(\\varepsilon_{reff} + 0.3)(W/h + 0.264)}{(\\varepsilon_{reff} - 0.258)(W/h + 0.8)}$$
<p>and the dominant TM₀₁₀ mode resonates when the effective length is half a guided wavelength:</p>
$$L = \\frac{c}{2f\\sqrt{\\varepsilon_{reff}}} - 2\\Delta L,\\qquad f_r = \\frac{c}{2(L + 2\\Delta L)\\sqrt{\\varepsilon_{reff}}}$$
<p>Because $\\varepsilon_{reff}$ and $\\Delta L$ depend only on $W$, $h$ and $\\varepsilon_r$, the two forms are exact inverses: solving for $L$ and feeding it back gives the same frequency.</p>`,
    },
    {
      title: 'Edge resistance and the feed point',
      html: `<p>Each radiating edge is a slot of width $W$ with conductance</p>
$$G_1 = \\frac{I_1}{\\pi\\eta_0},\\qquad I_1 = \\int_0^{\\pi}\\left[\\frac{\\sin\\left(\\frac{k_0W}{2}\\cos\\theta\\right)}{\\cos\\theta}\\right]^2\\sin^3\\theta\\,d\\theta = -2 + \\cos X + X\\,\\mathrm{Si}(X) + \\frac{\\sin X}{X}$$
<p>with $X = k_0W$. The two slots also couple; their mutual conductance is</p>
$$G_{12} = \\frac{1}{\\pi\\eta_0}\\int_0^{\\pi}\\left[\\frac{\\sin\\left(\\frac{k_0W}{2}\\cos\\theta\\right)}{\\cos\\theta}\\right]^2 J_0(k_0L\\sin\\theta)\\sin^3\\theta\\,d\\theta$$
<p>(evaluated by Simpson’s rule). Balanis writes $1/(120\\pi^2)$ for $1/(\\pi\\eta_0)$; this page uses $\\eta_0 = 376.73\\ \\Omega$. With the odd (antisymmetric) voltage distribution of the dominant TM₀₁₀ mode the mutual term adds, and the lossless edge resistance is $R_{edge,0} = 1/[2(G_1 + G_{12})]$, typically 150–350 Ω. This ignores dielectric and copper loss, which act in parallel with the radiation, so the page designs the feed with the cavity-model edge resistance of the next section, which includes them (on 1.6 mm FR-4 at 2.45 GHz: 130 Ω instead of 321 Ω). Under the patch the voltage falls as $\\cos(\\pi y/L)$ away from the edge, so a coaxial probe a distance $y_0$ inside sees</p>
$$R_{in}(y_0) = R_{edge}\\cos^2\\!\\left(\\frac{\\pi y_0}{L}\\right)\\quad\\text{(probe)},\\qquad R_{in}(y_0) \\approx R_{edge}\\cos^4\\!\\left(\\frac{\\pi y_0}{L}\\right)\\quad\\text{(inset)}$$
<p>The inset notch cuts into the patch current, so measured and full-wave inset resistances fall faster than the ideal cos² law, close to cos⁴ (Basilio et al.); cos² would put the inset too deep. A target above $R_{edge}$ cannot be reached by moving the feed. A third option keeps the feed at the edge and matches it with a quarter-wave line of impedance $Z_t = \\sqrt{R_{edge}Z_0}$; its width comes from the Hammerstad–Jensen microstrip formulas and its length is a quarter of the guided wavelength at $f$, with Kirschning–Jansen dispersion. A probe adds the series reactance of the pin through the substrate (Jackson): $X_p = \\frac{\\eta_0}{2\\pi}k_0h\\left[-\\gamma + \\ln\\frac{2}{\\sqrt{\\varepsilon_r}\\,k_0a}\\right]$.</p>`,
    },
    {
      title: 'Bandwidth, efficiency and directivity',
      html: `<p>Jackson and Alexopoulos derived closed forms from an asymptotic solution of the patch on an infinite grounded substrate. With</p>
$$c_1 = 1 - \\frac{1}{\\varepsilon_r} + \\frac{2/5}{\\varepsilon_r^2},\\qquad e_r^{hed} = \\frac{1}{1 + \\frac{3}{4}\\pi k_0h\\,\\frac{1}{c_1}\\left(1 - \\frac{1}{\\varepsilon_r}\\right)^3}$$
<p>and a pattern factor $p \\approx 1 - 0.0166(k_0W)^2 - 0.0183(k_0L)^2 + \\dots$ (full series on the page), the patch’s $Q$ and SWR ≤ 2 bandwidth are</p>
$$\\frac{1}{Q} = \\tan\\delta + \\frac{R_s}{\\pi\\eta_0}\\frac{\\lambda_0}{h} + \\frac{16}{3}\\frac{pc_1}{\\varepsilon_r}\\frac{h}{\\lambda_0}\\frac{W}{L}\\frac{1}{e_r^{hed}},\\qquad BW = \\frac{1}{\\sqrt2\\,Q}$$
<p>The first two terms are dielectric and copper loss ($R_s = \\sqrt{\\omega\\mu_0/2\\sigma}$, copper), the last is radiation plus surface waves. The radiation efficiency is the radiated share of that, and the directivity is $D = \\frac{3}{pc_1}\\frac{\\varepsilon_r}{\\varepsilon_r + \\tan^2(k_1h)}\\,\\mathrm{tanc}^2(k_1h)$, about $3/(pc_1)$ for thin substrates. The same formulas give the cavity-model edge resistance $R_{edge} = \\frac{4}{\\pi}\\eta_0\\frac{L}{W}\\frac{h}{\\lambda_0}\\,Q$ used for the feed design; it is 20–30 % below the lossless slot value on low-loss laminates and far lower on a lossy or very thin substrate.</p>
<p>The slot model gives a second directivity: one slot has $D_0 = (k_0W)^2/I_1$, and the pair spaced $L_e = L + 2\\Delta L$ has $D_2 = 2D_0/(1 + g_{12})$ with $g_{12}$ the mutual integral (with $J_0(k_0L_e\\sin\\theta)$) over $I_1$. It ignores the substrate; for the examples on this page it is within about 0.5 dB of the CAD value.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Click ◎ on <strong>W</strong> to design both dimensions for a frequency (W from the efficient-radiator rule, L for resonance), ◎ on <strong>L</strong> to keep your own width and solve the length, or ◎ on <strong>f</strong> to find where a given patch resonates. Independently, ◎ on the feed position gives the inset depth or probe position for a target input resistance, and ◎ on the input resistance gives the resistance at a position you enter. A target above the edge resistance has no solution.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Validity.</strong> The formulas assume a thin substrate (about 0.003 to 0.05 λ₀) and W/h > 1. Thicker substrates widen the bandwidth but excite surface waves and make probe feeds very inductive.</li>
<li><strong>Prototype and trim.</strong> Expect the resonance within a few percent: the laminate’s Dk tolerance (±0.05 on RO4000) alone moves it by about 0.7 %. Copper thickness, solder mask, the finite ground plane and the connector also shift it.</li>
<li><strong>FR-4 is lossy.</strong> With tan δ ≈ 0.02 a 1.6 mm FR-4 patch at 2.4 GHz is only about 40 % efficient; much of its “bandwidth” is loss. Use a low-loss laminate for gain.</li>
<li><strong>Inset notch.</strong> The cos⁴ law is an empirical fit to measured and simulated insets; the notch also lowers the resonance slightly. The notch gap is not modelled (a gap about the feed-line width is common). Trim on a prototype.</li>
<li><strong>Thick probe.</strong> The probe-reactance formula needs √εr·k₀a below about 1.12; beyond that it is not valid and the page warns.</li>
<li><strong>Keep W &lt; 2L</strong> so the second mode across the width stays above the operating frequency.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 3rd/4th ed., Wiley, ch. 14 (rectangular patch: transmission-line model, slot conductances, inset feed, directivity).</li>
<li>D. R. Jackson and N. G. Alexopoulos, “Simple approximate formulas for input resistance, bandwidth, and efficiency of a resonant rectangular patch,” <em>IEEE Trans. Antennas Propag.</em>, 39(3), pp. 407–410, 1991; formulas as given in D. R. Jackson, “Overview of Microstrip Antennas,” University of Houston lecture notes.</li>
<li>L. I. Basilio, M. A. Khayat, J. T. Williams and S. A. Long, “The dependence of the input impedance on feed position of probe and microstrip line-fed patch antennas,” <em>IEEE Trans. Antennas Propag.</em>, 49(1), 2001 (cos⁴ inset law).</li>
<li>E. O. Hammerstad, “Equations for microstrip circuit design,” Proc. 5th European Microwave Conf., 1975 (fringing extension).</li>
<li>E. Hammerstad and Ø. Jensen, “Accurate models for microstrip computer-aided design,” IEEE MTT-S Digest, 1980; M. Kirschning and R. H. Jansen, Electronics Letters 18(6), 1982 (feed and transformer lines).</li>
<li>Rogers Corporation data sheets: RO4000 series (RO4003C, RO4350B) and RT/duroid 5870/5880 (Dk and dissipation factor of the presets).</li>
</ul>`,
    },
  ],
};
