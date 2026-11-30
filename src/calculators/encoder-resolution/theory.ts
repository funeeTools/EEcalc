import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Encoder resolution — how this calculator works',
    lead:
      'An incremental encoder puts out two square waves, A and B, a quarter period apart; a counter that counts their edges turns them into position. This page gives the counts per revolution for ×1, ×2 or ×4 decoding (or 2^b positions for an absolute encoder), the angular and linear resolution through a gear and a screw or wheel, the signal frequencies at speed against the encoder’s and the counter’s limits, and how finely speed can be measured by counting (M method) or by timing (T method).',
  },
  sections: [
    {
      title: 'Lines, counts and resolution',
      html: `<p>An encoder with $N$ lines (also called pulses per revolution, PPR, or “cycles per revolution” in Broadcom data sheets) makes $N$ periods of A and of B per turn, with B shifted by 90° electrical. The direction follows from which channel leads. The counter can count</p>
<ul><li>×1: rising edges of A, $C = N$ counts/rev;</li><li>×2: both edges of A, $C = 2N$;</li><li>×4: every edge of A and B, $C = 4N$ (quadrature decoding).</li></ul>
<p>The resolution is $\\Delta\\theta = 360°/C$. Through a gear of ratio $i$ (encoder turns per output turn) the output gets $C\\,i$ counts per turn, and a screw of lead $p_h$ or a wheel of diameter $D$ moves</p>
$$\\Delta x = \\frac{p_h}{C\\,i}\\quad\\text{or}\\quad \\Delta x = \\frac{\\pi D}{C\\,i}$$
<p>per count. A single-turn absolute encoder with $b$ bits reports one of $2^b$ positions, usually in Gray code so that only one bit changes at each step: $\\Delta\\theta = 360°/2^b$ (17 bits: 9.89 arcsec).</p>
<p>Resolution is not accuracy. The ×4 edges are spaced by the encoder’s phase and state-width errors (the HEDS-55xx allows up to ±45° electrical state-width error), and the disc’s eccentricity and the coupling add their own errors.</p>`,
    },
    {
      title: 'Frequencies and bandwidth limits',
      html: `<p>At a speed $n$ (rpm) channel A runs at</p>
$$f_A = \\frac{N\\,n}{60}$$
<p>(the HEDS-55xx data sheet writes $f$ = rpm × N/60 and limits it to 100 kHz) and the decoder counts at $f_c = k\\,f_A$. Both must stay below their limits: the encoder’s maximum output frequency, set by its sensor and output stage, and the counter’s maximum count rate, set by its clock and input filter (an MCU quadrature input that samples its pins needs several clocks per count). The top speed is</p>
$$n_{max} = \\min\\left(\\frac{60\\,f_{enc}}{N},\\ \\frac{60\\,f_{cnt}}{k N}\\right)$$
<p>Above it counts are lost and the position drifts without any error flag, so leave margin for cable delay, edge jitter and the ×4 phase error, which brings some edges closer together than $1/f_c$.</p>`,
    },
    {
      title: 'Measuring speed: M and T methods',
      html: `<p>The <b>M method</b> differences the count every sample period $T_s$. One count is the smallest step, so</p>
$$\\Delta n_M = \\frac{60}{C\\,T_s}\\ \\text{rpm}$$
<p>independent of speed: fine at high speed, coarse at low speed (at 1 count per sample the reading jumps by 100 %). The <b>T method</b> times one encoder period with a clock $f_{clk}$; one clock tick is the step, so the relative resolution is the speed’s share of the clock:</p>
$$\\Delta n_T \\approx \\frac{n^2 N}{60 f_{clk}}$$
<p>fine at low speed and coarse at high speed. Here the T method times whole A periods, so the ×4 phase error does not enter. The two are equal at $n_x = 60\\sqrt{f_{clk}/(C N T_s)}$; drives use the T method below and the M method above, or the combined M/T method (count whole edges and time them against the sample window), which keeps the better of both.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>By default the page computes the resolution from the lines and decoding (or bits). ◎ on the lines solves for the line count that gives a target resolution, $N = 360°/(k\\,\\Delta\\theta)$; round it up to a catalogue value.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Choose the line count from the resolution you need at the output, then check the frequency at top speed against both limits.</li>
<li>Use differential (line-driver, RS-422) outputs for long cables; single-ended open-collector outputs slow down with cable capacitance and pull-up value, lowering the usable frequency below the data-sheet figure.</li>
<li>Low-resolution Hall encoders on gearmotors (a few lines on the motor shaft) still give fine output resolution through the gear, but speed measurement at low motor speed is then coarse; use the T method there.</li>
<li>A single-turn absolute encoder read every $T_s$ must not turn more than half a revolution between readings, or direction and turn count become ambiguous.</li>
<li>The stepper and servo pages size the motor that the encoder sits on.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Broadcom, HEDS-55xx/56xx, HEDM-55xx/560x quick-assembly two- and three-channel optical encoders, data sheet (count frequency 100 kHz, f = rpm·N/60, state-width and phase errors, resolution options).</li>
<li>T. Ohmae, T. Matsuda, K. Kamiyama, M. Tachikawa, “A microprocessor-controlled high-accuracy wide-range speed regulator for motor drives,” <i>IEEE Trans. Industrial Electronics</i>, IE-29(3), 1982 (M/T method).</li>
<li>F. Briz, J. A. Cancelas, A. Diez, “Speed measurement using rotary encoders for high performance AC drives,” <i>Proc. IECON</i>, 1994.</li>
<li>BIPM, <i>The International System of Units</i>, 9th ed. (2019): degree, minute and second of arc.</li>
</ul>`,
    },
  ],
};
