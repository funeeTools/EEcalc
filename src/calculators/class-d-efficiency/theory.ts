import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Class-D efficiency — how this calculator works',
    lead:
      'A class-D amplifier switches its output transistors fully on or off at a carrier frequency far above the audio band, and an LC filter recovers the audio. Ideal switches would waste nothing; real ones lose power in their on-resistance, in every switching edge, and in charging their gates and output capacitances, and the filter inductors and idle current add more. This page adds up those losses with the MOSFET loss estimates of IR application note AN-1070, gives the efficiency and the heat to remove, and compares them with a class-AB stage on the same supply.',
  },
  sections: [
    {
      title: 'Load current',
      html: `<p>For a sine output of average power $P$ per channel into a resistive load $R_L$, the filter passes only the audio, so the load current is</p>
$$I_{pk} = \\sqrt{2P/R_L},\\quad I_{rms} = \\sqrt{P/R_L},\\quad \\overline{|i|} = \\frac{2}{\\pi}I_{pk}$$
<p>A half bridge has one leg (two switches, one inductor); a full bridge (BTL) has two legs and the load current passes through one switch and one inductor in each leg. Let $k$ be the number of legs (1 or 2).</p>`,
    },
    {
      title: 'Losses per channel',
      html: `<ul>
<li><strong>Conduction.</strong> At every instant one switch per leg carries the load current: $P_{cond} = k\\,R_{DS(on)}\\,I_{rms}^2$.</li>
<li><strong>Filter inductors.</strong> $P_L = k\\,\\mathrm{DCR}\\,I_{rms}^2$ (core loss not included).</li>
<li><strong>Switching edges.</strong> In each leg one device switches hard while the current flows through it; during the rise and fall times voltage and current overlap: $P_{sw} = k\\cdot\\tfrac12 V_{bus}\\,\\overline{|i|}\\,(t_r + t_f)\\,f_{sw}$.</li>
<li><strong>Output capacitance.</strong> Each switch’s $C_{oss}$ is charged to $V_{bus}$ and dumped every cycle: $P_{oss} = k\\cdot 2\\cdot\\tfrac12 C_{oss}V_{bus}^2 f_{sw}$.</li>
<li><strong>Gate drive.</strong> $P_g = k\\cdot 2\\,Q_g V_{drv} f_{sw}$, the AN-1070 estimate for the two gates of a leg.</li>
</ul>
<p>The device adds its quiescent loss $V_{bus}I_q$, and the efficiency of $N$ channels is</p>
$$\\eta = \\frac{N P}{N P + N(P_{cond} + P_L + P_{sw} + P_{oss} + P_g) + V_{bus} I_q}$$
<p>The conduction and inductor losses grow with $P$; the switching-edge loss with $\\sqrt{P}$; the capacitance, gate and quiescent losses are fixed. So efficiency is low at a few hundred milliwatts and climbs above 90 % near full power. The heat in the amplifier is the total loss less the inductor loss, which heats the filter instead.</p>`,
    },
    {
      title: 'Power limit',
      html: `<p>At 100 % modulation a full bridge puts the whole supply across the load, less the drop in the on-resistance and filter resistance in series with it (TI TPA3116D2 data sheet, eq. 2):</p>
$$P_{max} = \\frac{1}{2R_L}\\left(\\frac{V_P\\,R_L}{R_L + 2R_S}\\right)^2,\\qquad R_S = R_{DS(on)} + \\mathrm{DCR}$$
<p>with $V_P = V_{bus}$; a half bridge has $V_P = V_{bus}/2$ and one $R_S$. Real modulators stop short of 100 % duty, so the data-sheet ratings are lower than this limit: the TPA3255 is rated 255 W at 1 % and 315 W at 10 % THD into 4 Ω at 51 V, against about 299 W from the formula; the TPA3116D2 is rated 50 W at 10 % THD at 21 V, against 49 W. The presets show their tabulated ratings beside the computed limit.</p>`,
    },
    {
      title: 'Class AB on the same supply',
      html: `<p>A class-AB stage draws a half-sine of current from the supply. For an ideal class-B stage with peak load voltage $V_p$ and supply $V_S$ per conducting path ($V_{bus}/2$ for a single-ended stage on ±$V_{bus}/2$, $V_{bus}$ for a bridge), plus a bias current $I_{q,AB}$:</p>
$$P_S = \\frac{2V_S V_p}{\\pi R_L} + V_{bus}I_{q,AB},\\qquad \\eta_{AB} = \\frac{P}{P_S}$$
<p>At full swing class B reaches $\\pi/4$ = 78.5 % at most, and its dissipation peaks at $2V_S^2/(\\pi^2R_L)$ at about 40 % of full power, where music spends much of its time. This comparison is optimistic for class AB: it ignores the output stage’s dropout, which a real class-AB amplifier needs on top.</p>`,
    },
    {
      title: 'Solving for the on-resistance',
      html: `<p>Click ◎ beside the on-resistance and enter a target efficiency. The loss allowed by the target, $NP(1/\\eta - 1)$, less the losses that do not depend on $R_{DS(on)}$, leaves the conduction budget, and $R_{DS(on)}$ follows in closed form. If the other losses already exceed the budget, no switch is good enough and the page says by how much.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Use hot values.</strong> $R_{DS(on)}$ of silicon MOSFETs rises roughly 1.5× from 25 °C to 100 °C; use the value at the expected junction temperature for the heatsink.</li>
<li><strong>Integrated parts.</strong> Data sheets of class-D ICs give $R_{DS(on)}$ and the idle current but not switching times or gate charge; the idle switching loss is in $I_q$, the load-dependent part is not modelled, so the page is slightly optimistic at high power for those presets.</li>
<li><strong>Not included.</strong> Inductor core loss (TI notes it in the TPA3255 idle loss), body-diode reverse recovery (AN-1070 gives it with an empirical factor), dead time and the idle ripple current beyond what $I_q$ covers.</li>
<li><strong>Thermal design.</strong> Take the heat from this page to the junction-temperature or heatsink pages; class-D parts often rely on the board copper as their heatsink.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>J. Cerezo, <em>Class D Audio Amplifier Performance Relationship to MOSFET Parameters</em>, International Rectifier application note AN-1070 (conduction, switching and gate losses).</li>
<li>Texas Instruments, <em>TPA3116D2, TPA3118D2, TPA3130D2 … Stereo, Mono Class-D Amplifiers</em>, SLOS708G, 2017 (R_DS(on), quiescent current, output-power equation 2).</li>
<li>Texas Instruments, <em>TPA3255 315-W Stereo, 600-W Mono PurePath™ Ultra-HD Analog-Input Class-D Amplifier</em>, SLASEA8A, 2016 (R_DS(on), idle current, power ratings).</li>
<li>A. S. Sedra, K. C. Smith, <em>Microelectronic Circuits</em>, 7th ed., Oxford University Press, 2015, §12.3 (class-B power and efficiency).</li>
<li>D. Self, <em>Audio Power Amplifier Design</em>, 6th ed., Focal Press, 2013 (class-AB quiescent conditions, class-D overview).</li>
</ul>`,
    },
  ],
};
