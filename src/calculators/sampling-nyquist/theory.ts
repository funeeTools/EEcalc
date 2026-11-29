import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Sampling and the Nyquist criterion — how this calculator works',
    lead:
      'Sampling at a rate f_s cannot tell a tone at f from one at f ± k·f_s, so everything above f_s/2 folds back into 0…f_s/2. This page shows where any input lands, sizes the Butterworth anti-alias filter that keeps the folded energy below a chosen dynamic range, and, for bandpass signals, lists the sample rates that undersample a band without overlap.',
  },
  sections: [
    {
      title: 'Aliasing and Nyquist zones',
      html: `<p>The spectrum of a sampled signal repeats every $f_s$ (Oppenheim &amp; Schafer §4.2). A real tone at $f$ therefore appears at</p>
$$f_a = \\left|\\,f - f_s\\cdot\\mathrm{round}(f/f_s)\\right|,\\qquad 0 \\le f_a \\le f_s/2$$
<p>The frequency axis divides into Nyquist zones $f_s/2$ wide: zone $z = \\lfloor f/(f_s/2)\\rfloor + 1$. Every zone folds onto zone 1; odd zones keep their orientation and even zones are mirrored, so a band in an even zone comes out with its spectrum reversed. A signal confined to DC…$f_{max}$ is recovered exactly when $f_s > 2f_{max}$, the Nyquist rate.</p>`,
    },
    {
      title: 'The anti-alias filter',
      html: `<p>The lowest frequency that folds onto the band is $f_s - f_{max}$: it lands exactly on the band edge (Kester, MT-002). Whatever reaches the converter there must be below the noise floor, so the filter needs an attenuation $A_s$ at $f_s - f_{max}$ equal to the dynamic range wanted, $6.02N + 1.76$ dB for an ideal $N$-bit ADC. A Butterworth filter with loss $A_p$ at $f_{max}$ has</p>
$$A(f) = 10\\log_{10}\\!\\left[1 + \\left(10^{A_p/10}-1\\right)\\left(\\frac{f}{f_{max}}\\right)^{2n}\\right]$$
<p>so the order it needs is</p>
$$n \\ge \\frac{\\log_{10}\\!\\left[\\left(10^{A_s/10}-1\\right)/\\left(10^{A_p/10}-1\\right)\\right]}{2\\log_{10}\\!\\left[(f_s - f_{max})/f_{max}\\right]}$$
<p>This is why oversampling helps so much: a 100 kHz band at 1 MSPS gives the filter 3.2 octaves, and four poles reach 76 dB; at 250 kSPS the same filter reaches only about 14 dB. Audio converters sample at 48 kHz with a 20 kHz band — 0.49 octave — which no practical analog filter can bridge; they oversample internally and filter digitally.</p>`,
    },
    {
      title: 'Bandpass sampling (undersampling)',
      html: `<p>A band $[f_L, f_H]$ of width $B = f_H - f_L$ far from DC need not be sampled above $2f_H$. It is enough that the whole band sits inside one Nyquist zone, so that its folded copy does not overlap itself. Vaughan, Scott and White (1991) give the valid rates as</p>
$$\\frac{2f_H}{n} \\le f_s \\le \\frac{2f_L}{n-1},\\qquad 1 \\le n \\le \\left\\lfloor\\frac{f_H}{B}\\right\\rfloor$$
<p>where $n$ is the zone holding the band. The lowest valid rate is $2f_H/\\lfloor f_H/B\\rfloor$, which approaches $2B$ only when $f_H$ is a whole multiple of $B$ — and then the range has zero width. The rate $f_s = 4f_c/(2n-1)$, with $f_c$ the band centre, lands the band centre at $f_s/4$ with equal guard bands on both sides (Lyons §2.3), a convenient choice for digital down-conversion.</p>
<p>The guard bands $f_L - (n-1)f_s/2$ and $n f_s/2 - f_H$ are the room the band-pass filter has to roll off, and they shrink as the zone number rises. The wedge chart plots the same limits as $f_s/B$ against $f_H/B$: the allowed rates are the wedges between each zone’s solid and dashed lines.</p>`,
    },
    {
      title: 'Solving on this page',
      html: `<p><strong>Baseband:</strong> the attenuation at $f_s - f_{max}$ is the analysis. Click ◎ on the filter order for the smallest whole order that meets the attenuation (the exact value is shown), on the sample rate for the lowest rate that order allows, or on the bandwidth for the widest band. Each is a closed-form inverse of the Butterworth formula above, so a solved value fed back reproduces the attenuation. <strong>Bandpass:</strong> the analysis finds the zone of the entered rate and says whether the band fits; ◎ on the sample rate gives the centred rate for the zone you type.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Leave margin.</strong> Filter components drift, and the band-edge loss $A_p$ matters: a 0.1 dB flat band needs roughly one more pole than a 3 dB corner.</li>
<li><strong>Undersampling and jitter.</strong> Clock jitter is set by the analog input frequency, not the alias, and the ADC’s input bandwidth must reach $f_H$ (see the ADC SNR and clock-jitter pages).</li>
<li><strong>Steeper filters.</strong> Chebyshev and elliptic responses reach the same attenuation with fewer poles; compare them on the <a href="#/signal/digital-filter-order">Digital Filter Order</a> page, and design an analog LC version with the <a href="#/signal/filter-designer">Filter Designer</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. V. Oppenheim and R. W. Schafer, <em>Discrete-Time Signal Processing</em>, 3rd ed., Pearson, 2010, §4.2 (frequency-domain representation of sampling).</li>
<li>W. Kester, “What the Nyquist Criterion Means to Your Sampled Data System Design,” Analog Devices Tutorial MT-002, 2009.</li>
<li>R. G. Vaughan, N. L. Scott and D. R. White, “The theory of bandpass sampling,” <em>IEEE Transactions on Signal Processing</em>, vol. 39, no. 9, pp. 1973–1984, 1991.</li>
<li>R. G. Lyons, <em>Understanding Digital Signal Processing</em>, 3rd ed., Prentice Hall, 2011, §2.3 (bandpass sampling).</li>
<li>M. E. Van Valkenburg, <em>Analog Filter Design</em>, Holt, Rinehart and Winston, 1982 — Butterworth order.</li>
</ul>`,
    },
  ],
};
