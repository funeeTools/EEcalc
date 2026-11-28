import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Chassis resonance — how this calculator works',
    lead:
      'A closed metal enclosure is a cavity resonator. At its resonant frequencies the fields inside build up, couple strongly to every slot, cable and circuit board, and can make a well-shielded box radiate or become susceptible. This page lists the cavity modes of a rectangular box (empty or filled with a dielectric), counts those below the highest frequency of concern, finds the largest dimension that keeps the first mode above a target, and checks slot lengths and ground-stitch spacing at that frequency.',
  },
  sections: [
    {
      title: 'Cavity modes',
      html: `<p>For a closed box with conducting walls and inside dimensions $a \\times b \\times d$ (width $x$, depth $y$, height $z$), filled with a dielectric $\\varepsilon_r$, the resonant frequencies are</p>
$$f_{mnp} = \\frac{c}{2\\sqrt{\\varepsilon_r}}\\sqrt{\\left(\\frac{m}{a}\\right)^2 + \\left(\\frac{n}{b}\\right)^2 + \\left(\\frac{p}{d}\\right)^2}$$
<p>Each index counts half-wavelengths along one side. Not every triple is a mode. Taking the height axis $z$ as the reference:</p>
<ul>
<li>TE$_{mnp}$ needs $p \\ge 1$ and $m, n$ not both 0;</li>
<li>TM$_{mnp}$ needs $m \\ge 1$ and $n \\ge 1$, and allows $p = 0$.</li>
</ul>
<p>So a triple with at most one zero index is a mode, and a triple with no zero is a degenerate TE + TM pair at one frequency. A field cannot be uniform along two directions at once, so triples with two zeros do not exist. The lowest mode therefore uses the two <em>largest</em> dimensions $A \\ge B$:</p>
$$f_1 = \\frac{c}{2\\sqrt{\\varepsilon_r}}\\sqrt{\\frac{1}{A^2} + \\frac{1}{B^2}}$$
<p>For a flat box (height smallest) this is TM$_{110}$: the electric field is vertical, from floor to lid, and largest at the centre of the box. A 160 × 100 × 40 mm box resonates first at 1.77 GHz, and a 1U 19-inch chassis (430 × 300 × 44 mm) already at 609 MHz. The height does not matter for $f_1$ until it becomes one of the two largest dimensions.</p>`,
    },
    {
      title: 'How many modes',
      html: `<p>The Results tab counts the modes at or below $f_{max}$ exactly, by enumerating the index triples and counting TE and TM separately. For electrically large boxes the count follows Weyl’s asymptotic law (with Liu, Chang and Ma’s edge correction):</p>
$$N(f) \\approx \\frac{8\\pi}{3}\\,abd\\,\\frac{f^3}{v^3} - (a+b+d)\\frac{f}{v} + \\frac12,\\qquad v = \\frac{c}{\\sqrt{\\varepsilon_r}}$$
<p>The graph shows both. Weyl’s formula is good only when the box is many half-wavelengths in every direction. For a flat box near its first modes it underestimates, because the $p = 0$ modes behave like those of a two-dimensional plate. Above a few hundred modes (a reverberation chamber) it is accurate.</p>`,
    },
    {
      title: 'Solving for a dimension',
      html: `<p>Click ◎ on the width, depth or height to make the first resonance $f_1$ the target. The page finds the largest value of that dimension whose first mode is still at or above $f_1$, by bisection on the same mode formula. $f_1$ never rises as a dimension grows, so that largest value is unique. While the dimension is not one of the two largest, $f_1$ does not depend on it, so the answer can be larger than the entered size: it is the size at which that dimension starts to set the first mode. Two cases have no answer. If the other two dimensions already resonate below the target, no value of the third can help. If the target lies below $c/(2\\sqrt{\\varepsilon_r}B)$, the dimension can grow without limit: a long narrow box is a waveguide below cutoff.</p>`,
    },
    {
      title: 'Slots, seams and ground stitching',
      html: `<p><strong>Slots.</strong> A slot or seam of length $L_s$ is a slot antenna that resonates when $L_s = \\lambda/2$, at $f = c/(2L_s)$. There it lets energy through as if the wall were not there. Below resonance it shields roughly $20\\log_{10}(\\lambda/2L_s)$ (Ott), so the usual design rule keeps every opening below $\\lambda/20$ of the highest frequency (about 20 dB). A seam between screws counts as a slot as long as the screw spacing.</p>
<p><strong>Ground stitching.</strong> The return path between a circuit board’s ground and the chassis, and the via fence along a board edge, are only effective while the connections are close together compared with the wavelength. Montrose recommends a spacing of at most $\\lambda/20$ at the highest frequency of concern:</p>
$$s_{max} = \\frac{c}{20\\,f_{max}}$$
<p>That is 15 mm at 1 GHz and 2.5 mm at 6 GHz. The page uses the free-space wavelength, which suits screws and standoffs in air. For via fences inside FR-4, divide by $\\sqrt{\\varepsilon_r}$ (about 2) for the same rule.</p>`,
    },
    {
      title: 'Practical notes and limits',
      html: `<ul>
<li>The box is ideal: closed, empty (or completely filled) and perfectly conducting. A circuit board, cables, apertures and components inside load the cavity. They usually lower the resonances by a few per cent to tens of per cent and damp them. Treat the frequencies as estimates within about 10–20 %.</li>
<li>To move resonances out of the band: make the box smaller, divide it with internal metal walls (each compartment is a smaller cavity), or use a narrower shape. To damp them, line part of the inside with RF absorber.</li>
<li>Strong sources (clock drivers, switch nodes) placed at a field maximum of a low mode excite it most. Placing them near a wall, or in a compartment of their own, helps.</li>
<li>Wall losses (finite Q) do not move the frequencies noticeably for metal boxes, so they are not included.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §6.3 (rectangular cavity resonators).</li>
<li>R. F. Harrington, <em>Time-Harmonic Electromagnetic Fields</em>, McGraw-Hill, 1961, §4.3 (rectangular cavity, TE/TM index rules).</li>
<li>B. H. Liu, D. C. Chang, M. T. Ma, <em>Eigenmodes and the Composite Quality Factor of a Reverberating Chamber</em>, NBS Technical Note 1066, 1983 (mode count); D. A. Hill, <em>Electromagnetic Fields in Cavities</em>, Wiley-IEEE, 2009.</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 6 (apertures and slots).</li>
<li>M. I. Montrose, <em>Printed Circuit Board Design Techniques for EMC Compliance</em>, 2nd ed., IEEE Press, 2000 (λ/20 grounding and stitching spacing).</li>
</ol>`,
    },
  ],
};
