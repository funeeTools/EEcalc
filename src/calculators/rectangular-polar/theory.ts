import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Rectangular and polar form — how this converter works',
    lead:
      'A complex number, a phasor or an impedance can be written as a real and an imaginary part (a + jb) or as a length and a direction (|z|∠θ). The page converts either way with the two-argument arctangent, so the angle always lands in the right quadrant, and for impedances adds the admittance and the equivalent inductance or capacitance at a frequency.',
  },
  sections: [
    {
      title: 'The conversion',
      html: `<p>For $z = a + jb$ the magnitude and angle are</p>
$$|z| = \\sqrt{a^2 + b^2}, \\qquad \\theta = \\operatorname{atan2}(b, a)$$
<p>and back again</p>
$$a = |z|\\cos\\theta, \\qquad b = |z|\\sin\\theta, \\qquad z = |z|\\,e^{j\\theta}$$
<p>$\\operatorname{atan2}$ looks at the signs of both parts. The one-argument $\\arctan(b/a)$ cannot tell $1 + j1$ (45°) from $-1 - j1$ (−135°), because $b/a$ is the same, and fails outright when $a = 0$. The magnitude is computed with a scaled hypotenuse so very large or small parts do not overflow.</p>`,
    },
    {
      title: 'Angle ranges and the zero vector',
      html: `<p>An angle and the same angle plus whole turns point the same way. Computed angles are shown on $(-180^\\circ, 180^\\circ]$, the principal value, or on $[0^\\circ, 360^\\circ)$; choose with <em>Angle range</em>. A typed polar angle may be anything (450° or −π/2 rad); the result rows also give it reduced to the chosen range. On the axes the conversion is exact: $10\\angle 180^\\circ$ gives $-10$, not $-10 + j1.2\\times10^{-15}$.</p>
<p>For $z = 0$ every direction gives the same point, so the angle is undefined: the page says so and shows “—” in the angle rows rather than the arbitrary 0 that $\\operatorname{atan2}(0,0)$ returns.</p>`,
    },
    {
      title: 'Related numbers',
      html: `<p>The conjugate mirrors $z$ in the real axis and the reciprocal inverts the length and mirrors the angle:</p>
$$z^* = a - jb = |z|\\angle{-\\theta}, \\qquad \\frac{1}{z} = \\frac{z^*}{|z|^2} = \\frac{1}{|z|}\\angle{-\\theta}$$
<p>In AC circuit analysis the conjugate gives complex power $S = V I^*$ and the conjugate match $Z_L = Z_S^*$; the reciprocal turns an impedance into an admittance.</p>`,
    },
    {
      title: 'Impedances',
      html: `<p>For $Z = R + jX$ in ohms, a positive reactance is inductive and a negative one capacitive. At frequency $f$, with $\\omega = 2\\pi f$:</p>
$$L_s = \\frac{X}{\\omega}\\ (X>0), \\qquad C_s = \\frac{-1}{\\omega X}\\ (X<0)$$
<p>The admittance is $Y = 1/Z = G + jB$ with $G = R/|Z|^2$ and $B = -X/|Z|^2$. The same impedance at this one frequency is also a resistor in parallel with a reactance:</p>
$$R_p = \\frac{|Z|^2}{R}, \\qquad X_p = \\frac{|Z|^2}{X}$$
<p>The quality factor is $Q = |X|/R$ and the power factor $\\cos\\theta = R/|Z|$, lagging for an inductive load. The second graph sweeps the series equivalent over four decades of frequency: a series R–L rises above its corner, a series R–C falls below it. Real parts are always less than or equal to the magnitude, so a negative R is flagged: no passive part has one.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>Type the rectangular parts, or click ◎ on the magnitude or an angle row to type the polar form instead (degrees or radians). The diagram draws the phasor on a circle of radius $|z|$ with its projections $a$ and $b$; green marks what was computed. The first graph shows how $a$ and $b$ trade as the angle turns at this magnitude.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>E. Kreyszig, <em>Advanced Engineering Mathematics</em>, 10th ed., Wiley, 2011, §13.2 (polar form, argument, principal value).</li>
<li>J. W. Nilsson and S. A. Riedel, <em>Electric Circuits</em>, 10th ed., Pearson, 2015, ch. 9 (phasors, impedance, admittance) and ch. 10 (power factor, complex power).</li>
<li>ISO 80000-2:2019, <em>Quantities and units — Part 2: Mathematics</em> (complex numbers: modulus, argument, conjugate).</li>
</ol>`,
    },
  ],
};
