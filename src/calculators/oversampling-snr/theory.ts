import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Oversampling and noise shaping — how this calculator works',
    lead:
      'Sampling faster than the signal needs spreads the quantization noise over a wider band, and a delta-sigma (ΔΣ) loop pushes most of it out of the signal band altogether; a decimation filter then removes it. This page uses the standard linear model of an L-th order modulator to give the in-band SQNR and ENOB, and solves for the oversampling ratio, the order or the quantizer bits a target resolution needs, with the clock or bandwidth that goes with it.',
  },
  sections: [
    {
      title: 'Plain oversampling',
      html: `<p>A quantizer’s error is taken as white noise of power $q^2/12$ spread over $0\\ldots f_s/2$ (see the <a href="#/signal/quantization-noise">quantization noise</a> page). With the oversampling ratio</p>
$$\\mathrm{OSR} = \\frac{f_s}{2 f_B}$$
<p>a filter that keeps only $0\\ldots f_B$ keeps $1/\\mathrm{OSR}$ of the noise: $+10\\log_{10}\\mathrm{OSR}$ dB, 3 dB or half a bit per doubling (Kester, MT-001). The <a href="#/signal/adc-snr">ADC SNR</a> page applies the same processing gain to thermal and jitter noise. The noise must be genuinely random for this to hold; for slow or periodic signals that takes dither.</p>`,
    },
    {
      title: 'Noise shaping in a ΔΣ modulator',
      html: `<p>Putting the quantizer inside a feedback loop with $L$ integrators gives, in the linear model, $Y(z) = z^{-L}X(z) + \\mathrm{NTF}(z)E(z)$ with the pure-differentiator noise transfer function</p>
$$\\mathrm{NTF}(z) = (1 - z^{-1})^L,\\qquad |\\mathrm{NTF}(e^{j2\\pi f/f_s})| = \\big(2\\sin(\\pi f/f_s)\\big)^L$$
<p>The noise is suppressed near DC and amplified, up to $2^L$, near $f_s/2$. Integrating $|\\mathrm{NTF}|^2$ over the signal band with $\\sin x \\approx x$ gives, for a full-scale sine (Schreier & Temes, §2.2–2.3)</p>
$$\\mathrm{SQNR} = 6.02N + 1.76 - 10\\log_{10}\\frac{\\pi^{2L}}{2L+1} + (2L+1)\\,10\\log_{10}\\mathrm{OSR}\\ \\ \\text{dB}$$
<p><strong>Full scale.</strong> The $6.02N + 1.76$ term assumes a sine of peak $2^{N-1}q$, the full scale of an $N$-bit ADC. A ΔΣ loop cannot follow an input beyond the feedback DAC’s outer levels $\pm(2^N-1)q/2$, so this page refers 0 dBFS to the DAC reference and adds $20\log_{10}\big((2^N-1)/2^N\big)$: −6.02 dB for a single bit, −2.50 dB for 2 bits, −1.16 dB for 3. For a 1-bit quantizer this gives the binary forms $\mathrm{SQNR} = 30\log_{10}\mathrm{OSR} - 3.4$ dB for MOD1 and $50\log_{10}\mathrm{OSR} - 11.1$ dB for MOD2 (Schreier & Temes, ch. 2). The textbook-form value is listed beside it for comparison. Plain oversampling ($L = 0$) has no loop and keeps the ADC convention.</p>
<p>Each doubling of the OSR now gains $(2L+1)\\times 3.01$ dB: 9 dB for first order, 15 dB for second. The middle term is the price: about 5.2 dB for $L = 1$, 12.9 dB for $L = 2$, rising by roughly 10 dB per order, so at a low OSR more shaping does not pay. The page also integrates the exact $(2\\sin)^{2L}$ and warns where the small-angle formula is more than 0.5 dB off.</p>`,
    },
    {
      title: 'Limits of the formula',
      html: `<ul>
<li><strong>Stability.</strong> With a single-bit quantizer the pure $(1-z^{-1})^L$ NTF is only stable for $L \\le 2$. Higher-order single-bit designs use an NTF with zeros spread over the band and an out-of-band gain limited to about 1.5, which costs a good part of the predicted SQNR; this formula is then an upper bound.</li>
<li><strong>Maximum stable amplitude.</strong> Single-bit loops overload a few dB below full scale, so the peak SQNR is reached at their MSA, not at 0 dBFS; enter it as the input level.</li>
<li><strong>Linear model.</strong> The error is taken as white and independent of the signal. A first-order loop with DC or slow inputs produces idle tones that this model does not show.</li>
</ul>`,
    },
    {
      title: 'Decimation',
      html: `<p>The modulator output at $f_s$ is filtered and decimated by OSR to $f_{out} = 2f_B$. A sinc$^K$ (CIC) first stage with $K = L+1$ is the usual choice because its zeros fall on the bands that alias; its integrators need a register width of $N + K\\log_2\\mathrm{OSR}$ bits (Hogenauer 1981). The output word must carry the in-band resolution, at least $\\lceil\\mathrm{ENOB}\\rceil$ bits. The Tables tab lists the bands $k f_{out} \\pm f_B$ that fold onto the signal band and how much shaped noise each holds relative to the in-band noise: the decimation filter must suppress each by more than that, with margin.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Give the target as SQNR or ENOB and click ◎ on the unknown. The OSR follows in closed form from the formula; the quantizer bits are rounded up to a whole bit; the order is the lowest of 0–8 that meets the target (the SQNR is not monotonic in $L$ at a low OSR, so the page says which order would be best when none is enough). Enter the signal band or the modulator clock: the other follows from $f_s = 2\\,\\mathrm{OSR}\\,f_B$ and is shown green; click it to make it the given one.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. Schreier and G. C. Temes, <em>Understanding Delta-Sigma Data Converters</em>, IEEE Press / Wiley, 2005, ch. 2 (2nd ed. with S. Pavan, 2017).</li>
<li>W. Kester, “Taking the Mystery out of the Infamous Formula, ‘SNR = 6.02N + 1.76dB’…,” Analog Devices Tutorial MT-001, 2009 (processing gain).</li>
<li>W. Kester, “ADC Architectures III: Sigma-Delta ADC Basics,” Analog Devices Tutorial MT-022, 2009.</li>
<li>E. B. Hogenauer, “An Economical Class of Digital Filters for Decimation and Interpolation,” <em>IEEE Trans. Acoustics, Speech, and Signal Processing</em>, vol. 29, no. 2, pp. 155–162, 1981.</li>
</ul>`,
    },
  ],
};
