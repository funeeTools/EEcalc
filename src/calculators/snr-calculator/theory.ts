import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Signal-to-noise ratio — how this calculator works',
    lead:
      'This page turns a signal level and any number of uncorrelated noise sources, each given in whichever form you have it (a power, an rms voltage, a density or a receiver noise figure), into one signal-to-noise ratio, and expresses it in the four forms communications engineers use: SNR, E_b/N₀, C/N₀ and E_s/N₀. It shows which source dominates and solves backwards for the signal, the noise or the bandwidth a target needs.',
  },
  sections: [
    {
      title: 'Powers, voltages and densities',
      html: `<p>Everything is converted to a power in watts. A voltage across a resistance $R$ gives $P = V^2/R$, and $P_{dBm} = 10\\log_{10}(P/1\\,\\text{mW})$. A white noise given as a density is multiplied by the noise bandwidth $B$:</p>
$$N = N_0\\,B \\qquad\\text{or}\\qquad N = \\frac{e_n^2\\,B}{R}$$
<p>A noise already stated as a power or rms voltage “in $B$” is taken as measured in that bandwidth and does not change when $B$ does. When signal and noise are both voltages at the same node, $R$ cancels out of the ratio; it only matters for the dBm figures.</p>
<p>A receiver described by its noise factor $F$ (noise figure $\\mathrm{NF} = 10\\log_{10}F$) and fed from a source at noise temperature $T_s$ has an input-referred noise</p>
$$N = k\\,B\\,\\big(T_s + (F-1)\\,T_0\\big),\\qquad T_0 = 290\\ \\text{K}$$
<p>which is the IEEE definition of $F$ (Pozar, §10.2). With $T_s = T_0$ it reduces to the familiar $kT_0BF$: $-174\\ \\text{dBm/Hz} + 10\\log_{10}B + \\mathrm{NF}$. For a cold source (an antenna looking at the sky) the receiver’s own excess noise $(F-1)T_0$ dominates and the plain $kTB + \\mathrm{NF}$ shortcut overstates the noise.</p>
<p>The thermal noise itself is covered in detail on the <a href="#/signal/johnson-noise">Johnson noise</a> page.</p>`,
    },
    {
      title: 'Adding noise sources',
      html: `<p>Independent noise sources are uncorrelated, so their variances (powers) add, never their voltages:</p>
$$N_{total} = \\sum_i N_i, \\qquad v_{n,total} = \\sqrt{\\sum_i v_{n,i}^2}$$
<p>Two equal sources together are 3 dB worse than one; a source 10 dB below another adds only 0.41 dB. The noise-budget table and the red row in the drawing show which term dominates: improving anything but the largest contributor buys little. Fully correlated noise (the same noise reaching the node by two paths) adds in voltage instead: two equal sources in phase are 3 dB above their power sum, 6 dB above one alone, and in antiphase they cancel. This page does not model correlation.</p>`,
    },
    {
      title: 'SNR, C/N₀, E_b/N₀ and E_s/N₀',
      html: `<p>The SNR is the power ratio in the noise bandwidth $B$. Dividing out the bandwidth gives the carrier-to-noise-density ratio, which does not depend on the receiver filter, and dividing by the bit rate $R_b$ gives the energy per bit over the noise density (Sklar, §4.3 and §9.7):</p>
$$\\frac{C}{N_0} = \\frac{S}{N/B}\\ [\\text{Hz}],\\qquad \\frac{E_b}{N_0} = \\frac{C}{N_0}\\,\\frac{1}{R_b} = \\mathrm{SNR}\\,\\frac{B}{R_b},\\qquad \\frac{E_s}{N_0} = k\\,\\frac{E_b}{N_0}$$
<p>with $k = \\log_2 M$ bits per symbol. In dB: $C/N_0 = \\mathrm{SNR} + 10\\log_{10}B$ (dB-Hz), $E_b/N_0 = C/N_0 - 10\\log_{10}R_b$, $E_s/N_0 = E_b/N_0 + 10\\log_{10}k$. $E_s/N_0$ is the SNR in a noise bandwidth equal to the symbol rate, the bandwidth of an ideal matched filter. Bit-error-rate curves are drawn against $E_b/N_0$; the <a href="#/signal/ber-snr">BER vs SNR</a> page uses it.</p>
<p>Two limits are checked. Shannon’s capacity $C = B\\log_2(1+\\mathrm{SNR})$ is the highest error-free bit rate in $B$; and as $B \\to \\infty$ this gives the absolute floor $E_b/N_0 \\ge \\ln 2 = -1.59$ dB, below which no code works (Proakis & Salehi, §6.5).</p>`,
    },
    {
      title: 'ENOB equivalent',
      html: `<p>An SNR can be quoted as the resolution of an ideal converter that would have the same quantization-limited SNR with a full-scale sine: $\\mathrm{ENOB} = (\\mathrm{SNR} - 1.76\\ \\text{dB})/6.02\\ \\text{dB}$ (Kester, MT-003). This is a figure of merit only: it says how many bits an ADC needs before its own noise stops mattering next to this signal’s. The converter itself, with jitter and thermal noise, is on the <a href="#/signal/adc-snr">ADC SNR</a> page; quantization noise is on the <a href="#/signal/quantization-noise">quantization noise</a> page.</p>`,
    },
    {
      title: 'Solving for the signal, the noise or the bandwidth',
      html: `<p>Type a target in any of the four forms and click ◎ on the unknown. The other three forms are worked out from it and shown green.</p>
<ul>
<li><strong>Signal:</strong> $S = N_{total}\\,10^{\\mathrm{SNR}/10}$, the sensitivity for that target.</li>
<li><strong>Main noise:</strong> the noise the target allows minus the other sources, $N_1 = S\\,10^{-\\mathrm{SNR}/10} - \\sum_{i\\ge2}N_i$, written back in the form you chose (as the highest noise figure, for a receiver). If the other sources alone already use up the budget there is no answer.</li>
<li><strong>Bandwidth:</strong> the noise is $N(B) = a + bB$ (fixed powers plus densities), so the SNR falls and C/N₀ and E_b/N₀ rise with $B$; the bandwidth is found by bracketed root finding (Brent). With an SNR target it is the widest bandwidth that still meets it; with an E_b/N₀ or C/N₀ target, the narrowest. If the target’s form cannot change with $B$ (an SNR when every noise is a fixed power, a C/N₀-type ratio when every noise is a density), ◎ on the bandwidth switches the target to a form that can.</li>
</ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Use the noise bandwidth,</strong> not the 3 dB bandwidth: about 1.57× the 3 dB bandwidth for a single pole, 1.1× for a 2-pole Butterworth, and close to 1× for steep channel filters.</li>
<li><strong>Refer every source to the same point.</strong> An ADC’s noise floor or a mixer’s reciprocal mixing must be divided by the gain in front of it before it is added at the antenna.</li>
<li><strong>Sensitivity</strong> is the signal for the minimum SNR the demodulator needs; on this page that is the signal solve with the required E_b/N₀ (for example 9.6 dB for BPSK at a BER of 10⁻⁵).</li>
<li><strong>Not modelled:</strong> correlated sources, interference that is not noise-like (spurs, blockers), implementation loss and fading margins.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, ch. 10 (noise temperature, noise figure, $T_0 = 290$ K).</li>
<li>B. Sklar, <em>Digital Communications: Fundamentals and Applications</em>, 2nd ed., Prentice Hall, 2001, §4.3 (E_b/N₀ and SNR) and §9.7 (link budget, C/N₀).</li>
<li>J. G. Proakis and M. Salehi, <em>Digital Communications</em>, 5th ed., McGraw-Hill, 2008 (E_s/N₀, Shannon limit).</li>
<li>C. E. Shannon, “A Mathematical Theory of Communication,” <em>Bell System Technical Journal</em>, vol. 27, 1948.</li>
<li>W. Kester, “Understand SINAD, ENOB, SNR, THD, THD + N, and SFDR…,” Analog Devices Tutorial MT-003, 2009.</li>
</ul>`,
    },
  ],
};
