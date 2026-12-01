import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Amplifier clipping — how this calculator works',
    lead:
      'An amplifier’s output can only swing between its supply rails, less the voltage its output devices need to conduct (the dropout), and a current limit can stop it earlier. This page finds that clip level, the largest clean sine and the average programme power it allows, and the headroom a signal of given level, gain and crest factor leaves before its peaks are flattened. It can also solve for the rail, the input level or the gain that gives a chosen headroom.',
  },
  sections: [
    {
      title: 'Clip level',
      html: `<p>With loaded rail $V_S$ (±$V_S$ for split rails, $V_{CC}$ for a single supply) and dropout $V_{od}$, the peak load voltage before clipping is</p>
<ul>
<li>single-ended, split rails: $V_{clip} = V_S - V_{od}$</li>
<li>single-ended, single supply (output idling at $V_{CC}/2$, capacitor-coupled): $V_{clip} = V_{CC}/2 - V_{od}$</li>
<li>bridge (BTL), single supply: $V_{clip} = V_{CC} - 2V_{od}$</li>
<li>bridge, split rails: $V_{clip} = 2V_S - 2V_{od}$</li>
</ul>
<p>In a bridge the load hangs between two outputs driven in antiphase, so it sees twice the swing of one half, and the current passes through two output devices in series, so the dropout counts twice. These are the rail rules of the power-amplifier gain page, used backwards.</p>
<p>A current limit $I_{lim}$ (peak) also caps the load voltage, since the load current is $V/R_L$:</p>
$$V_{clip} = \\min\\left(V_{clip,\\,rail},\\ I_{lim}R_L\\right)$$
<p>With a low-impedance load the current limit can set the clip level; a higher rail then gains nothing.</p>`,
    },
    {
      title: 'Headroom, sine power and programme power',
      html: `<p>A signal of rms level $V_{in}$ and crest factor $CF$ (peak/rms; 3.01 dB for a sine) through gain $A_v$ peaks at $A_v V_{in}\\,CF$ at the load. Its headroom is</p>
$$H = 20\\log_{10}\\frac{V_{clip}}{A_v\\,V_{in}\\,CF}$$
<p>Negative headroom means the peaks are clipped by $-H$ dB. The largest undistorted sine has $V_{rms} = V_{clip}/\\sqrt{2}$ and power $P_{max} = V_{clip}^2/(2R_L)$, the amplifier’s rated power. A programme with crest factor $CF$ just reaches the clip level at an average power</p>
$$P_{avg} = \\frac{V_{clip}^2}{CF^2\\,R_L}$$
<p>so music with 15–20 dB crest factor uses only 1–3 % of the sine rating on average. The input that just clips a sine, $V_{clip}/(\\sqrt{2}A_v)$, is the amplifier’s input sensitivity.</p>`,
    },
    {
      title: 'What clipping does to a sine',
      html: `<p>A sine of amplitude $a$ hard-clipped at $\\pm c$ ($c &lt; a$) is flat for part of each half cycle. With $\\theta = \\arcsin(c/a)$ its mean square and the amplitude of its fundamental are</p>
$$\\langle v^2\\rangle = \\frac{2}{\\pi}\\left[a^2\\left(\\frac{\\theta}{2} - \\frac{\\sin 2\\theta}{4}\\right) + c^2\\left(\\frac{\\pi}{2} - \\theta\\right)\\right]$$
$$b_1 = \\frac{4}{\\pi}\\left[a\\left(\\frac{\\theta}{2} - \\frac{\\sin 2\\theta}{4}\\right) + c\\cos\\theta\\right]$$
<p>The harmonic content is what is left: $\\mathrm{THD} = \\sqrt{\\langle v^2\\rangle - b_1^2/2}\\,/\\,(b_1/\\sqrt{2})$, and the wave is clipped for a fraction $1 - 2\\theta/\\pi$ of the time. Symmetric clipping makes only odd harmonics. The page applies this to a sine with the same peak as the signal, as an indication of how hard the amplifier is driven.</p>`,
    },
    {
      title: 'Solving for rail, input or gain',
      html: `<p>Click ◎ beside the headroom (analysis), the supply rail, the input level or the gain. The rail is found by adding the dropout back to the peak the signal and headroom need, $V_{pk} = A_v V_{in} CF\\,10^{H/20}$, and converting it to a rail with the rules above; the input level and gain are $V_{clip}/(A_v CF\\,10^{H/20})$ and $V_{clip}/(V_{in} CF\\,10^{H/20})$. All are closed form, so a solved value fed back gives the same headroom. If the current limit is below the peak needed, no rail can reach it and the page says so.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Use loaded, worst-case figures.</strong> An unregulated supply sags at full power and the dropout grows with current, so the clip level on music peaks is lower than at idle. Data sheets give the output swing at a stated load.</li>
<li><strong>Speakers are not resistors.</strong> The impedance dips to about 0.8 × its rating (IEC 60268-5) and the reactive part puts current and voltage out of phase, so the current limit can act earlier than the resistive figure suggests.</li>
<li><strong>Headroom for music.</strong> A few dB of headroom above the loudest expected peak keeps a limiter or clip indicator from working constantly; the crest factor of the programme matters more than its average level.</li>
<li><strong>Clipping and tweeters.</strong> Heavy clipping moves energy into high harmonics and raises the average power, which can overheat a tweeter that a clean signal at the same peak level would not.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. Self, <em>Audio Power Amplifier Design</em>, 6th ed., Focal Press, 2013 (output swing, clipping behaviour, headroom).</li>
<li>Texas Instruments, <em>LM3886 Overture™ Audio Power Amplifier</em>, SNAS091C, 2013, “Generalized Audio Power Amplifier Design” (supply rail from peak swing plus dropout).</li>
<li>AES17-2015, <em>AES standard method for digital audio engineering — Measurement of digital audio equipment</em>, and IEC 60268-3:2018, <em>Sound system equipment — Part 3: Amplifiers</em> (rated output at a stated distortion).</li>
<li>IEC 60268-5:2003, <em>Sound system equipment — Part 5: Loudspeakers</em> (rated impedance, minimum not below 80 % of rated).</li>
</ul>`,
    },
  ],
};
