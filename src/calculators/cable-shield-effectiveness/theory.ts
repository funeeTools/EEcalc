import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Cable shield effectiveness — how this calculator works',
    lead:
      'Interference current on the outside of a cable shield leaks a small voltage into the circuit inside. The transfer impedance measures that leakage per metre. This page computes it for a braid (Vance’s model), a foil or a solid tube (Schelkunoff’s diffusion formula), turns it into the coupled noise voltage for a given shield current, and shows how much a pigtail termination makes things worse.',
  },
  sections: [
    {
      title: 'Transfer impedance',
      html: `<p>When a current $I_s$ flows along the outside of a shield, the shield develops a voltage per unit length along its <em>inside</em> surface. That voltage appears in series with the circuit formed by the inner conductors and the inside of the shield:</p>
$$Z_T = \\frac{1}{I_s}\\frac{dV}{dz}\\quad(\\Omega/\\text{m}),\\qquad V = Z_T\\,\\ell\\,I_s\\ \\ (\\ell \\ll \\lambda)$$
<p>At DC $Z_T$ equals the shield’s resistance per metre. As the frequency rises, a solid wall gets better (the current crowds onto the outer surface and does not reach the inside), while a braid gets worse, because the magnetic field leaks through its holes. For an electrically short cable with equal impedances at both ends, each end sees half of $V$.</p>`,
    },
    {
      title: 'Solid tube and foil (Schelkunoff)',
      html: `<p>For a closed tube of wall thickness $t$ much smaller than its radius:</p>
$$Z_T = R_{dc}\\,\\frac{\\gamma t}{\\sinh\\gamma t},\\qquad \\gamma = \\frac{1+j}{\\delta},\\qquad R_{dc} = \\frac{1}{\\pi(D_0+t)\\,\\sigma t}$$
<p>Below the frequency where $\\delta = t$ this is just $R_{dc}$. Above it $|Z_T|$ falls roughly as $2\\sqrt2\\,R_{dc}(t/\\delta)\\,e^{-t/\\delta}$, so a semi-rigid cable is almost perfect at high frequency. A foil is modelled the same way, as a closed thin tube. Real foils have an overlap seam, and usually a drain wire, which raise $Z_T$ at high frequency. Treat the foil result as a lower bound.</p>`,
    },
    {
      title: 'Braid (Vance)',
      html: `<p>A braid has $C$ carriers, each of $N$ wires of diameter $d$, crossing at the weave angle $\\alpha$ to the cable axis over the diameter $D_0$ (mean braid diameter $D_m = D_0 + 2d$). Vance’s model has two parts:</p>
$$Z_T = R_0\\,\\frac{\\gamma d}{\\sinh\\gamma d} + j\\omega M_h,\\qquad R_0 = \\frac{4}{\\pi d^2 N C\\sigma\\cos\\alpha}$$
<p>The first part is diffusion through the wires. The second is the magnetic field that leaks through the diamond-shaped holes between the carriers. With the fill factor $F = NCd/(2\\pi D_m\\cos\\alpha)$ and the optical coverage $K = 2F - F^2$, Vance treats each hole as an ellipse with the same diagonals. Summing the holes’ magnetic polarizabilities gives</p>
$$M_h = \\frac{\\pi\\mu_0}{6C}\\,(1-K)^{3/2}\\,\\frac{e^2}{E(e) - (1-e^2)K(e)},\\quad e = \\sqrt{1-\\tan^2\\alpha}\\quad(\\alpha < 45^\\circ)$$
<p>Above 45° the long axis of the hole turns around the cable, and the last factor becomes $e^2/\\big[(K(e) - E(e))\\sqrt{1-e^2}\\big]$ with $e = \\sqrt{1-\\cot^2\\alpha}$. $K$ and $E$ are the complete elliptic integrals. The leakage grows as $(1-K)^{3/2}$, so coverage matters a great deal: going from 85 % to 95 % coverage cuts $M_h$ about five times. Above the corner frequency $f_L = R_0/(2\\pi M_h)$, $|Z_T|$ rises in proportion to frequency.</p>
<p><strong>What is left out.</strong> Real braids also have a “porpoising” (braid) inductance between the two carrier layers where they cross (Tyni, Kley, Sali). It opposes the hole leakage below 45° and adds to it above. The published approximations for it depend strongly on the carrier height, which is hard to know, so this page does not include it. Two published corrections pull in opposite directions: Schippers finds that Vance’s elliptical hole overstates the leakage of the real rhombic hole, while measurements show more leakage than Vance’s holes alone. As a check, the default RG-58-style braid gives $R_0$ = 14 mΩ/m and $M_h$ = 0.29 nH/m. Measurements on RG-58 are often summarised as about 10 mΩ/m + jω·0.5 nH/m (Démoulin, quoted by Verpoorte et al.). So <strong>the high-frequency $Z_T$ on this page is likely low</strong>, by up to about 2× (6 dB) of coupling. Treat it as an optimistic estimate and allow that margin, or measure.</p>`,
    },
    {
      title: 'Pigtails',
      html: `<p>If the shield is twisted into a wire (a pigtail) and soldered to a pin or a ground lug, all the shield current flows through that wire. Its inductance then adds to the cable’s transfer impedance:</p>
$$V = \\left|Z_T\\,\\ell + n_p\\,j\\omega L_p\\right| I_s,\\qquad L_p = \\frac{\\mu_0\\ell_p}{2\\pi}\\left(\\ln\\frac{2\\ell_p}{r_p} - 1\\right)$$
<p>Here $L_p$ is the partial self-inductance of a straight round wire of length $\\ell_p$ and radius $r_p$ (roughly 0.5–1 nH per millimetre for typical pigtails), and $n_p$ is the number of pigtailed ends. Counting the whole $L_p$ is the usual conservative estimate. The real coupling is the mutual inductance between the pigtail and the bare inner wires beside it, which is a large fraction of $L_p$. Even a 25 mm pigtail usually dominates a good braid above about 1 MHz. A 360° bond (backshell, clamp, EMC gland) removes this term.</p>`,
    },
    {
      title: 'Coupling ratio, and solving',
      html: `<p>The page reports a coupling ratio $SE = 20\\log_{10}\\big(Z_c/|Z_T\\ell + Z_{pig}|\\big)$: the coupled voltage compared with the voltage the same shield current would drive across the circuit impedance $Z_c$. It is a convenient figure of merit for comparing shields and terminations. It is <em>not</em> the screening attenuation of IEC 62153-4-4, which is measured on electrically long cables and depends on the outer circuit too.</p>
<p>Click ◎ on the cable length, the pigtail length or the shield current to make the coupled voltage a limit. The page then finds the longest cable, the longest pigtail or the largest current that keeps the voltage at that limit, by root finding on the same forward model (the current solves directly).</p>`,
    },
    {
      title: 'Limits',
      html: `<ul>
<li><strong>Electrically short cables only</strong> ($\\ell < \\lambda/10$ in the cable). On longer cables the shield current is a standing wave and the coupling resonates. Use a transmission-line coupling model (Vance 1978; Tesche, Ianoz & Karlsson) or measure.</li>
<li>Only magnetic (transfer-impedance) coupling. Electric coupling through the holes (transfer admittance) is neglected. It matters mainly for high-impedance circuits and loose braids.</li>
<li>Connector and backshell leakage, contact resistance at the bond, and multi-layer shields are not modelled.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>E. F. Vance, “Shielding effectiveness of braided-wire shields,” <em>IEEE Trans. EMC</em>, vol. 17, pp. 71–77, 1975; and <em>Coupling to Shielded Cables</em>, Wiley, 1978.</li>
<li>J. Verpoorte, H. Schippers, J. H. G. J. Lansink Rotgerink, “Advanced models for the transfer impedance of metal braids in cable harnesses,” IEEE EMC Europe, 2018 (review of the Vance, Kley, Tyni and Schippers models; termination and the RG-58 example).</li>
<li>S. A. Schelkunoff, “The electromagnetic theory of coaxial transmission lines and cylindrical shields,” <em>Bell Syst. Tech. J.</em>, vol. 13, pp. 532–579, 1934.</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 2 (cable shielding, shield termination and pigtails).</li>
<li>C. R. Paul, <em>Inductance: Loop and Partial</em>, Wiley-IEEE, 2010 (partial inductance of a straight wire); F. W. Grover, <em>Inductance Calculations</em>, 1946.</li>
</ol>`,
    },
  ],
};
