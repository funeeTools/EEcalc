import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Series, parallel and current division — how this calculator works',
    lead:
      'Up to eight resistors, all in series or all in parallel, combine into one equivalent resistance by Kirchhoff’s laws. With a source connected, the page also splits the voltage (series) or the current (parallel) between the parts, shows what each part dissipates, and how loading by a real source changes the result. One resistor can be solved for a target equivalent resistance, a share of the current or a branch current, and rounded to a preferred value.',
  },
  sections: [
    {
      title: 'Series and parallel',
      html: `<p>In <strong>series</strong> the same current $I$ flows through every resistor (Kirchhoff’s current law), and the voltages add (voltage law), so</p>
$$R_{eq} = R_1 + R_2 + \\dots + R_n,\\qquad V_i = I\\,R_i$$
<p>The voltage divides in proportion to the resistances. In <strong>parallel</strong> every resistor sees the same voltage $V$ and the currents add, so the conductances $G = 1/R$ add:</p>
$$\\frac{1}{R_{eq}} = \\frac{1}{R_1} + \\frac{1}{R_2} + \\dots + \\frac{1}{R_n},\\qquad I_i = \\frac{V}{R_i}$$
<p>Two resistors in parallel give the familiar $R_1R_2/(R_1+R_2)$. The equivalent of a parallel group is always below its smallest resistor, and of a series string always above its largest. A mixed network is reduced one group at a time: combine an inner group here, then enter the result as one resistor.</p>`,
    },
    {
      title: 'Current division and the source',
      html: `<p>In parallel the current divides in proportion to the conductances, so branch $k$ carries the share</p>
$$\\frac{I_k}{I} = \\frac{G_k}{\\sum G_i} = \\frac{R_{eq}}{R_k}$$
<p>whatever drives the network. The branch current itself depends on the source:</p>
<ul>
<li><strong>Ideal voltage</strong> $V$: $I_k = V/R_k$. Each branch depends only on its own resistor; adding a branch draws more current from the source but changes no other branch.</li>
<li><strong>Ideal current</strong> $I$: $V = I\\,R_{eq}$ and $I_k = I\\,G_k/\\sum G$. Adding a branch steals current from all the others. The source must be able to deliver the voltage $I R_{eq}$ (its <em>compliance</em>).</li>
<li><strong>Voltage source with source resistance</strong> $R_s$ (a Thévenin source): $I = V_s/(R_s + R_{eq})$ and the network sees $V = I R_{eq}$. Between the two ideal cases: as long as $R_s$ drops only a few percent of $V_s$ the branches hardly interact; when it drops more, every branch you add pulls the voltage down for all of them.</li>
</ul>
<p>The source resistance works the same way for a series string: it is one more resistor in the loop, so it lowers the current and takes its share of the voltage.</p>`,
    },
    {
      title: 'Tolerance',
      html: `<p>$R_{eq}$ rises with every part, so the <strong>worst case</strong> is exact: all parts at their low limit give the minimum, all at their high limit the maximum. The <strong>statistical</strong> spread for independent parts adds the contributions in quadrature with the log sensitivities $S_i = \\partial \\ln R_{eq}/\\partial \\ln R_i$:</p>
$$\\frac{\\sigma_{R_{eq}}}{R_{eq}} = \\sqrt{\\sum_i (S_i\\,t_i)^2},\\qquad S_i^{series} = \\frac{R_i}{R_{eq}},\\quad S_i^{parallel} = \\frac{R_{eq}}{R_i}$$
<p>The sensitivities sum to 1, so $n$ equal parts with tolerance $t$ give $t/\\sqrt{n}$: a string or bank of equal resistors is statistically better than one part. Parts from the same reel tend to err together, though, so the real spread lies nearer the worst case.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Click ◎ on a resistor to solve it; the other resistors stay fixed. The target is the equivalent resistance, or (parallel) the share or current of that same branch — click ◎ on the target you want to set. Each is a closed-form inverse of the equations above:</p>
$$R_k^{series} = R_{eq} - \\sum_{i\\ne k} R_i\\qquad \\frac{1}{R_k^{parallel}} = \\frac{1}{R_{eq}} - \\sum_{i\\ne k}\\frac{1}{R_i}\\qquad G_k = \\frac{s\\,G_o}{1-s}$$
<p>where $G_o$ is the conductance of the other branches and $s$ the share. For a branch current: $R_k = V/I_k$ on an ideal voltage, $G_k = I_k G_o/(I - I_k)$ on a current source, and $G_k = I_k(1 + R_sG_o)/(V_s - I_kR_s)$ on a source with resistance. Some targets cannot be met with a positive resistor — a series total below the others, a parallel total above the others, a branch current above the source current or above $V_s/R_s$ — and the page says which limit applies.</p>
<p>The exact value is then bracketed by the two nearest IEC 60063 preferred values; the one closer to the target is suggested, with the error it leaves. It is flagged when the error exceeds the part’s tolerance (at least 0.5 %).</p>
<p><strong>Ammeter shunt</strong> (a classic use): a meter of resistance $R_m$ reading $I_m$ full scale extends to a range $I$ with $R_{sh} = R_m I_m/(I - I_m)$ in parallel — the branch-current solve with a current source.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Power and voltage.</strong> Each part dissipates $P_i = V_i I_i$. The table suggests the smallest thick-film chip (Vishay CRCW) with twice its rated power and an element voltage limit above the part’s voltage; above a 2512 use a leaded or power resistor. In a high-voltage string the voltage limit, not the power, often sets the number of parts.</li>
<li><strong>Trimming.</strong> In parallel, a resistor 100 × the smallest changes $R_{eq}$ by under 1 %; in series a resistor under 1 % of the largest does the same: that is how a fixed value is trimmed.</li>
<li><strong>Low ohms.</strong> Below about 0.1 Ω the traces, solder joints and contacts add milliohms; measure with Kelvin (4-wire) connections and lay out shunts with separate sense traces.</li>
<li><strong>Ideal parts at DC.</strong> No temperature or voltage coefficient, leakage or inductance; at one frequency the same relations hold only for resistive branches.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>P. Horowitz, W. Hill, <em>The Art of Electronics</em>, 3rd ed., Cambridge University Press, 2015, §1.2.2 (series and parallel resistors, voltage and current division).</li>
<li>C. K. Alexander, M. N. O. Sadiku, <em>Fundamentals of Electric Circuits</em>, 6th ed., McGraw-Hill, 2017, §2.5–2.6 (series resistors and voltage division, parallel resistors and current division), §2.9 (ammeter design).</li>
<li>IEC 60063:2015, <em>Preferred number series for resistors and capacitors</em>.</li>
<li>Vishay Draloric, <em>D/CRCW e3 Standard Thick Film Chip Resistors</em>, document 20035 (rated power and limiting element voltage by size).</li>
</ul>`,
    },
  ],
};
