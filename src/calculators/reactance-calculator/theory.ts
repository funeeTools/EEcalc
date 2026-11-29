import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Reactance — how this calculator works',
    lead:
      'Reactance is the part of an impedance that stores energy instead of dissipating it. An inductor’s reactance rises with frequency and a capacitor’s falls. The page gives the reactance of one part at a frequency, solves for the inductance, capacitance or frequency that gives a wanted reactance, and combines an L and a C (with a loss resistance) in series or in parallel.',
  },
  sections: [
    {
      title: 'One part',
      html: `<p>In sinusoidal steady state at angular frequency $\\omega = 2\\pi f$ (Hayt, Kemmerly & Durbin, ch. 10):</p>
$$Z_L = j\\omega L,\\qquad X_L = 2\\pi f L$$
$$Z_C = \\frac{1}{j\\omega C} = -\\frac{j}{\\omega C},\\qquad X_C = \\frac{1}{2\\pi f C}$$
<p>The page states $X_L$ and $X_C$ as positive magnitudes; in the impedance a capacitor’s reactance is negative. A series resistance (the part’s ESR) adds to the impedance $Z = R_s + jX$ but not to the reactance, and sets the part’s quality factor $Q = |X|/R_s$. Handy figures: 1 µH is 6.28 Ω at 1 MHz; 1 nF is 159 Ω at 1 MHz.</p>`,
    },
    {
      title: 'L and C together',
      html: `<p>In <strong>series</strong> the reactances subtract:</p>
$$Z = R_s + j\\left(\\omega L - \\frac{1}{\\omega C}\\right)$$
<p>In <strong>parallel</strong> the susceptances subtract, and the pair alone has</p>
$$Y = \\frac{1}{R_p} + j\\left(\\omega C - \\frac{1}{\\omega L}\\right),\\qquad X_{L\\parallel C} = \\frac{\\omega L}{1-\\omega^2 LC}$$
<p>Both change character at the frequency where $X_L = X_C$, $f_0 = 1/(2\\pi\\sqrt{LC})$: a series pair is capacitive below $f_0$ and inductive above it, a parallel pair the other way round, with zero and infinite reactance at $f_0$. The page also gives the single inductor or capacitor that the pair acts as at your frequency. This is why a decoupling capacitor is inductive above its self-resonance: its ESL is in series with it. For resonance, Q, bandwidth and the response around $f_0$ use the <a href="#/general/lc-resonance">LC resonance</a> page.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>The equations are solved exactly for the unknown, so a solved value fed back reproduces the target. For one part: $L = X/(2\\pi f)$, $C = 1/(2\\pi f X)$, and the frequency from either. For a series pair the frequency is the positive root of $LC\\omega^2 - XC\\omega - 1 = 0$; for a parallel pair of $XLC\\omega^2 + L\\omega - X = 0$, which lies below $f_0$ for an inductive target and above it for a capacitive one. Some targets have no answer: a capacitor in series only lowers the reactance an inductor gives, and a capacitive parallel pair always has a larger reactance than the capacitor alone. The page then says which value limits it. A solved part is also rounded to the nearest preferred value (IEC 60063) with the reactance that value gives.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Real inductors have self-capacitance and resonate at their SRF; above it they are capacitive. Real capacitors have ESL and resonate the other way. Stay well below the SRF (a factor of 3–10) for the ideal formula to hold.</li>
<li>Ceramic capacitors (class 2: X7R, X5R) lose much of their capacitance with DC bias and temperature, and ferrite-cored inductors lose inductance with current: use the value at the operating point.</li>
<li>At high frequency, pads and traces add about 0.5–1 nH and 0.1–0.5 pF, which matter for parts in the low-nH and low-pF range.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>W. H. Hayt, J. E. Kemmerly, S. M. Durbin, <em>Engineering Circuit Analysis</em>, 8th ed., McGraw-Hill, 2012, ch. 10 (sinusoidal steady state: impedance and admittance of L and C).</li>
<li>IEC 60063:2015, <em>Preferred number series for resistors and capacitors</em>.</li>
</ul>`,
    },
  ],
};
