import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'RF link budget — how this calculator works',
    lead:
      'A link budget follows the signal from the transmitter output to the receiver input and adds up, in decibels, every gain and loss on the way, then compares the result with the receiver’s noise floor. This page does the whole chain with a choice of three path-loss laws (free space, log-distance, plane earth), turns the receiver’s noise figure and bandwidth into a sensitivity, and gives the link margin. It can also solve for the range, the transmit power or an antenna gain that gives a target margin.',
  },
  sections: [
    {
      title: 'The chain',
      html: `<p>In dB every element simply adds:</p>
$$P_r = \\underbrace{P_t - L_{tx} + G_t}_{\\text{EIRP}} - L_{path}(d) - L_{pol} - L_{body} - L_{atm} - L_{o} + G_r - L_{rx}\\quad[\\text{dBm}]$$
<p>$L_{tx}$ and $L_{rx}$ are the feeders and connectors at each end, $G_t$ and $G_r$ the antenna gains in dBi towards each other, and the extra losses cover polarisation mismatch, the user’s body, atmospheric gases and rain (as a total over the path), pointing, foliage or building entry. The <em>Budget waterfall</em> table lists the running level after every step.</p>`,
    },
    {
      title: 'Path loss',
      html: `<p><strong>Free space</strong> (Friis 1946; ITU-R P.525-4), for a clear line of sight with nothing else near the path:</p>
$$L_{fs} = 20\\log_{10}\\frac{4\\pi d}{\\lambda} = 32.45 + 20\\log_{10} f_{MHz} + 20\\log_{10} d_{km}\\ \\text{dB}$$
<p><strong>Log-distance</strong> (Rappaport §4.9.1): measurements in buildings and cities show the loss growing as $d^n$ beyond a close-in reference distance $d_0$ where it is still free space,</p>
$$L(d) = L_{fs}(d_0) + 10\\,n\\log_{10}\\frac{d}{d_0},\\qquad d \\ge d_0$$
<p>with $n \\approx 2$ in free space, 1.6–1.8 along corridors, 2.7–3.5 in urban cells and 4–6 through obstructed buildings (Rappaport Table 4.2). Closer than $d_0$ the page uses free space.</p>
<p><strong>Plane earth</strong> (two-ray, Rappaport §4.6; Parsons §2.4): over flat ground the direct ray and the ground-reflected ray (reflection coefficient ≈ −1 at grazing incidence) cancel more and more as the distance grows. For $d \\gg \\sqrt{h_t h_r}$ the result does not depend on frequency:</p>
$$L_{pe} = 40\\log_{10} d - 20\\log_{10}(h_t h_r)\\ \\text{dB}$$
<p>It equals free space at the crossover distance $d_c = 4\\pi h_t h_r/\\lambda$. Closer than the last two-ray peak at $4h_th_r/\\lambda$ (phase difference π) the two rays interfere and the loss oscillates around free space; between that peak and $d_c$ it falls smoothly and lies up to 6 dB below free space. The page uses free space inside $d_c$ (conservative there) and the 40 dB/decade law beyond it. Beyond the radio horizon there is no line of sight at all and the loss rises far faster (diffraction, see the line-of-sight and Fresnel-zone pages).</p>`,
    },
    {
      title: 'Noise floor, sensitivity and margin',
      html: `<p>The receiver adds noise as if its input were a resistor at $T_0 = 290$ K followed by a noiseless receiver with noise factor $F$:</p>
$$N = 10\\log_{10}(k T_0 B) + NF = -173.98\\ \\text{dBm/Hz} + 10\\log_{10}B + NF$$
<p>The demodulator needs a signal-to-noise ratio $\\text{SNR}_{req}$ for its error-rate target, so the sensitivity is $P_{min} = N + \\text{SNR}_{req}$, and the link margin is</p>
$$M = P_r - P_{min} = \\text{SNR} - \\text{SNR}_{req}$$
<p>The margin is what is left for fading, interference and ageing. How much a fading link needs is the subject of the link-margin page; for the noise figure of a whole receiver chain use the cascaded noise-figure page.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>The margin is linear in $P_t$, $G_t$ and $G_r$, so the power or gain needed for a target margin is found in closed form: the current value plus the shortfall. The range is found with Brent’s method on $\\log d$ between 1 mm and $10^6$ km; all three path-loss laws increase monotonically with distance, so the root is unique. Solving for the link margin is the plain forward calculation. A solved value fed back into its box gives the target margin back exactly.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Free space is a best case. Terrestrial links usually lose more: check the first Fresnel zone, and use a measured exponent or a site-specific model when one exists.</li>
<li>Use the gain towards the other end, not the boresight gain, when the antennas are not pointed at each other.</li>
<li>A cable before the first amplifier adds its loss to the system noise figure; a mast-head low-noise amplifier hides most of it.</li>
<li>The noise floor assumes an antenna temperature of 290 K. A dish looking at cold sky sees less noise, an HF or urban antenna far more; include that as an equivalent noise figure.</li>
<li>Rain and gaseous absorption only matter above a few GHz; above 10 GHz rain often dominates the margin (ITU-R P.838, P.530, P.618).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>H. T. Friis, “A note on a simple transmission formula,” <em>Proc. IRE</em> 34 (1946) 254–256; “Noise figures of radio receivers,” <em>Proc. IRE</em> 32 (1944) 419–422.</li>
<li>ITU-R Recommendation P.525-4, <em>Calculation of free-space attenuation</em>, 2019.</li>
<li>T. S. Rappaport, <em>Wireless Communications: Principles and Practice</em>, 2nd ed., Prentice Hall, 2002, §4.2–4.6 (Friis, two-ray ground reflection) and §4.9 (log-distance path loss, Table 4.2).</li>
<li>J. D. Parsons, <em>The Mobile Radio Propagation Channel</em>, 2nd ed., Wiley, 2000, §2.4 (propagation over a plane earth).</li>
<li>D. M. Pozar, <em>Microwave and RF Design of Wireless Systems</em>, Wiley, 2001, ch. 4 (noise and receiver sensitivity).</li>
</ol>`,
    },
  ],
};
