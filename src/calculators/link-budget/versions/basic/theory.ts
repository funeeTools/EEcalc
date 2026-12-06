import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Free-space path loss — how this calculator works',
    lead:
      'The free-space path loss is how much of the transmitted power is lost because it spreads over an ever larger sphere, as seen by an isotropic receiving antenna. This page computes it with the Friis formula, solves the distance or frequency for a given loss, and optionally runs a quick budget against a receiver sensitivity you type in, giving the received power, the link margin and the longest free-space range.',
  },
  sections: [
    {
      title: 'The Friis formula',
      html: `<p>An isotropic antenna radiating $P_t$ spreads it over a sphere, so the power flux density at distance $d$ is $S = P_tG_t/4\\pi d^2$. A receiving antenna of gain $G_r$ has an effective aperture $A_e = G_r\\lambda^2/4\\pi$, so</p>
$$P_r = P_t\\,G_t\\,G_r\\left(\\frac{\\lambda}{4\\pi d}\\right)^2,\\qquad L_{fs} = 20\\log_{10}\\frac{4\\pi d}{\\lambda} = 20\\log_{10}d + 20\\log_{10}f - 147.55\\ \\text{dB}$$
<p>($d$ in metres, $f$ in hertz; with $f$ in MHz and $d$ in km the constant is 32.45, as in ITU-R P.525). The loss grows by 6.02 dB for each doubling of distance or of frequency. The frequency term is not a property of space: it comes from the shrinking aperture $\\lambda^2/4\\pi$ of the isotropic receiver. Antennas of fixed size gain as $f^2$ and cancel it.</p>`,
    },
    {
      title: 'Link budget and margin',
      html: `<p>With the budget switched on, the received power is $P_r = P_t + G_t - L_{fs} - L_o + G_r$ (dBm, dBi, dB). The <b>link margin</b> is $M = P_r - P_{min}$, how far the received power sits above the receiver sensitivity; the <b>required margin</b> is the fade allowance the link must keep. The status reads LINK OK when $M \\ge M_{req}$, LOW MARGIN when $0 \\le M < M_{req}$, NO LINK when $M < 0$, and NEAR FIELD when the loss is 0 dB or less. The range at the required margin is the distance where $L_{fs} = P_t + G_t + G_r - L_o - P_{min} - M_{req}$; free space is the best case, so a real path reaches less. The page also gives the EIRP, the power flux density $S = \\mathrm{EIRP}/4\\pi d^2$, the rms field strength $E = \\sqrt{S\\eta_0}$ and the receive aperture.</p>`,
    },
    {
      title: 'Where the formula holds',
      html: `<p>Friis assumes the far field: the distance must be large compared with the wavelength (the page warns below $10\\lambda$) and with the antennas, $d > 2D^2/\\lambda$ for an antenna of largest dimension $D$ (Balanis §2.2.4). At $d = \\lambda/4\\pi$ the formula gives 0 dB, and closer it would give a gain, which is meaningless: the page shows NEAR FIELD there, and never quotes a range inside the near field. Free space also means no ground reflection, atmosphere, rain, foliage or obstruction; the Standard version of this calculator adds two ground-aware path laws, the noise floor and a sensitivity computed from the noise figure.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<p>The path loss box is normally the answer. Click ◎ on the distance or the frequency to make the path loss a target and solve that quantity by the exact inverse, $d = \\lambda\\,10^{L/20}/4\\pi$ or $f = c\\,10^{L/20}/4\\pi d$. A loss whose distance or frequency falls outside the input limits is an error, never a stale value.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>H. T. Friis, “A Note on a Simple Transmission Formula,” <i>Proc. IRE</i> 34(5), 1946, pp. 254–256.</li>
<li>ITU-R P.525-4 (08/2019), <i>Calculation of free-space attenuation</i>.</li>
<li>C. A. Balanis, <i>Antenna Theory: Analysis and Design</i>, 4th ed., Wiley, 2016 — §2.2.4 field regions, §2.15 effective aperture, §2.17 Friis equation.</li>
<li>IEEE Std 145-2013, <i>Standard for Definitions of Terms for Antennas</i>.</li>
</ul>`,
    },
  ],
};
