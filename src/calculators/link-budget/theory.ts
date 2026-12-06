import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'RF link budget — how this calculator works',
    lead:
      'A link budget adds up, in decibels, every gain and loss between the transmitter output and the demodulator, and compares the received power with what the receiver needs. This page uses the free-space (Friis), log-distance or plane-earth path law, the thermal noise floor kT₀B raised by the noise figure, and the SNR the modulation needs; the difference is the link margin, which it can also turn round to find the range, the transmit power or an antenna gain for the margin you require.',
  },
  sections: [
    {
      title: 'The budget',
      html: `<p>With powers in dBm, gains in dBi and losses in dB, the power at the receiver input is</p>
$$P_r = P_t - L_{tx} + G_t - L_{path}(d) - L_{pol} - L_{body} - L_{atm} - L_o + G_r - L_{rx}$$
<p>$P_t - L_{tx} + G_t$ is the EIRP. The receiver’s noise floor and sensitivity are</p>
$$N = 10\\log_{10}(kT_0B) + 30 + NF\\ \\text{dBm},\\qquad S = N + \\mathrm{SNR}_{req}$$
<p>with Boltzmann’s constant $k = 1.380\\,649\\times10^{-23}$ J/K, $T_0 = 290$ K (so $kT_0 = -174.0$ dBm/Hz) and $B$ the noise bandwidth. Then</p>
$$\\mathrm{SNR} = P_r - N,\\qquad M = P_r - S = \\mathrm{SNR} - \\mathrm{SNR}_{req}$$
<p><b>Link margin</b> $M$ always means this: how many dB the received power sits above the sensitivity. The <b>required margin</b> $M_{req}$ is the fade allowance you decide the link must keep; the status reads LINK OK when $M \\ge M_{req}$, LOW MARGIN when $0 \\le M < M_{req}$ and NO LINK when $M < 0$. The Rx feeder loss is treated as a plain loss before the receiver; in reality a lossy feeder ahead of the first amplifier also adds its loss to the noise figure, which is why low-noise systems put the LNA at the antenna.</p>`,
    },
    {
      title: 'Path-loss laws',
      html: `<p><b>Free space</b> (Friis; ITU-R P.525): $L_{fs} = 20\\log_{10}(4\\pi d/\\lambda) = 20\\log_{10} d + 20\\log_{10} f - 147.55$ dB with $d$ in metres and $f$ in hertz. It holds in the far field with a clear line of sight and nothing nearby to reflect; it is the best case, 6 dB per doubling of distance.</p>
<p><b>Log-distance</b> (Rappaport §4.9): free space up to a reference distance $d_0$, then</p>
$$L(d) = L_{fs}(d_0) + 10\\,n\\log_{10}(d/d_0),\\qquad d \\ge d_0$$
<p>The exponent $n$ is measured: about 2 in free space, 2.7–3.5 in urban cells, 3–5 in shadowed urban areas, 4–6 through buildings. $d_0$ should be in the far field (1 m indoors, 100 m to 1 km for cells).</p>
<p><b>Plane earth</b> (two-ray, Rappaport §4.6; Parsons §2.4): a direct wave and a ground reflection with coefficient −1. Far from the antennas the two nearly cancel and</p>
$$L_{pe} = 40\\log_{10} d - 20\\log_{10}(h_t h_r),\\qquad d \\ge d_c = \\frac{4\\pi h_t h_r}{\\lambda}$$
<p>which falls 12 dB per doubling and is independent of frequency. At the crossover $d_c$ it meets the free-space line. Closer in, the true two-ray field swings between about +6 dB and deep nulls around free space; the last maximum is at $4h_th_r/\\lambda$, and between it and $d_c$ the loss is smooth and up to 6 dB below free space. This page uses free space closer than $d_c$, which is continuous, monotone and conservative. The law assumes flat, perfectly reflecting ground and a line of sight: beyond the radio horizon $\\sqrt{2kRh_t} + \\sqrt{2kRh_r}$ (about $4.12(\\sqrt{h_t}+\\sqrt{h_r})$ km with heights in metres, $k = 4/3$) the earth itself blocks the path.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<p>The link margin is always calculated. Click ◎ on the distance, the Tx power or either antenna gain to solve that value so that the margin equals the <b>required margin</b>; click it again to return to the analysis. The budget is linear in $P_t$, $G_t$ and $G_r$, so they follow exactly from $X_{new} = X + (M_{req} - M)$. The range uses the exact inverse of the chosen path law: the budget leaves $L_{allowed} = P_r + L_{path} - S - M_{req}$ for the path, and $d = 10^{(L - 20\\log f + 147.55)/20}$ in free space, $d_0\\,10^{(L - L_{fs}(d_0))/10n}$ beyond $d_0$, $10^{(L + 20\\log h_th_r)/40}$ beyond the crossover. In analysis the page also shows the range at the required margin and at 0 dB. A target that no distance or value inside the input limits reaches is an error, never a stale number.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Use peak gains only when the antennas really point at each other; a handset’s gain toward a mast can be several dB below its peak.</li>
<li>The noise floor assumes a 290 K antenna and no man-made noise. Below about 300 MHz external noise often exceeds kT₀B by 10–30 dB; a satellite ground station looking at cold sky sees less.</li>
<li>Fading: a Rayleigh-fading path needs about 10 dB of margin for 90 % and 20 dB for 99 % of locations or time; rain on microwave links is budgeted separately with ITU-R P.838 and P.530 (enter the total in the atmosphere row).</li>
<li>The log-distance and plane-earth laws are statistical or idealised; they do not see buildings, hills or Fresnel-zone blockage. Use a terrain tool for a real path.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>H. T. Friis, “A Note on a Simple Transmission Formula,” <i>Proc. IRE</i> 34(5), 1946, pp. 254–256.</li>
<li>ITU-R P.525-4 (08/2019), <i>Calculation of free-space attenuation</i>.</li>
<li>H. T. Friis, “Noise figures of radio receivers,” <i>Proc. IRE</i> 32(7), 1944, pp. 419–422.</li>
<li>T. S. Rappaport, <i>Wireless Communications: Principles and Practice</i>, 2nd ed., Prentice Hall, 2002 — §4.6 two-ray model, §4.9.1 log-distance model, Table 4.2 exponents.</li>
<li>J. D. Parsons, <i>The Mobile Radio Propagation Channel</i>, 2nd ed., Wiley, 2000 — §2.2 radio horizon, §2.4 plane-earth propagation.</li>
<li>D. M. Pozar, <i>Microwave and RF Design of Wireless Systems</i>, Wiley, 2001 — ch. 4, noise and link budgets.</li>
<li>BIPM, <i>The International System of Units</i>, 9th ed., 2019 — exact Boltzmann constant.</li>
<li>ITU-R P.676 (gases), P.838 (rain), P.526 (diffraction), P.530 (terrestrial links) — for the extra-loss rows.</li>
</ul>`,
    },
  ],
};
