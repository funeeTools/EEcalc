import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'AM modulation index — how this calculator works',
    lead:
      'Conventional amplitude modulation (double sideband with full carrier) varies the carrier amplitude in step with the message. This page finds the modulation index from the amplitudes, from an oscilloscope reading of the envelope or from two power readings, and gives the carrier and sideband powers, the efficiency, the bandwidth and a comparison with DSB-SC and SSB. Above 100 % it shows the distortion and the splatter of an overmodulated transmitter.',
  },
  sections: [
    {
      title: 'Single-tone AM',
      html: `<p>A carrier of peak amplitude $A_c$ modulated by a tone of peak $A_m$ at $f_m$ is</p>
$$s(t) = A_c\\,[1 + m\\cos(2\\pi f_m t)]\\cos(2\\pi f_c t), \\qquad m = \\frac{A_m}{A_c}$$
<p>Expanding the product gives three lines: the carrier at $f_c$ with amplitude $A_c$, and two sidebands at $f_c \\pm f_m$ with amplitude $mA_c/2$ each, so the bandwidth is $B = 2f_m$ (Lathi &amp; Ding §4.3; Proakis &amp; Salehi §3.2). The envelope swings between</p>
$$V_{max} = A_c(1 + m), \\qquad V_{min} = A_c(1 - m) \\quad\\Rightarrow\\quad m = \\frac{V_{max} - V_{min}}{V_{max} + V_{min}}$$
<p>which is the oscilloscope (envelope or trapezoid) method of measuring the depth of modulation (Haykin §2.2). The ratio is the same for peak or peak-to-peak readings.</p>`,
    },
    {
      title: 'Power and efficiency',
      html: `<p>Into a resistance $R$ the carrier carries $P_c = A_c^2/(2R)$ and each sideband $m^2P_c/4$, so</p>
$$P_t = P_c\\left(1 + \\frac{m^2}{2}\\right), \\qquad \\eta = \\frac{m^2}{2 + m^2}, \\qquad \\mathrm{PEP} = P_c(1 + m)^2$$
<p>Even at 100 % only one third of the power is in the sidebands, which carry the message; the carrier carries none. A power reading therefore gives $m = \\sqrt{2(P_t/P_c - 1)}$, and since the rms antenna current goes as the square root of the power, $I_t/I_c = \\sqrt{1 + m^2/2}$. The peak envelope power, four times the carrier at 100 %, is what the final amplifier and the feeder must handle.</p>`,
    },
    {
      title: 'DSB-SC and SSB',
      html: `<p>Suppressing the carrier (DSB-SC) keeps the same two sidebands and bandwidth and saves the carrier power; transmitting one sideband (SSB) also halves the bandwidth to $f_m$. With the same sideband amplitudes, a 100 % AM signal needs 1.5 $P_c$, DSB-SC 0.5 $P_c$ and SSB 0.25 $P_c$. The price is the receiver: both need a coherent (synchronous) detector with a locally regenerated carrier, while full-carrier AM works with a simple envelope detector as long as $m \\le 1$ and $f_c \\gg f_m$.</p>`,
    },
    {
      title: 'Overmodulation',
      html: `<p>A transmitter cannot make a negative amplitude: above 100 % its output is cut off for part of every message cycle, and the envelope becomes the clipped cosine $e(\\theta) = \\max(0, 1 + m\\cos\\theta)$. It conducts over $|\\theta| < \\theta_0 = \\arccos(-1/m)$, and its Fourier coefficients follow in closed form,</p>
$$c_0 = \\frac{\\theta_0 + m\\sin\\theta_0}{\\pi}, \\qquad c_k = \\frac{1}{\\pi}\\int_{-\\theta_0}^{\\theta_0}(1 + m\\cos\\theta)\\cos k\\theta\\,d\\theta$$
<p>The harmonics $c_2, c_3,\\ldots$ appear as extra sideband pairs at $f_c \\pm 2f_m$, $\\pm 3f_m$… (splatter) that fall into neighbouring channels, and as distortion of the recovered audio. An ideal multiplier would instead keep only the three lines, with the carrier phase reversing during the negative half; an envelope detector then recovers $|1 + m\\cos\\theta|$, which is distorted too. The page gives both distortion figures (THD of the detected envelope relative to its fundamental). The envelope method cannot read above 100 %, because an overmodulated envelope sits at 0 V at its trough whatever the index.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Choose how the modulation is given (envelope, amplitudes or powers) and press ◎ on the value you want: the index, or the other value of that pair for a target index (the envelope minimum or maximum, the message or carrier amplitude, the total or carrier power). All inverses are closed form. The load resistance links the voltages to the powers, so every form shows the full set of amplitudes and powers.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>The tone values are an upper bound for speech and music: their average modulation is far lower, so the average sideband power is a small fraction of the 100 %-tone figure. Broadcast processors limit negative peaks to 100 % and allow positive peaks to about 125 % (asymmetric modulation, which does not overmodulate).</li>
<li>The channel check counts the power of all lines inside $f_c \\pm B_{ch}/2$, including splatter. MW broadcast channels are 9 kHz (ITU Regions 1 and 3) or 10 kHz (Region 2); VHF airband uses 25 kHz or 8.33 kHz spacing.</li>
<li>An envelope detector needs $f_c \\gg f_m$ and an RC time constant between $1/f_c$ and $1/f_m$; with $f_m \\ge f_c$ the lower sideband folds through zero and the tone cannot be recovered.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>B. P. Lathi, Z. Ding, <i>Modern Digital and Analog Communication Systems</i>, 4th ed., Oxford University Press, 2009, §4.3 (AM, power efficiency, envelope detection).</li>
<li>J. G. Proakis, M. Salehi, <i>Communication Systems Engineering</i>, 2nd ed., Prentice Hall, 2002, §3.2 (DSB-SC, conventional AM, SSB).</li>
<li>S. Haykin, <i>Communication Systems</i>, 4th ed., Wiley, 2001, §2.2 (amplitude modulation, overmodulation, envelope).</li>
<li>G. Kennedy, B. Davis, <i>Electronic Communication Systems</i>, 4th ed., McGraw-Hill, 1999, ch. 3 (AM power and antenna-current relations).</li></ul>`,
    },
  ],
};
