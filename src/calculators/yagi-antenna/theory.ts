import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Yagi–Uda antennas — how this calculator works',
    lead:
      'A Yagi–Uda array is one driven dipole with a slightly longer reflector behind it and a row of shorter directors in front. This page builds one of the six gain-optimised Yagis measured by the U.S. National Bureau of Standards in Technical Note 688 (Viezbicke, 1976), and scales its element lengths to your element diameter, boom diameter and frequency with the note’s own design curves.',
  },
  sections: [
    {
      title: 'The six measured designs',
      html: `<p>TN 688 optimised the element lengths for maximum forward gain at 400 MHz, with elements of diameter $d/\\lambda = 0.0085$ on a non-conducting boom 3λ above ground, the reflector 0.2λ behind a half-wave folded dipole, and equal director spacing $S$. Its Table 1 gives six designs:</p>
<table class="theory-table"><tr><th>Boom</th><th>Elements</th><th>S</th><th>Gain</th></tr>
<tr><td>0.4λ</td><td>3</td><td>0.20λ</td><td>7.1 dBd</td></tr>
<tr><td>0.8λ</td><td>5</td><td>0.20λ</td><td>9.2 dBd</td></tr>
<tr><td>1.2λ</td><td>6</td><td>0.25λ</td><td>10.2 dBd</td></tr>
<tr><td>2.2λ</td><td>12</td><td>0.20λ</td><td>12.25 dBd</td></tr>
<tr><td>3.2λ</td><td>17</td><td>0.20λ</td><td>13.4 dBd</td></tr>
<tr><td>4.2λ</td><td>15</td><td>0.308λ</td><td>14.2 dBd</td></tr></table>
<p>The gains are measured against a half-wave dipole at the same height; TN 688 converts them to an isotropic reference with $G_{dBi} = G_{dBd} + 2.16$ (the page does the same). The boom length runs from the reflector to the last director, $L_{boom} = 0.2\\lambda + N_D S$. Longer directors toward the driven element and a taper to shorter ones further out is what the optimisation found; equal-length directors gave 0.5 to 1.5 dB less.</p>`,
    },
    {
      title: 'Scaling to your element diameter',
      html: `<p>A thicker element resonates shorter, so the Table 1 lengths hold only for $d/\\lambda = 0.0085$. TN 688 Fig. 9 gives measured curves of element length against $d/\\lambda$ (log scale): one director curve per design family (A for 0.4λ, B for 2.2λ, C for 0.8, 1.2 and 3.2λ, D for 4.2λ) and two reflector curves. Its design procedure (Sec. 4) is graphical:</p>
<ol><li>Place each Table 1 length on the design curve.</li>
<li>The curve value at your $d/\\lambda$ is the first director (and any director equal to it).</li>
<li>Read the reflector off its curve at your $d/\\lambda$.</li>
<li>For every other director, measure along the curve (with dividers) from director 1’s point to that director’s point, and step the same distance down the curve from your point.</li></ol>
<p>This page does step 4 exactly: the arc length along the curve is measured in the paper metric of the printed figure (one decade of $d/\\lambda$ is as long as $0.0991\\lambda$ of element length). The curves were digitised from NIST’s scan of TN 688 to about ±0.0005λ. Both worked examples of the note are reproduced within 0.0015λ; the note asks for a cut tolerance of 0.003λ.</p>
<p>The procedure stops where the curves stop. Long designs walk far down their curve, so they accept only thin elements (about $d/\\lambda \\le 0.009$ for 2.2λ and 3.2λ, 0.0135 for 4.2λ); the reflector curve ends at $d/\\lambda = 0.03$.</p>`,
    },
    {
      title: 'Boom correction',
      html: `<p>A metal boom through which the elements pass shortens them electrically. TN 688 Fig. 10 gives the measured increase in every parasitic element length against boom diameter $D/\\lambda$, for round and square booms up to $D/\\lambda = 0.04$; it is roughly linear, about $0.75\\,D$ above $D/\\lambda \\approx 0.01$:</p>
$$L_{cut} = L(d/\\lambda) + \\Delta L(D/\\lambda)$$
<p>The note’s own measurements were made on a plexiglass boom, so a non-conducting boom needs no correction. Elements insulated from a metal boom are not covered by TN 688.</p>`,
    },
    {
      title: 'What the page does not compute',
      html: `<ul>
<li><strong>Driven element.</strong> TN 688 uses a λ/2 folded dipole matched to the line and does not give its length. The page shows the resonant length of a straight dipole of the same diameter in free space (the dipole page’s induced-EMF model) as a starting length; the parasitic elements shift the resonance, so trim it for minimum SWR.</li>
<li><strong>Feed impedance and pattern.</strong> With many mutually coupled elements these need a moment-method solver such as NEC; no closed form is accurate. The page gives only the beamwidths and front-to-back ratios the note reports in its text (0.4λ: 57°/72°, 8 dB; 0.8λ: 48°/56°, 15 dB).</li>
<li><strong>Bandwidth and stacking.</strong> TN 688 also measured stacked pairs (up to 2.5 dB more each way), not modelled here.</li></ul>`,
    },
    {
      title: 'Two inconsistencies in TN 688',
      html: `<ul>
<li>Table 1’s “design curve” row names curve B for the 0.8, 1.2 and 3.2λ designs and C for the 2.2λ design, but the legend of Fig. 9 says the reverse. The legend is right: the Table 1 lengths at $d/\\lambda = 0.0085$ fall on the curves it names, and worked example 1 (0.8λ, $d/\\lambda = 0.0042 \\to 0.442\\lambda$) reads curve C.</li>
<li>For the 0.4λ design Table 1 lists a 0.424λ director at $d/\\lambda = 0.0085$, while curve A and its measured point give 0.443λ there. The page follows the curve, as the procedure says, and warns you to trim that director.</li></ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Cut the parasitic elements to within 0.003λ of the computed lengths: the gain peak of a long Yagi is sharp in director length.</li>
<li>The lengths are for a free-standing array. A mast, feed line or nearby metal parallel to the elements detunes it; run the coax back along the boom and away at right angles.</li>
<li>TN 688 gains include the ground reflection of a dipole 3λ high on both sides of the comparison, so they compare well with other dBd figures but are not free-space dBi values.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>P. P. Viezbicke, <em>Yagi Antenna Design</em>, NBS Technical Note 688, U.S. Department of Commerce, National Bureau of Standards, December 1976 (Table 1, Figs. 9, 10, Sec. 4 and its two worked examples).</li>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 4th ed., Wiley, 2016, §10.3.3 (Yagi–Uda array; reproduces TN 688’s design data), §8.5 (induced-EMF dipole impedance).</li>
<li>G. A. Thiele, “Analysis of Yagi–Uda-type antennas,” <em>IEEE Trans. Antennas Propag.</em>, vol. AP-17, pp. 24–31, 1969 (moment-method analysis).</li>
</ul>`,
    },
  ],
};
