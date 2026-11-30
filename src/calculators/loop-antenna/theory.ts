import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Small loop antennas — how this calculator works',
    lead:
      'A small loop is a turn (or a few turns) of conductor whose total length is a small part of a wavelength, tuned to resonance by a capacitor across a gap. It radiates as a magnetic dipole. Its radiation resistance is tiny, so its efficiency is set by how that compares with the conductor and capacitor losses. This page computes the radiation and loss resistances, the inductance, the tuning capacitor, the Q and bandwidth, and the current and capacitor voltage at your transmit power.',
  },
  sections: [
    {
      title: 'Radiation resistance',
      html: `<p>For a loop with a uniform current, of $N$ turns enclosing an area $S$ each (Balanis §5.2),</p>
$$R_r = \\frac{8\\pi^3\\eta_0}{3}\\left(\\frac{NS}{\\lambda^2}\\right)^2 \\approx 31\\,150\\left(\\frac{NS}{\\lambda^2}\\right)^2\\ \\Omega$$
<p>For a circle of circumference $C$ this is the familiar $20\\pi^2 (C/\\lambda)^4 N^2$ (with $\\eta = 120\\pi$). Only the area counts, so a square of side $s$ has $S = s^2$. The fourth-power dependence is why small loops are so sensitive to size: halving the diameter or the frequency cuts $R_r$ sixteenfold. The directivity is 1.5 (1.76 dBi) whatever the size, with nulls along the loop axis.</p>`,
    },
    {
      title: 'Loss, inductance and tuning',
      html: `<p>At radio frequencies the current flows in a skin of depth $\\delta = \\sqrt{2/(\\omega\\mu_0\\sigma)}$ on the conductor surface, so a conductor of diameter $d$ and total length $\\ell$ has</p>
$$R_{loss} = \\frac{\\ell}{\\pi d}R_s\\left(1 + \\frac{R_p}{R_0}\\right),\\qquad R_s = \\sqrt{\\frac{\\omega\\mu_0}{2\\sigma}}$$
<p>$R_p/R_0$ is the extra loss when turns sit close together (proximity effect), which you take from Smith’s computed curves (Balanis plots them against the turn spacing in wire diameters); it is 0 for one turn. The external inductance of one turn of conductor radius $b$ is</p>
$$L_{circle} = \\mu_0 a\\left[\\ln\\frac{8a}{b} - 2\\right],\\qquad L_{square} \\approx \\frac{2\\mu_0 s}{\\pi}\\left[\\ln\\frac{s}{b} - 0.774\\right]$$
<p>(the square is computed exactly from Grover’s mutual inductance of parallel filaments). Each pair of turns adds its mutual inductance, from Maxwell’s formula for coaxial circles with elliptic integrals, or the parallel-filament formula for squares. The skin also adds an internal reactance equal to the skin resistance. The capacitor that resonates the loop is $C = 1/(\\omega X_L)$; its own loss $X_C/Q_C$ is in series with the loop.</p>`,
    },
    {
      title: 'Efficiency, Q, bandwidth and capacitor voltage',
      html: `<p>All resistances are in series round the resonant loop, so</p>
$$\\eta = \\frac{R_r}{R_r + R_{loss} + R_C},\\qquad Q = \\frac{X_L}{R_r + R_{loss} + R_C}$$
<p>Matched to the feed line at resonance, the loop behaves as a single series resonance. Its reflection coefficient a fractional distance $\\delta$ off resonance is $|\\Gamma| = Q\\delta/\\sqrt{1 + (Q\\delta)^2}$, so the band where SWR ≤ $s$ is</p>
$$\\frac{BW}{f} = \\frac{s - 1}{Q\\sqrt s}\\quad\\Rightarrow\\quad \\frac{1}{\\sqrt2\\,Q}\\ \\text{for SWR 2},\\qquad \\frac{2}{Q}\\ \\text{at half power}$$
<p>(Yaghjian and Best). At power $P$ the loop current is $I = \\sqrt{P/R_{tot}}$ and the capacitor sees $V_C = IX_C$ rms, $\\sqrt2$ times that at the peak: a 1 m loop at 100 W on 40 m reaches several kilovolts.</p>`,
    },
    {
      title: 'Validity',
      html: `<p>The uniform-current model needs the total conductor length $N\\ell_{turn}$ to be well under a wavelength; Balanis takes a small loop as one with circumference below about λ/10. The page warns above λ/10 and stops at λ/2, where the loop is near its own self-resonance. Between about λ/10 and λ/4 the current is no longer uniform, the real radiation resistance and efficiency are lower than shown, and the loop’s distributed capacitance means a smaller tuning capacitor is needed.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>With ◎ on <strong>C</strong> (the default) the page gives the capacitor for resonance at $f$. With ◎ on <strong>f</strong> it finds the resonant frequency for a capacitor you enter, by solving $\\omega L(\\omega) = 1/(\\omega C)$ with Brent’s method (the internal inductance makes $L$ slightly frequency dependent).</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Everything is in milliohms.</strong> Joints, clamps and the capacitor’s contacts add resistance of the same order as the radiation resistance: weld or braze the loop and use a capacitor with low-loss contacts (butterfly or vacuum).</li>
<li><strong>Capacitor voltage.</strong> The high Q puts kilovolts across the capacitor at modest power; choose its rating for the peak voltage with margin.</li>
<li><strong>Coupling.</strong> The total resistance is a fraction of an ohm, so a coupling loop or a gamma match transforms it to the feed line; this page does not size the coupling network.</li>
<li><strong>Retune often.</strong> With a bandwidth of a few kilohertz the loop needs retuning for small frequency moves.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 3rd/4th ed., Wiley, §5.2 (small circular loop: radiation resistance, multi-turn loops, ohmic loss with proximity effect, inductance).</li>
<li>G. S. Smith, “Proximity effect in systems of parallel conductors,” <em>J. Appl. Phys.</em>, 43(5), pp. 2196–2203, 1972.</li>
<li>F. W. Grover, <em>Inductance Calculations</em>, Van Nostrand, 1946 (Dover reprint): mutual inductance of parallel filaments and of coaxial circles.</li>
<li>A. D. Yaghjian and S. R. Best, “Impedance, bandwidth, and Q of antennas,” <em>IEEE Trans. Antennas Propag.</em>, 53(4), pp. 1298–1324, 2005.</li>
</ul>`,
    },
  ],
};
