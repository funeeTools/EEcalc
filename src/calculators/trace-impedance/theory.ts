import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Trace impedance — how this calculator works',
    lead:
      'This page gives the characteristic impedance of one PCB trace for the common stack-ups: bare, solder-masked and embedded microstrip on an outer layer, centred, off-centre and dual stripline between two planes, and grounded coplanar waveguide. Each line type has one quasi-static forward model from the literature; the page inverts it numerically to solve for a width, a height, the gap or the permittivity, and it can fit εr to a measured delay or effective permittivity. The same model gives εeff, delay, wavelength and loss.',
  },
  sections: [
    {
      title: 'Bare microstrip',
      html: `<p>With $u = W/H$, Hammerstad and Jensen give the impedance of a zero-thickness strip in air and the static effective permittivity:</p>
$$Z_{01}(u) = \\frac{\\eta_0}{2\\pi}\\ln\\!\\left[\\frac{f(u)}{u} + \\sqrt{1 + \\frac{4}{u^2}}\\right],\\quad f(u) = 6 + (2\\pi - 6)\\,e^{-(30.666/u)^{0.7528}}$$
$$\\varepsilon_e = \\frac{\\varepsilon_r + 1}{2} + \\frac{\\varepsilon_r - 1}{2}\\left(1 + \\frac{10}{u}\\right)^{-a(u)\\,b(\\varepsilon_r)}$$
<p>with $a(u) = 1 + \\tfrac{1}{49}\\ln\\tfrac{u^4 + (u/52)^2}{u^4 + 0.432} + \\tfrac{1}{18.7}\\ln\\!\\left[1 + (u/18.1)^3\\right]$ and $b = 0.564\\,[(\\varepsilon_r - 0.9)/(\\varepsilon_r + 3)]^{0.053}$. Copper of thickness $T$ widens the strip by</p>
$$\\Delta u_1 = \\frac{T/H}{\\pi}\\ln\\!\\left[1 + \\frac{4e}{(T/H)\\coth^2\\sqrt{6.517u}}\\right],\\qquad \\Delta u_r = \\tfrac12\\left[1 + \\mathrm{sech}\\sqrt{\\varepsilon_r - 1}\\right]\\Delta u_1,$$
<p>and then $Z_0 = Z_{01}(u_r)/\\sqrt{\\varepsilon_e(u_r)}$, $\\varepsilon_{eff} = \\varepsilon_e(u_r)\\,[Z_{01}(u_1)/Z_{01}(u_r)]^2$ with $u_1 = u + \\Delta u_1$, $u_r = u + \\Delta u_r$. The authors state $\\varepsilon_e$ within 0.2 % for $\\varepsilon_r \\le 128$ and $0.01 \\le u \\le 100$; the page warns outside that range and when $T/H > 0.2$, where the first-order thickness term is less reliable.</p>
<p><b>Dispersion.</b> At frequency $f$ the field draws into the substrate and $\\varepsilon_{eff}$ rises towards $\\varepsilon_r$. Kirschning and Jansen fit</p>
$$\\varepsilon_{eff}(f) = \\varepsilon_r - \\frac{\\varepsilon_r - \\varepsilon_{eff}}{1 + P(f)},\\qquad P = P_1P_2\\,[(0.1844 + P_3P_4)\\,f_n]^{1.5763},$$
<p>with $f_n = fH$ in GHz·mm and $P_1 \\ldots P_4$ functions of $u$, $\\varepsilon_r$ and $f_n$ from their letter. They state 0.6 % for $0.1 \\le u \\le 100$, $1 \\le \\varepsilon_r \\le 20$ and $H/\\lambda_0 \\le 0.13$. Delay, phase velocity, wavelength and dielectric loss of a bare microstrip use $\\varepsilon_{eff}(f)$; the static value is shown beside it. Other line types are quasi-static on this page.</p>`,
    },
    {
      title: 'Solder mask and embedded microstrip',
      html: `<p>A dielectric layer over the trace replaces part of the air above it. The page keeps the bare-microstrip result and adds the cover’s filling factor $\\Delta q$, the share of the field that moves from air into the cover (Bahl and Stuchly):</p>
$$\\varepsilon_{eff} = \\varepsilon_{eff,bare} + \\Delta q\\,(\\varepsilon_c - 1),\\qquad Z_0 = Z_{0,bare}\\sqrt{\\varepsilon_{eff,bare}/\\varepsilon_{eff}}.$$
<p>$\\Delta q = q_2(\\bar h) - q_2(1)$, where $q_2$ is the filling factor of the layer between the substrate top and a height $\\bar h H$ above the plane in the conformal-mapping model of Svačina as improved by Wan and Hoorfar, and $\\bar h = 1 + C/H$ for a mask of thickness $C$, $\\bar h = 1 + (T + H_c)/H$ for a cover $H_c$ above the trace. For a wide strip ($W \\ge H$)</p>
$$q_2 = 1 - q_1 - \\frac{1 - v}{2w_e}\\ln\\!\\left[\\frac{2w_e\\cos(\\pi v/2)}{2\\bar h - 1 + v} + \\sin\\frac{\\pi v}{2}\\right],\\quad w_e = u + \\frac{2}{\\pi}\\ln\\!\\left[17.08\\left(\\frac{u}{2} + 0.92\\right)\\right],\\quad v = \\frac{2}{\\pi}\\arctan\\!\\left[\\frac{2\\pi(\\bar h - 1)}{(\\pi/2) w_e - 2}\\right],$$
<p>with $q_1 = 1 - \\ln(\\pi w_e - 1)/(2w_e)$; the narrow branch ($W < H$) uses $q_1 = \\tfrac12 + 0.9/(\\pi\\ln(8/u))$. The two published branches do not meet exactly at $W = H$: with this form of $v$ they agree within about 1 % for thin masks ($C/H \\le 0.05$) but differ by up to about 15 % in $\\Delta q$ for covers of $C/H$ 0.3–1. The page blends them over $W/H$ = 0.91–1.1; checked over $\\varepsilon_c$ up to 100, $Z_0(W)$ stays monotonic and the width solve has one root (if a solve ever finds several, the page keeps the one nearest the present value and warns). Some transcriptions print $v$ with $\\pi w_e - 4$ in the denominator, half the argument; that form leaves a 30 % gap between the branches for thin masks and weakens the mask effect further, so the page uses the larger one. $\\Delta q$ is capped at $1 - q$ of the bare line, so a thick cover with $\\varepsilon_c = \\varepsilon_r$ ends exactly at $\\varepsilon_{eff} = \\varepsilon_r$.</p>
<p>The mask is treated as a flat layer over the trace plane; its conformal shape over a thick trace is not modelled, and the substrate loss is the only dielectric loss counted. With the weaker form of $v$, an earlier 2-D field-solver check found this kind of model reading high: +0.4…+2.1 % under solder mask (a third to four-fifths of the real mask effect) and +1.1…+2.8 % embedded. The form used here moves both toward the solver but was not re-checked against it, so a fabricator’s stack-up solver remains the final word for a covered line.</p>`,
    },
    {
      title: 'Stripline: centred, off-centre and dual',
      html: `<p>Between two planes the dielectric is uniform, the line is pure TEM and $\\varepsilon_{eff} = \\varepsilon_r$: only the air impedance $Z_{air}$ is needed, $Z_0 = Z_{air}/\\sqrt{\\varepsilon_r}$. For a zero-thickness strip centred between planes $b$ apart, Cohn’s conformal map is exact:</p>
$$Z_0 = \\frac{\\eta_0}{4\\sqrt{\\varepsilon_r}}\\,\\frac{K(k)}{K(k')},\\qquad k = \\mathrm{sech}\\frac{\\pi W}{2b}.$$
<p>The page evaluates $K(k)/K(k')$ with the arithmetic–geometric mean. Copper thickness is taken from Wheeler’s thick-strip formula as a ratio at the same face-to-plane distance $H$, $Z_0(T) = Z_0^{Cohn}(b = 2H)\\cdot Z^{W}(T, 2H + T)/Z^{W}(0, 2H)$, so $T = 0$ stays exact.</p>
<p><b>Off-centre.</b> A strip $H_1$ above one plane and $H_2$ below the other is one strip of Cohn’s broadside-coupled pair in odd mode: the midplane between the pair is an electric wall. With $s = 2H_{near}$ and $b = 2(H_1 + H_2)$,</p>
$$Z_{air} = \\frac{\\eta_0\\pi}{4}\\,\\frac{s/b}{\\operatorname{artanh} k},\\qquad \\frac{W}{b} = \\frac{1}{\\pi}\\left[\\ln\\frac{1 + R}{1 - R} - \\frac{s}{b}\\ln\\frac{1 + R/k}{1 - R/k}\\right],\\quad R = \\sqrt{\\frac{kb/s - 1}{b/(ks) - 1}}.$$
<p>Cohn’s solution treats the two strip edges as independent, which is exact for wide strips and reads low once $W$ approaches $H_{near}$. The page removes that error with the exact centred line at the near height, $Z = Z_{Cohn60}(H_1, H_2)\\cdot Z_{Cohn54}(2H_{near})/Z_{Cohn60}(H_{near}, H_{near})$, and adds the copper as half the thickness increment of a centred line on each side. The result is symmetric in $H_1$ and $H_2$ and equals the centred line at $H_1 = H_2$. Against a 2-D moment-method solution with the exact parallel-plate Green’s function it is within −0.5…+1.8 % for copper up to $T/(2H_{near} + T) = 0.2$ (the high end for traces narrower than $H_{near}$ far off-centre) and reads up to 1.4 % low with copper up to 0.45. The centred line with copper reads 0…1.4 % low over the same range.</p>
<p><b>Dual stripline.</b> Two signal layers share one pair of planes and are routed at right angles, so where one trace is computed the other layer is plain dielectric: layer 1 is an off-centre strip with $H_1$ below and $D + T + H_2$ above, layer 2 one with $H_1 + T + D$ below and $H_2$ above. Each layer has its own width and target. Where the layers do run parallel, the page estimates the broadside coupling at the mean width and mean height, $k_b = (Z_e - Z_o)/(Z_e + Z_o)$. The odd mode is exactly an off-centre strip at $D/2$ from an electric wall, so it uses the model above with copper; the even mode is Cohn’s formula with half a centred-line thickness increment on the plane side. Against the moment-method solution this reads 1–10 % low for $W \\ge D/2$ and up to about 20 % low near $W = D/3$; below $D/3$ it is left out. Above about 5 % route the layers at right angles or design them as a broadside pair.</p>
<p>The copper limit: the thickness correction is checked only while $T/(2H_{near} + T) \\le 0.45$. Beyond that the page refuses and names the minimum dielectric or maximum copper; above 0.2 it warns.</p>`,
    },
    {
      title: 'Grounded coplanar waveguide',
      html: `<p>With ground pours a gap $G$ either side and a plane $H$ below, the conformal map of Ghione and Naldi splits the capacitance into the air above and the substrate below:</p>
$$\\frac{C}{\\varepsilon_0} = 2\\frac{K(k)}{K(k')} + \\frac{2T}{G} + 2\\varepsilon_r\\frac{K(k_3)}{K(k_3')},\\qquad k = \\frac{W}{W + 2G},\\quad k_3 = \\frac{\\tanh(\\pi W/4H)}{\\tanh(\\pi(W + 2G)/4H)}.$$
<p>The middle term is the copper thickness: two parallel-plate capacitances $\\varepsilon_0 T/G$ across the gap walls, in air. With $C_{air}$ the same sum for $\\varepsilon_r = 1$, $\\varepsilon_{eff} = C/C_{air}$ and $Z_0 = \\eta_0/\\sqrt{(C/\\varepsilon_0)(C_{air}/\\varepsilon_0)}$. Against a 2-D field solver it reads +0.1…+2.4 % high for $G \\le H$. The map reads higher still when the gap is wider than the substrate (the line becomes a microstrip) and the wall term is rough when the copper is thicker than the gap; the page warns in both cases. The pours are taken wide and stitched to the plane with vias.</p>`,
    },
    {
      title: 'Wave results and loss',
      html: `<p>Delay per length $t_{pd} = \\sqrt{\\varepsilon_{eff}}/c$, phase velocity $v_p = c/\\sqrt{\\varepsilon_{eff}}$, guided wavelength $\\lambda_g = v_p/f$, and per-unit-length $L' = Z_0\\sqrt{\\varepsilon_{eff}}/c$, $C' = \\sqrt{\\varepsilon_{eff}}/(cZ_0)$. Dielectric loss follows from the substrate filling factor $q = (\\varepsilon_{eff} - 1)/(\\varepsilon_r - 1)$ (Pozar eq. 3.198):</p>
$$\\alpha_d = \\frac{k_0\\,\\varepsilon_r\\,q\\,\\tan\\delta}{2\\sqrt{\\varepsilon_{eff}}}\\ \\text{Np/m}\\quad (q = 1 \\text{ in stripline}).$$
<p>Conductor loss uses Wheeler’s incremental-inductance rule on the page’s own air impedance: every conductor surface is receded by $\\delta n$ and</p>
$$\\alpha_c = \\frac{K_r R_s}{2Z_0\\eta_0}\\,\\frac{\\partial Z_{air}}{\\partial n},\\qquad R_s = \\sqrt{\\pi f\\mu_0/\\sigma},\\qquad K_r = 1 + \\frac{2}{\\pi}\\arctan\\!\\left[1.4\\left(\\frac{\\Delta}{\\delta_s}\\right)^2\\right],$$
<p>the last factor being Hammerstad’s roughness correction for RMS roughness $\\Delta$. The rule needs a real conductor: with $T = 0$ the conductor loss is not defined and is left out, and with copper thinner than about three skin depths it is optimistic.</p>
<p><b>Mode limits.</b> On a substrate over a plane the TE₁ surface wave starts at $f = c/(4H\\sqrt{\\varepsilon_r - 1})$. Between two planes (stripline) or between a pour and its plane (CPWG) the first parallel-plate mode starts at $f = c/(2b\\sqrt{\\varepsilon_r})$; stitching vias well under a quarter wavelength apart suppress it.</p>`,
    },
    {
      title: 'Solving and fitting εr',
      html: `<p>Every solve uses the same forward model: the page scans the unknown over its whole field range for a sign change of $Z_0 - Z_{target}$ and polishes the bracket with Brent’s method, so a solved value fed back reproduces the target exactly. If no value in range reaches the target, the page says which limit stops it; on stripline the search stops at the copper limit, and the message says so. On dual stripline the widths are solved together, each for its own target; $H_1$ is solved for layer 1 and $H_2$ for layer 2.</p>
<p>Fitting εr to a measurement keeps the geometry as entered and solves for the εr whose delay (or εeff) at $f$ matches. On stripline the fit is geometry-free ($\\varepsilon_r = \\varepsilon_{eff}$). On outer layers part of the field is always in air, so a 5 % error in $W/H$ moves the fitted value by roughly 0.5 %, and a mask or cover raises the lowest delay the line can have.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Fabricators hold impedance to ±10 % (±5 % on request). Model differences of 1–2 % are below that; the stack-up values matter more.</li>
<li>Use the fabricator’s Dk for the actual glass style and resin content: FR-4 ranges about 3.6–4.6 and falls with frequency. The presets are typical values only.</li>
<li>Outer copper is plated: 1 oz base copper often finishes at 45–50 µm. Etching leaves a trapezoid narrower at the top; this page takes the trace rectangular.</li>
<li>Solder mask lowers Z₀ of an outer trace by a few ohms; masks differ in thickness between the trace top and the laminate, which the flat-layer model ignores.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>E. Hammerstad, Ø. Jensen, “Accurate Models for Microstrip Computer-Aided Design,” IEEE MTT-S Int. Microwave Symp. Digest, 1980, pp. 407–409.</li>
<li>M. Kirschning, R. H. Jansen, “Accurate Model for Effective Dielectric Constant of Microstrip with Validity up to Millimetre-Wave Frequencies,” Electronics Letters 18(6), 1982, pp. 272–273.</li>
<li>C. Wan, A. Hoorfar, “Improved Design Equations for Multilayer Microstrip Lines,” IEEE Microwave and Guided Wave Letters 10(6), 2000, pp. 223–224; J. Svačina, “Analysis of Multilayer Microstrip Lines by a Conformal Mapping Method,” IEEE Trans. MTT 40(4), 1992, pp. 769–772.</li>
<li>I. J. Bahl, S. S. Stuchly, “Analysis of a Microstrip Covered with a Lossy Dielectric,” IEEE Trans. MTT 28(2), 1980, pp. 104–109.</li>
<li>S. B. Cohn, “Characteristic Impedance of the Shielded-Strip Transmission Line,” IRE Trans. MTT 2, July 1954, pp. 52–57.</li>
<li>S. B. Cohn, “Characteristic Impedances of Broadside-Coupled Strip Transmission Lines,” IRE Trans. MTT 8(6), Nov. 1960, pp. 633–637.</li>
<li>H. A. Wheeler, “Transmission-Line Properties of a Strip Line Between Parallel Planes,” IEEE Trans. MTT 26(11), 1978, pp. 866–876; “Formulas for the Skin Effect,” Proc. IRE 30, 1942, pp. 412–424.</li>
<li>G. Ghione, C. Naldi, “Coplanar Waveguides for MMIC Applications: Effect of Upper Shielding, Conductor Backing, Finite-Extent Ground Planes, and Line-to-Line Coupling,” IEEE Trans. MTT 35(3), 1987, pp. 260–267; R. N. Simons, Coplanar Waveguide Circuits, Components, and Systems, Wiley, 2001, §2.4.</li>
<li>D. M. Pozar, Microwave Engineering, 4th ed., Wiley, 2012, §3.7–3.8 (stripline, microstrip, eq. 3.198, Ex. 3.5 and 3.7).</li>
<li>E. Hammerstad, F. Bekkadal, Microstrip Handbook, ELAB report, Univ. of Trondheim, 1975 (roughness factor).</li>
</ul>`,
    },
  ],
};
