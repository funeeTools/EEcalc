import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'BLDC winding design — how this calculator works',
    lead:
      'Most small brushless motors wind one coil round each stator tooth: a fractional-slot concentrated winding. This page lays out such a winding for a slot and pole count, finds its winding factor from the EMF phasors of the coils, checks that the three phases balance, rates the cogging from the least common multiple of slots and poles, works out the turns per coil (or the stack length) for a target K_v from the flux per pole, and sizes the wire from the slot fill.',
  },
  sections: [
    {
      title: 'Star of slots and the winding factor',
      html: `<p>With $Q$ slots and $p$ pole pairs, the EMF that the rotating magnets induce in a conductor in slot $k$ has the electrical angle $\\theta_k = k\\,p\\,360°/Q$. A tooth coil around tooth $j$ has its sides in slots $j$ and $j+1$, so its EMF is the phasor difference $e^{j\\theta_j} - e^{j\\theta_{j+1}}$. Every coil goes to the phase whose 60° belt holds its phasor (A+, B−, C+, A−, B+, C− around the circle), reversed when the belt is negative. The fundamental winding factor of a phase is the length of the sum of its signed coil phasors over the arithmetic sum:</p>
$$k_w = \\frac{\\left|\\sum \\pm\\,(e^{j\\theta_j} - e^{j\\theta_{j+1}})\\right|}{2N_{coils}} = k_d\\,k_p, \\qquad k_p = \\sin\\frac{p\\pi}{Q}$$
<p>where the pitch factor $k_p$ is that of a coil spanning one slot pitch and $k_d$ the distribution factor of the coils’ spread in angle. The page computes the sum numerically, so it handles single- and double-layer windings alike, and it lists the resulting coil sequence in the Tables tab. Well-known values come out: 0.866 for 9/6 and 12/8, 0.933 for 12/10 and 12/14, 0.945 for 9/8 and 18/16, 0.966 for 12/10 single-layer.</p>`,
    },
    {
      title: 'Balanced combinations, parallel paths and cogging',
      html: `<p>A three-phase winding is balanced when the three phase EMFs are equal and 120° apart. For double-layer tooth coils this is so when $Q/(3t)$ is a whole number, with the machine periodicity $t = \\gcd(Q, p)$; the page checks it directly from the phasors and lists the balanced pole counts for the slot count with $1/4 \\le q \\le 1/2$, $q = Q/(3\\cdot 2p)$. Coils of a phase can be split into $a$ parallel paths only if every path gets the same EMF, i.e. the same number of coils at each phasor angle; the page offers the values that do this.</p>
<p>Cogging torque has $\\mathrm{LCM}(Q, 2p)$ periods per revolution. Zhu and Howe’s goodness factor $C_T = 2p\\,Q/\\mathrm{LCM}(Q, 2p)$ is 1 when slots and poles share no common factor; the smaller it is, the more the individual tooth–magnet forces cancel and the lower the cogging, all else equal. Its actual amplitude depends on the slot opening, magnet shape and skew, which need FEA. When $\\gcd(Q, 2p) = 1$ (9/8, 15/14) the slot and pole patterns share no rotational symmetry, so the radial forces on the rotor do not cancel: unbalanced magnetic pull.</p>`,
    },
    {
      title: 'Turns for a target K_v',
      html: `<p>The fundamental of a flat-top gap field $B_g$ over a magnet arc $\\alpha_m$ of the pole pitch is $\\hat B_1 = \\tfrac4\\pi B_g\\sin(\\alpha_m\\pi/2)$, and the flux per pole over the pole pitch $\\pi D/2p$ and length $L$ is $\\Phi_1 = \\tfrac2\\pi\\hat B_1\\,\\tfrac{\\pi D}{2p}\\,L = \\hat B_1 D L/p$. The phase EMF peak is then</p>
$$E_{ph} = p\\,\\omega\\,N_{ph}\\,k_w\\,\\Phi_1, \\qquad N_{ph} = \\frac{N_c\\,N_{coils}}{a}$$
<p>and the line-to-line constant is $K = \\sqrt3\\,E_{ph}/\\omega$ in wye or $E_{ph}/\\omega$ in delta, $K_v = 1/K$ (rad/s per volt; × 60/2π for rpm/V) and $K_t = K$ per DC-equivalent ampere (see <a href="#/motor/bldc-motor">BLDC Motor</a> for the conventions). Solving for turns divides the target $K$ by the constant of one turn and rounds to a whole number, so the built $K_v$ is shown next to the target; solving for stack length is exact. With no FEA result to hand, $B_g$ can be estimated from the magnet as $B_r/(1 + \\mu_{rec}\\,g/l_m)$, which ignores leakage and the slot openings (Carter factor) and therefore reads high.</p>`,
    },
    {
      title: 'Wire from the slot fill',
      html: `<p>A double-layer slot holds two coil sides of $N_c$ turns, a single-layer slot one. With the bare-copper fill factor $k_{fill}$ the copper per turn is $k_{fill}A_{slot}/(2N_c)$ (double layer), split over the strands in hand. The page picks the largest AWG size (ASTM B258, $d = 0.127\\,\\mathrm{mm}\\cdot 92^{(36-n)/39}$) that fits and reports the fill it gives. With a mean turn length the phase resistance is $\\rho N_{ph} l_{turn}/(a A_{Cu})$ with copper at 1/58 Ω·mm²/m (IEC 60028, 20 °C); line to line it is $2R_{ph}$ in wye and $\\tfrac23R_{ph}$ in delta. Enamel adds a few per cent to the diameter, so a fill quoted over insulated wire is lower than the bare-copper one used here.</p>`,
    },
    {
      title: 'Limits',
      html: `<ul>
<li>Only the fundamental is used. The harmonic content (sub-harmonics that heat the rotor in some FSCW combinations), cogging amplitude, saturation, leakage and end effects need FEA.</li>
<li>Trapezoidal motors on block commutation have a flat-top EMF somewhat lower than the fundamental peak (the fundamental of a flat-topped wave is taller than its top), so their measured $K_v$ is a little higher than computed here.</li>
<li>For the operating point of the finished motor use <a href="#/motor/bldc-motor">BLDC Motor</a>; for its losses <a href="#/motor/bldc-efficiency">BLDC Efficiency</a>; for the winding temperature <a href="#/motor/bldc-thermal">BLDC Thermal</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>N. Bianchi, M. Dai Prè, “Use of the star of slots in designing fractional-slot single-layer synchronous motors”, <em>IEE Proc. Electric Power Applications</em> 153(3), 2006, 459–466.</li>
<li>J. Cros, P. Viarouge, “Synthesis of high performance PM motors with concentrated windings”, <em>IEEE Trans. Energy Conversion</em> 17(2), 2002, 248–253.</li>
<li>J. R. Hendershot, T. J. E. Miller, <em>Design of Brushless Permanent-Magnet Machines</em>, Motor Design Books, 2010 (windings, winding factors, EMF).</li>
<li>Z. Q. Zhu, D. Howe, “Influence of design parameters on cogging torque in permanent magnet machines”, <em>IEEE Trans. Energy Conversion</em> 15(4), 2000, 407–412.</li>
<li>A. M. El-Refaie, “Fractional-slot concentrated-windings synchronous permanent magnet machines: opportunities and challenges”, <em>IEEE Trans. Industrial Electronics</em> 57(1), 2010, 107–121 (winding-factor tables).</li>
<li>D. Hanselman, <em>Brushless Permanent Magnet Motor Design</em>, 2nd ed., Magna Physics, 2006, ch. 4 (magnetic circuit, air-gap flux density).</li>
<li>ASTM B258 (AWG diameters); IEC 60028 (annealed copper resistivity).</li>
</ul>`,
    },
  ],
};
