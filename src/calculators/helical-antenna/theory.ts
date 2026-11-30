import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Axial-mode helical antennas — how this calculator works',
    lead:
      'A wire wound as a helix about one wavelength round, over a flat ground plane, radiates a circularly polarised beam along its axis. This page gives the gain by three published models (Kraus, King & Wong, Emerson), with Kraus’s beamwidth, input resistance and axial ratio, checks the axial-mode conditions and finds the number of turns for a target gain.',
  },
  sections: [
    {
      title: 'Geometry',
      html: `<p>With helix diameter $D$ (to the wire centre), turn spacing $S$ and $N$ turns:</p>
$$C = \\pi D,\\qquad \\tan\\alpha = \\frac{S}{\\pi D},\\qquad L = N S,\\qquad \\ell_{turn} = \\sqrt{C^2 + S^2}$$
<p>All the formulas use the circumference and spacing in wavelengths, $C_\\lambda = C/\\lambda$ and $S_\\lambda = S/\\lambda$. The current travels along the wire as a slow wave whose phase velocity adjusts itself so that the fields of successive turns add along the axis (the Hansen–Woodyard condition); this is why the axial mode holds over the wide range $3/4 < C_\\lambda < 4/3$.</p>`,
    },
    {
      title: 'Kraus’s design formulas',
      html: `<p>Kraus’s empirical formulas, for $3/4 < C_\\lambda < 4/3$, $12° \\le \\alpha \\le 14°$ and $N > 3$:</p>
$$D_0 = 15\\,C_\\lambda^2 N S_\\lambda,\\qquad \\theta_{HP} = \\frac{52°}{C_\\lambda\\sqrt{N S_\\lambda}}$$
$$R_{in} = 140\\,C_\\lambda\\ \\Omega\\ \\text{(axial feed)},\\qquad AR = \\frac{2N+1}{2N}$$
<p>The beamwidth, resistance and axial ratio are good design values. The directivity formula, however, overestimates the gain of all but short helices, by up to 4–5 dB for long ones (Emerson).</p>`,
    },
    {
      title: 'Better gain estimates',
      html: `<p><strong>King & Wong</strong> fitted measured peak gains of uniform helices 1 to 8 wavelengths long:</p>
$$G = 8.3\\left(\\frac{\\pi D}{\\lambda_p}\\right)^{\\sqrt{N+2}-1}\\left(\\frac{N S}{\\lambda_p}\\right)^{0.8}\\left[\\frac{\\tan 12.5°}{\\tan\\alpha}\\right]^{\\sqrt{N}/2}$$
<p>where $\\lambda_p$ is the wavelength of peak gain, usually near $C \\approx 1.1\\lambda$. The page evaluates it at the operating wavelength, so it is most reliable near that peak. Studies that compared it with moment-method models report differences of 1 to 2 dB.</p>
<p><strong>Emerson</strong> modelled about 10 000 helices with NEC-2 and fitted the largest gain a helix of axial length $L$ (in wavelengths) can reach, with $S = 0.24\\lambda$ and the best turn radius:</p>
$$G_{max} = 10.25 + 1.22\\,L - 0.0726\\,L^2\\ \\text{dBi},\\qquad 2 \\le L \\le 7$$
<p>It does not depend on the diameter, so it is an upper bound to compare a design against. Outside 2 ≤ L ≤ 7 the page shows King & Wong’s value instead and says so. Emerson also found that the gain hardly depends on the wire diameter, and that a ground plane half a wavelength square is nearly as good as an infinite one.</p>`,
    },
    {
      title: 'Solving for the number of turns',
      html: `<p>◎ on $N$ makes the gain a target. The page searches 1 to 200 turns for the gain by the chosen model with Brent’s method, keeping $D$ and $S$. For short helices with $C < \\lambda$ the King & Wong gain can first fall and then rise with $N$, so two answers may exist; the page returns the one nearest the number of turns already entered. Round up to whole turns when building. Changing the gain model goes back to analysis, because the same target means a different helix in another model.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Use a ground plane at least $\\lambda/2$ across, often 0.8λ to 1λ, square or round, or a shallow cup.</li>
<li>The 140 Ω axial-feed resistance is matched to 50 Ω by a quarter-wave transformer or by bending the first quarter turn close to the ground plane.</li>
<li>The sense of the circular polarisation follows the winding: a right-hand helix radiates right-hand circular polarisation along its axis (it reverses on reflection from a dish).</li>
<li>A dielectric support slows the wave and lowers the best frequency; keep it thin and low-loss.</li>
<li>The normal-mode helix (diameter and length much smaller than λ) radiates broadside and is not covered here.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>J. D. Kraus, “Helical beam antennas,” <em>Electronics</em>, vol. 20, pp. 109–111, Apr. 1947; J. D. Kraus and R. J. Marhefka, <em>Antennas for All Applications</em>, 3rd ed., McGraw-Hill, 2002, ch. 8.</li>
<li>H. E. King and J. L. Wong, “Characteristics of 1 to 8 wavelength uniform helical antennas,” <em>IEEE Trans. Antennas Propag.</em>, vol. AP-28, pp. 291–296, Mar. 1980.</li>
<li>D. T. Emerson, “The gain of the axial-mode helix antenna,” <em>The ARRL Antenna Compendium</em>, vol. 4, pp. 64–68, 1995.</li>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 4th ed., Wiley, 2016, §10.3.1.</li>
<li>I. Ghoreishian, <em>The Spiro-Helical Antenna</em>, M.S. thesis, Virginia Tech, 1999, ch. 2 (summary of the Kraus and King & Wong formulas).</li>
</ul>`,
    },
  ],
};
