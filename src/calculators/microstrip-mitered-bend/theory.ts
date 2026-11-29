import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Mitered microstrip bends — how this calculator works',
    lead:
      'A sharp 90° corner in a microstrip line has extra copper at its outer corner, which adds capacitance and reflects part of the signal. Cutting the corner off at the right depth (mitering) cancels most of that reflection. This page gives the optimum cut from Douville and James’s measured fit, the cut dimensions to draw it, the line width for your impedance, and the reflection of an unmitered and a 50 % mitered bend from published equivalent circuits.',
  },
  sections: [
    {
      title: 'The optimum miter',
      html: `<p>Draw the diagonal of the corner square, from the outer corner to the inner corner: its length is $d = W\\sqrt{2}$. The miter removes a triangle by a cut perpendicular to that diagonal, a distance $x$ from the outer corner. Douville and James (1978) measured the cut that minimises the reflection, as a fraction $M = x/d$:</p>
$$M = 52\\,\\% + 65\\,\\%\\cdot e^{-1.35\\,W/h},\\qquad W/h \\ge 0.25,\\ \\varepsilon_r \\le 25$$
<p>The fit does not depend on $\\varepsilon_r$. Their measurements covered $0.25 \\le W/h \\le 2.75$ and $2.5 \\le \\varepsilon_r \\le 25$, and they report a VSWR below 1.1 for cuts within about 4 % of $M$. Wide lines tend to $M = 52$ %; narrow lines need deeper cuts, and below $W/h \\approx 0.22$ the fit passes 100 % (the cut would sever the line), so the page refuses it.</p>
<p>From $M$: the cut depth $x = M\\,d$; the cut meets each outer edge $a = x\\sqrt{2}$ from the corner (the dimension to draw in a layout tool); the cut edge is $2x$ long; and $d - x$ of the diagonal is left between the cut and the inner corner. For a 50 Ω line on 1.6 mm FR-4 ($W = 3.0$ mm, $W/h = 1.89$) that is $M = 57$ % and $a = 3.4$ mm.</p>`,
    },
    {
      title: 'Bend equivalent circuits',
      html: `<p>A bend behaves like a short T-network: a series inductance $L$ in each arm and a shunt capacitance $C$ at the corner. Closed-form fits for the unmitered and the 50 %-mitered 90° bend (as given in the Qucs technical documentation, from Kirschning, Jansen and Koster’s resonator measurements), with $W$ and $h$ in metres:</p>
$$C_{90°} = W\\left[(10.35\\varepsilon_r + 2.5)\\tfrac{W}{h} + (2.6\\varepsilon_r + 5.64)\\right]\\ \\text{pF},\\qquad L_{90°} = 220\\,h\\left[1 - 1.35\\,e^{-0.18 (W/h)^{1.39}}\\right]\\ \\text{nH}$$
$$C_{50\\%} = W\\left[(3.93\\varepsilon_r + 0.62)\\tfrac{W}{h} + (7.6\\varepsilon_r + 3.80)\\right]\\ \\text{pF},\\qquad L_{50\\%} = 440\\,h\\left[1 - 1.062\\,e^{-0.177 (W/h)^{0.947}}\\right]\\ \\text{nH}$$
<p>They are stated for $0.2 \\le W/h \\le 6$, $2.36 \\le \\varepsilon_r \\le 10.4$ and, as the Qucs simulator checks them, $f\\cdot h \\le 12$ MHz·m (7.5 GHz on a 1.6 mm substrate); outside that the page warns. The inductance is an excess relative to the reference planes of the fit and comes out negative for narrow lines ($W/h$ below 1.44 unmitered, below 0.32 with the 50 % miter). The reflection $S_{11}$ of the T between two lines of impedance $Z_0$ is shown at your frequency and on the second graph. The optimum miter has no equivalent-circuit fit of its own.</p>`,
    },
    {
      title: 'Line width and solve-for',
      html: `<p>The width for a target impedance (or the substrate height, or the impedance of a given width) comes from the Hammerstad–Jensen microstrip equations with their copper-thickness correction, solved with Brent’s method, exactly as on the microstrip page. $W/h$ then sets the miter.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>Below a few GHz on thin substrates, a sharp corner of a 50 Ω line reflects little; mitering costs nothing in layout, so it is the default for RF traces.</li><li>For narrow, high-impedance lines a rounded bend with an inner radius of at least about 3 W is a good alternative and is outside this fit.</li><li>The cut changes the electrical length slightly: lay out lengths to the line centres and check critical phases in a field solver.</li><li>The fit is for symmetric bends: both legs the same width.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. J. P. Douville, D. S. James, “Experimental Study of Symmetric Microstrip Bends and Their Compensation”, <em>IEEE Trans. Microwave Theory Tech.</em>, vol. 26, no. 3, pp. 175–182, Mar. 1978.</li>
<li>M. Kirschning, R. H. Jansen, N. H. L. Koster, “Measurement and Computer-Aided Modeling of Microstrip Discontinuities by an Improved Resonator Method”, <em>IEEE MTT-S Int. Microwave Symp. Digest</em>, 1983, pp. 495–497 — bend fits as given in the Qucs technical documentation, “Microstrip corner”.</li>
<li>E. Hammerstad, Ø. Jensen, “Accurate Models for Microstrip Computer-Aided Design”, <em>IEEE MTT-S Int. Microwave Symp. Digest</em>, 1980, pp. 407–409.</li>
<li>K. C. Gupta, R. Garg, I. Bahl, P. Bhartia, <em>Microstrip Lines and Slotlines</em>, 2nd ed., Artech House, 1996 (microstrip discontinuities).</li>
</ul>`,
    },
  ],
};
