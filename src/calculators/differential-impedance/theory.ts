import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Differential pair impedance — how this calculator works',
    lead:
      'A differential pair is two equal traces driven with opposite signals. This page gives its differential and common-mode impedance for five PCB topologies — edge-coupled on an outer layer (bare or buried under a cover), edge-coupled between two planes (centred or off-centre) and broadside-coupled — from published quasi-static even/odd-mode formulas, and solves for the width, the gap or a dielectric height that gives a target Zdiff.',
  },
  sections: [
    {
      title: 'Even and odd modes',
      html: `<p>Two coupled, equal traces over a common reference carry two independent modes. In the <b>odd mode</b> the traces carry equal and opposite voltages: a plane of zero potential runs half-way between them, and each trace sees its own capacitance to the planes plus twice its capacitance to the partner. In the <b>even mode</b> both traces carry the same voltage: no field crosses the mid-line, which acts as a magnetic wall. Each mode has its own impedance, $Z_{0o}$ and $Z_{0e}$ (per trace, to the reference), and its own effective permittivity. A differential signal is the odd mode and a common-mode signal the even mode, so</p>
$$Z_{diff} = 2\\,Z_{0o},\\qquad Z_{cm} = \\frac{Z_{0e}}{2},\\qquad k = \\frac{Z_{0e} - Z_{0o}}{Z_{0e} + Z_{0o}}.$$
<p>$Z_{cm}$ is the impedance of both traces in parallel against the reference. $k$ is the coupling coefficient (the voltage coupled backward by a quarter-wave section, $20\\log_{10}k$ in dB), and $\\sqrt{Z_{0e}Z_{0o}}$ is the impedance a coupled-line coupler is matched to. Every impedance here comes from per-unit-length capacitances: with $C$ the capacitance of one trace in the mode and $C_{air}$ the same with every dielectric replaced by air,</p>
$$Z = \\frac{1}{c\\,\\sqrt{C\\,C_{air}}},\\qquad \\varepsilon_{eff} = \\frac{C}{C_{air}}.$$
<p>Between two planes the dielectric is uniform, so both modes have $\\varepsilon_{eff} = \\varepsilon_r$ and travel at the same speed. On an outer layer part of the field is in the air; the odd mode keeps more of it in the air, travels faster than the even mode, and the difference causes far-end crosstalk and mode conversion.</p>`,
    },
    {
      title: 'Edge-coupled microstrip, bare and buried',
      html: `<p><b>Zero thickness.</b> Kirschning and Jansen (1984) give closed-form fits for the static even- and odd-mode $\\varepsilon_{eff}$ and impedances, built on the Hammerstad–Jensen single line ($u = W/H$, $g = S/H$). They state 0.6 % for $0.1 \\le u, g \\le 10$ and $1 \\le \\varepsilon_r \\le 18$. The page accepts $0.02 \\le u \\le 12$ and $0.02 \\le g \\le 50$ and warns outside the fitted range; above $u \\approx 15$ the fit no longer makes $Z_{diff}$ rise steadily with the gap.</p>
<p><b>Copper thickness</b> is added to the mode capacitances rather than as an extra strip width. Each mode gains a share $j$ of the thickness increment that Hammerstad and Jensen give for a single line, in $C$ and in $C_{air}$:</p>
$$\\Delta C_{e,o} = j\\,[C_1(T) - C_1(0)],\\qquad j = 1 - \\tfrac12\\exp\\left(-0.69\\,\\frac{\\Delta u_r}{\\Delta t}\\right),\\qquad \\Delta t = \\frac{2T}{S\\,\\varepsilon_r},$$
<p>where $\\Delta u_r$ is the single line’s dielectric width increment and $\\Delta t$ (Jansen 1978) is the facing side wall written as a width: when the partner is close, about half of the increment remains (the outer edge). In the odd mode the two facing side walls form a parallel-plate capacitor across the gap; with the mid-line at zero potential each trace gets</p>
$$\\Delta C_{o} = \\frac{2\\,\\varepsilon\\,T}{S}\\quad\\text{(Cohn 1955)},$$
<p>added to both $C$ and $C_{air}$, with $\\varepsilon$ the permittivity of whatever fills the gap: air for a bare pair, the cover for a buried one. Against 2-D field solutions this capacitance form reads Zdiff within −1…+2 % for 1 oz copper on thin dielectrics; the same increments fed back as extra widths err by up to +5 %.</p>
<p><b>Cover.</b> A buried pair sits under prepreg, solder mask or a coating of depth $H_c$ above the copper top; the cover between the traces is already the side-wall term above, so the burial counts only the depth over the copper. Part of each mode’s field that a bare pair has in the air now runs in the cover. With $q$ the substrate filling factor of the bare mode ($\\varepsilon_{eff} = 1 + q(\\varepsilon_r - 1)$), the page fills a share $F$ of the rest with the cover:</p>
$$\\varepsilon_{eff}' = 1 + q(\\varepsilon_r - 1) + (1 - q)\\,F\\,(\\varepsilon_{rc} - 1),\\qquad F = 1 - e^{-2H_c/H}.$$
<p>With the cover the same material as the substrate this is the embedded-microstrip interpolation $\\varepsilon_{eff}' = \\varepsilon_{eff}e^{-2d/H} + \\varepsilon_r(1 - e^{-2d/H})$ (cover depth $d$) attributed to Wadell (§3.5.4; not checked against the book). The air capacitance does not change, so $Z' = Z\\sqrt{\\varepsilon_{eff}/\\varepsilon_{eff}'}$. A cover of zero depth and $\\varepsilon_{rc} = 1$ is exactly the bare pair; zero depth with a real cover fills only the gap between the traces, up to the copper top.</p>`,
    },
    {
      title: 'Edge-coupled stripline',
      html: `<p><b>Centred.</b> For zero-thickness traces half-way between planes $b$ apart, Cohn (1955) found the mode impedances exactly by conformal mapping:</p>
$$Z_{0e,o} = \\frac{\\eta_0}{4\\sqrt{\\varepsilon_r}}\\,\\frac{K(k_{e,o}')}{K(k_{e,o})},\\qquad k_e = \\tanh\\frac{\\pi W}{2b}\\tanh\\frac{\\pi (W+S)}{2b},\\qquad k_o = \\tanh\\frac{\\pi W}{2b}\\coth\\frac{\\pi (W+S)}{2b}.$$
<p>$K$ is the complete elliptic integral, evaluated exactly with the arithmetic–geometric mean; $k'$ is computed from closed forms of $1 - k$ so wide traces keep their precision. For thick copper Cohn adds the change of a single thick strip, scaled by the ratio of fringing capacitances $C_f'(T)/C_f'(0)$ (Cohn 1954):</p>
$$\\frac{1}{Z_{0e}} = \\frac{1}{Z_0(T)} - \\frac{C_f'(T)}{C_f'(0)}\\left(\\frac{1}{Z_0(0)} - \\frac{1}{Z_{0e}(0)}\\right),\\qquad \\frac{1}{Z_{0o}} = \\frac{1}{Z_0(T)} + \\frac{C_f'(T)}{C_f'(0)}\\left(\\frac{1}{Z_{0o}(0)} - \\frac{1}{Z_0(0)}\\right)\\quad (S \\ge 5T),$$
$$\\frac{1}{Z_{0o}} = \\frac{1}{Z_{0o}(0)} + \\frac{1}{Z_0(T)} - \\frac{1}{Z_0(0)} - \\frac{2}{\\eta}\\left(\\frac{C_f'(T)}{\\varepsilon} - \\frac{C_f'(0)}{\\varepsilon}\\right) + \\frac{2T}{\\eta S}\\quad (S < 5T),$$
<p>with $\\eta = \\eta_0/\\sqrt{\\varepsilon_r}$, $Z_0(T)$ Wheeler’s (1978) thick stripline and</p>
$$\\frac{C_f'(T)}{\\varepsilon} = \\frac{1}{\\pi}\\left[\\frac{2}{1 - x}\\ln\\left(\\frac{1}{1-x} + 1\\right) - \\left(\\frac{1}{1-x} - 1\\right)\\ln\\left(\\frac{1}{(1-x)^2} - 1\\right)\\right],\\qquad x = \\frac{T}{b}.$$
<p>Everything is written in normalised capacitances, so the formulas hold for any $\\varepsilon_r$. At $T = 0$ they reduce exactly to the zero-thickness result. The close-gap odd-mode form (traces with facing side walls) and the wide-gap form do not join, so $Z_{diff}$ steps by a few per cent at $S = 5T$; a solved gap whose target falls inside the step is set to $5T$ with a warning.</p>
<p><b>Off-centre.</b> No closed form is published for an edge-coupled pair nearer one plane. The page first finds the single trace’s impedance between its two planes (the odd mode of a broadside pair with its mirror plane at the nearer distance, below), then the plane spacing $b_{eq}$ at which a centred trace has the same impedance, and evaluates Cohn’s pair at $b_{eq}$. This is exact for a centred pair and for $S \\to \\infty$, and impedances rise as either plane moves away. A plain image method (each half of the field taken from a centred line) reads up to +10 % high in $Z_{0e}$ and is not used.</p>`,
    },
    {
      title: 'Broadside-coupled stripline',
      html: `<p>For two zero-thickness strips stacked a gap $s = S/b$ apart, centred between planes $b$ apart ($w = W/b$), Cohn (1960) gives, in terms of a parameter $k$:</p>
$$Z_{0e} = \\frac{\\eta_0}{2\\sqrt{\\varepsilon_r}}\\,\\frac{K(k')}{K(k)},\\qquad Z_{0o} = \\frac{\\pi\\eta_0}{4\\sqrt{\\varepsilon_r}}\\,\\frac{s}{\\tanh^{-1}k},\\qquad w = \\frac{2}{\\pi}\\left[\\tanh^{-1}R - s\\tanh^{-1}\\frac{R}{k}\\right],\\qquad R = \\sqrt{\\frac{k - s}{1/k - s}}.$$
<p>Rogers design note 3.2.1 prints these with $\\eta_0$ rounded (188.3 and 296.1 Ω); the page uses $\\eta_0 = 376.73$ Ω and finds $k = \\tanh\\theta$ by Brent’s method on $w(\\theta)$, written with logarithms so wide strips keep their precision. It reproduces all nine rows of the note’s table.</p>
<p>Cohn’s formulas assume the strips are wide enough that their edges do not interact; for narrow strips both modes read low. For the odd mode the page also evaluates the exact thin-wire limit — two line charges between grounded planes, a strip of width $W$ acting as a wire of radius $W/4$:</p>
$$Z_{0o} \\to \\frac{\\eta}{2\\pi}\\left[\\ln\\left(\\frac{8b}{\\pi W}\\sin\\frac{\\pi y_1}{b}\\right) - \\ln\\left|\\frac{\\sin(\\pi(y_1 + y_2)/2b)}{\\sin(\\pi(y_2 - y_1)/2b)}\\right|\\right]$$
<p>and uses whichever is larger: each reads low away from its own limit, so the larger is the closer. The even mode keeps Cohn’s form (the thin-wire even mode reads high once $W$ is comparable with $S$), so $Z_{cm}$ reads low for narrow strips: the page shows the band and warns below $W = S/2$.</p>
<p><b>Copper thickness.</b> The zero-thickness strips sit on the copper’s centre planes (gap $S + T$). Each face that looks at a wall — its plane, and in the odd mode the mirror plane between the strips — adds the change of half a centred thick stripline whose walls are that far from the face (Wheeler 1978): $\\Delta C = \\tfrac12[C(W, T, 2d + T) - C(W, 0, 2d + T)]$. A lateral offset between the two strips (misregistration) is not modelled.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>There is one forward model per topology. To solve for the width, the gap or a height, the page scans the allowed range of that dimension for the target $Z_{diff}$ and polishes the crossing with Brent’s method, so a solved value fed back in returns the target. The range is the field limits intersected with the model’s range: $W/H$ and $S/H$ for microstrip, $W/b$ and $S/b$ from $10^{-4}$ to 100 for stripline, and copper no more than 45 % of the space to any wall it faces. When no value in the range reaches the target, the error names the closest impedance and which other dimension to change; a wider gap can never raise $Z_{diff}$ above twice the single-trace impedance.</p>
<p>Changing the topology keeps the unknown when the new topology has it (width or gap); a height the new topology does not have falls back to analysis.</p>`,
    },
    {
      title: 'Accuracy and practical notes',
      html: `<p>Each result card shows the model’s error band for the geometry, measured by the builder against a 2-D finite-volume field solver (graded mesh, extrapolated to zero cell size, checked against Cohn’s exact stripline to 0.05 %). The bands are listed in the calculator’s notes; outside the measured region the page warns.</p>
<ul>
<li><b>Etch and tolerance.</b> Real traces are trapezoidal and etched 10–20 µm narrower at the top; the copper thickness varies by ±10 %; laminate Dk varies by a few per cent with glass style and resin content. A ±10 % impedance tolerance is normal; ask the fabricator to tune the width on their stack-up.</li>
<li><b>Solder mask</b> over a surface pair lowers $Z_{diff}$ by a few ohms, more than for one trace because mask fills the gap. Model it as an embedded pair with a cover about as thick as the mask; mask is conformal, so this is a first estimate.</li>
<li><b>Dispersion.</b> The impedances are static. On outer layers the mode impedances and $\\varepsilon_{eff}$ drift by a few per cent above a few GHz; the page warns above the first surface-wave onset $f = c/(4h\\sqrt{\\varepsilon_r - 1})$ (Pozar §3.6). Between planes the parallel-plate mode can start at $f = c/(2b\\sqrt{\\varepsilon_r})$; stitch the planes with vias along the pair.</li>
<li><b>Coupling.</b> A tightly coupled pair ($Z_{diff}$ well below $2Z_0$) keeps its impedance when it passes a neighbour and rejects common-mode noise better; a loose pair is easier to match in length but behaves like two single traces.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>M. Kirschning, R. H. Jansen, “Accurate Wide-Range Design Equations for the Frequency-Dependent Characteristic of Parallel Coupled Microstrip Lines,” IEEE Trans. MTT-32(1), pp. 83–90, 1984 (corrections MTT-33, p. 288, 1985).</li>
<li>E. Hammerstad, Ø. Jensen, “Accurate Models for Microstrip Computer-Aided Design,” IEEE MTT-S Int. Microwave Symp. Digest, 1980, pp. 407–409.</li>
<li>R. H. Jansen, “High-Speed Computation of Single and Coupled Microstrip Parameters Including Dispersion, High-Order Modes, Loss and Finite Strip Thickness,” IEEE Trans. MTT-26(2), pp. 75–82, 1978.</li>
<li>S. B. Cohn, “Characteristic Impedance of the Shielded-Strip Transmission Line,” IRE Trans. MTT-2, pp. 52–57, 1954.</li>
<li>S. B. Cohn, “Shielded Coupled-Strip Transmission Line,” IRE Trans. MTT-3(5), pp. 29–38, 1955.</li>
<li>S. B. Cohn, “Characteristic Impedances of Broadside-Coupled Strip Transmission Lines,” IRE Trans. MTT-8(6), pp. 633–637, 1960.</li>
<li>Rogers Corporation, Design Note 3.2.1, “Design Equations for Broadside and Edgewise Stripline Couplers,” 2003.</li>
<li>H. A. Wheeler, “Transmission-Line Properties of a Strip Line Between Parallel Planes,” IEEE Trans. MTT-26(11), pp. 866–876, 1978.</li>
<li>B. C. Wadell, <i>Transmission Line Design Handbook</i>, Artech House, 1991, §3.5.4 (embedded microstrip).</li>
<li>W. R. Smythe, <i>Static and Dynamic Electricity</i>, 3rd ed., McGraw-Hill, 1968 (line charge between parallel planes).</li>
<li>D. M. Pozar, <i>Microwave Engineering</i>, 4th ed., Wiley, 2012, §3.6 (surface waves), §7.6 (coupled lines).</li>
</ul>`,
    },
  ],
};
