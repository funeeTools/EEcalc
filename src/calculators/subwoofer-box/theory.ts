import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Subwoofer box — how this calculator works',
    lead:
      'A loudspeaker driver’s low-frequency response in a box follows from three small-signal Thiele–Small parameters: the resonance fs, the total Q Qts and the compliance volume Vas. This page sizes a sealed box for a target Q (Small 1972) or a vented box from Thiele’s QB3, B4 and C4 alignments with box losses (Small 1973), works out the port length with end corrections, and checks the port air velocity and the output when the cone reaches its linear excursion.',
  },
  sections: [
    {
      title: 'Sealed box',
      html: `<p>The air in a closed box is a spring in parallel with the suspension. With the compliance ratio $\\alpha = V_{as}/V_b$ the system resonance and Q rise together:</p>
$$f_c = f_s\\sqrt{1+\\alpha},\\qquad Q_{tc} = Q_{ts}\\sqrt{1+\\alpha}$$
<p>The response is a second-order high-pass, $G(s) = s^2T_c^2/(s^2T_c^2 + sT_c/Q_{tc} + 1)$, with its −3 dB point at</p>
$$\\frac{f_3}{f_c} = \\sqrt{\\frac{1/Q_{tc}^2 - 2 + \\sqrt{(1/Q_{tc}^2 - 2)^2 + 4}}{2}}$$
<p>$Q_{tc} = 0.707$ is the flattest (Butterworth) response with $f_3 = f_c$; 0.5 is critically damped; above about 1 the response peaks. Solving for the volume inverts the first equation: $V_b = V_{as}/((Q_{tc}/Q_{ts})^2 - 1)$, which needs $Q_{tc} > Q_{ts}$.</p>`,
    },
    {
      title: 'Vented box',
      html: `<p>With the tuning ratio $h = f_b/f_s$, $T_0 = 1/(2\\pi\\sqrt{f_s f_b})$ and the box leakage $Q_L$, Small’s vented-box response is a fourth-order high-pass</p>
$$G(s) = \\frac{s^4T_0^4}{s^4T_0^4 + a_1 s^3T_0^3 + a_2 s^2T_0^2 + a_3 sT_0 + 1}$$
$$a_1 = \\frac{Q_L + hQ_t}{\\sqrt h\\,Q_LQ_t},\\quad a_2 = \\frac{h + (\\alpha + 1 + h^2)Q_LQ_t}{hQ_LQ_t},\\quad a_3 = \\frac{hQ_L + Q_t}{\\sqrt h\\,Q_LQ_t}$$
<p>Its squared magnitude is $u^8/(u^8 + A_1u^6 + A_2u^4 + A_3u^2 + 1)$ with $A_1 = a_1^2 - 2a_2$, $A_2 = a_2^2 + 2 - 2a_1a_3$, $A_3 = a_3^2 - 2a_2$. Thiele’s alignments fix $h$ and $\\alpha$ for a given $Q_t$:</p>
<ul><li><b>QB3</b> (quasi-Butterworth, low $Q_t$): $A_1 = A_2 = 0$, $A_3 \\ge 0$ — a smaller box tuned above $f_s$.</li>
<li><b>B4</b> (Butterworth): $A_1 = A_2 = A_3 = 0$ — one $Q_t$ only: 0.383 without losses, 0.405 with $Q_L = 7$.</li>
<li><b>C4</b> (Chebyshev, higher $Q_t$): an equal-ripple fourth-order high-pass; the ripple grows with $Q_t$ and the box is larger and tuned below $f_s$. The page stops at 3 dB of ripple.</li></ul>
<p>The page solves these conditions numerically and picks QB3 below the B4 point and C4 above it. With $Q_L = 7$ it reproduces the QB3 boxes in Scan-Speak’s Technical Note 07 (for example $f_s$ 33 Hz, $Q_{ts}$ 0.35, $V_{as}$ 42 L → 23.4 L (the note prints 23.5 L), 37.6 Hz, $f_3$ 41.9 Hz). Click ◎ on the volume or the tuning to enter your own box and see its response instead.</p>`,
    },
    {
      title: 'Port length',
      html: `<p>The port and box form a Helmholtz resonator. For a total port area $A_p$ (all ports) the effective length is</p>
$$L_{eff} = \\frac{c^2A_p}{4\\pi^2f_b^2V_b},\\qquad L_v = L_{eff} - k\\,r$$
<p>where the end correction $k\\,r$ adds the air moving just outside each end: $8/(3\\pi)\\,r \\approx 0.85\\,r$ for an end flush with a wall (flanged) and $0.61\\,r$ for a free end (Levine and Schwinger), so 1.46 r for the usual port flush with the baffle and free inside. A port that is longer than the box is deep needs an elbow or a slot along a wall; a port much shorter than its diameter tunes less predictably.</p>`,
    },
    {
      title: 'Port velocity and excursion limit',
      html: `<p>From the same circuit, the port carries $U_p = U_0/(s^2T_b^2)$ of the total output volume velocity $U_0$, and the cone’s volume displacement is $S_dx = U_0(s^2T_b^2 + sT_b/Q_L + 1)/(s^3T_b^2)$. The page raises the drive until the cone just reaches $X_{max}$ (above $f_b$ for a vented box, as with a subsonic filter at the tuning) and reports the passband SPL at 1 m in half space ($p = \\rho\\,|sU_0|/2\\pi r$) and the peak port air velocity at that drive. Small is reported (in secondary sources; the paper was not checked) to have found that port noise becomes objectionable above about 5 % of the speed of sound (about 17 m/s); the page gives the port diameter that keeps below it. Thermal power limits are not included, so the true maximum output can be lower.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>The volumes are net air volumes: add the driver’s displacement, bracing and the port itself to get the inside volume to build.</li>
<li>Thiele–Small parameters vary by ±15 % between samples and change with temperature and use; measure your drivers for a close match.</li>
<li>Room gain lifts the bottom octave in small rooms, which is why an overdamped sealed box (Q 0.5–0.6) often sounds right in a car or a small room.</li>
<li>Fibre stuffing in a sealed box acts as extra volume (up to about 15–20 %) and adds damping.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. N. Thiele, “Loudspeakers in vented boxes, Parts I and II”, <i>J. Audio Eng. Soc.</i> 19(5), 382–392 and 19(6), 471–483 (1971).</li>
<li>R. H. Small, “Closed-box loudspeaker systems, Part I: Analysis”, <i>J. Audio Eng. Soc.</i> 20(10), 798–808 (1972).</li>
<li>R. H. Small, “Vented-box loudspeaker systems, Parts I–IV”, <i>J. Audio Eng. Soc.</i> 21(5)–21(8) (1973) (response with losses, large-signal analysis and port velocity).</li>
<li>V. Dickason, <i>The Loudspeaker Design Cookbook</i>, 7th ed., Audio Amateur Press, 2006 (sealed and vented box design).</li>
<li>L. L. Beranek and T. J. Mellow, <i>Acoustics: Sound Fields and Transducers</i>, Academic Press, 2012 (Helmholtz resonator, end corrections).</li>
<li>H. Levine and J. Schwinger, “On the radiation of sound from an unflanged circular pipe”, <i>Phys. Rev.</i> 73, 383 (1948).</li>
<li>Scan-Speak, <i>Technical Note 07: Suggestions for cabinet size and tuning</i>, rev. 0.1, 2020 (QB3 examples with Q_L = 7).</li>
<li>Dayton Audio data: RSS315HF-4 product page, RSS315HO-4 specification sheet 295-466, RSS390HF-4 (Parts Express 295-468).</li>
</ul>`,
    },
  ],
};
