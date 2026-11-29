import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Quantization noise — how this calculator works',
    lead:
      'Rounding a continuous signal to 2^N levels leaves an error that, for a busy signal, behaves like white noise of power q²/12. This page works out that noise, the signal-to-quantization-noise ratio for sines and for signals with other crest factors (including the clipping that a Gaussian signal cannot avoid), its spectral density, and what dither costs and buys. It solves for the bits or the input level a target SNR needs.',
  },
  sections: [
    {
      title: 'The step and the noise q²/12',
      html: `<p>A quantizer spanning a full-scale range $V_{FS}$ (peak-to-peak) with $N$ bits has a step</p>
$$q = \\frac{V_{FS}}{2^N}$$
<p>(some datasheets use $V_{FS}/(2^N-1)$; the difference is negligible above a few bits). With rounding, the error $\\varepsilon = Q(x) - x$ lies in $\\pm q/2$. When the signal moves across many steps between samples, $\\varepsilon$ is spread evenly over that interval, so</p>
$$\\sigma_q^2 = \\frac{1}{q}\\int_{-q/2}^{q/2}\\varepsilon^2\\,d\\varepsilon = \\frac{q^2}{12},\\qquad \\sigma_q = \\frac{q}{\\sqrt{12}} \\approx 0.289\\ \\text{LSB}$$
<p>(Bennett 1948). The noise is white from DC to $f_s/2$, so its density is $e_q = q/\\sqrt{6 f_s}$ V/√Hz; a higher sample rate spreads the same power more thinly. Filtering to a narrower band and noise shaping are covered on the <a href="#/signal/oversampling-snr">oversampling SNR</a> page.</p>`,
    },
    {
      title: 'SQNR and the crest factor',
      html: `<p>A full-scale sine has amplitude $V_{FS}/2$ and rms $V_{FS}/(2\\sqrt2)$, which gives the familiar result (Kester, MT-001)</p>
$$\\mathrm{SQNR} = 10\\log_{10}\\frac{V_{FS}^2/8}{q^2/12} = 6.02N + 1.76\\ \\text{dB}$$
<p>This page states the input level $L$ as the signal’s rms relative to that full-scale sine (dBFS). Because the noise does not depend on the signal, any signal that does not clip has $\\mathrm{SQNR} = 6.02N + 1.76 + L$. What changes from one signal to another is how far up $L$ can go: with crest factor $\\mathrm{CF} = V_{pk}/V_{rms}$, the peaks reach full scale at</p>
$$L_{clip} = 20\\log_{10}\\frac{\\sqrt2}{\\mathrm{CF}},\\qquad \\mathrm{SQNR}_{pk} = 6.02N + 4.77 - 20\\log_{10}\\mathrm{CF}$$
<p>so a square wave (CF = 1) reaches 6.02N + 4.77 dB, a triangle (CF = √3) 6.02N dB, and a signal with a 10 dB crest factor 6.02N − 5.23 dB (Jayant & Noll, ch. 4).</p>`,
    },
    {
      title: 'Clipping and Gaussian loading',
      html: `<p>Above full scale the part of the signal beyond $\\pm V = \\pm V_{FS}/2$ is cut off. The error power that adds is $E[(|x|-V)^2;\\ |x|>V]$, integrated over the signal’s amplitude distribution: for a sine of amplitude $A$, with $\\theta_0 = \\arcsin(V/A)$,</p>
$$P_{clip} = \\tfrac{2}{\\pi}\\Big[A^2\\big(\\tfrac{\\pi}{4} - \\tfrac{\\theta_0}{2} + \\tfrac{\\sin 2\\theta_0}{4}\\big) - 2AV\\cos\\theta_0 + V^2\\big(\\tfrac{\\pi}{2}-\\theta_0\\big)\\Big]$$
<p>$(A-V)^3/(3A)$ for a triangle and $(A-V)^2$ for a square wave. A Gaussian signal (OFDM, multi-carrier, noise, much audio) has no peak at all: with loading factor $k = V/\\sigma$,</p>
$$P_{clip} = 2\\sigma^2\\big[(1+k^2)\\,Q(k) - k\\,\\varphi(k)\\big]$$
<p>where $\\varphi$ is the standard normal density and $Q$ its upper tail (Jayant & Noll, ch. 4). Raising the level improves the SQNR 1 dB per dB until the clipping error, which grows very fast, takes over: the SNR-vs-level graph has a peak. For a Gaussian signal it sits at a loading factor of roughly 3.5–4.5 σ, rising slowly with $N$; that is why converters for OFDM run 10–13 dB below full scale.</p>`,
    },
    {
      title: 'Dither: added noise, linearised quantizer',
      html: `<p>For a small or periodic signal the error is not noise at all but a deterministic function of the input: harmonics and idle tones. Adding a random dither $\\nu$ before the quantizer (non-subtractive dither) breaks that link (Schuchman 1964; Lipshitz, Wannamaker & Vanderkooy 1992; Gray & Stockham 1993). The total error’s conditional moments depend on the dither’s characteristic function $\\Phi_\\nu$ at multiples of $1/q$:</p>
<ul>
<li><strong>RPDF</strong> (uniform, 1 LSB p-p, variance $q^2/12$): $\\Phi_\\nu(k/q) = 0$, so the mean error is zero for every input and the quantizer is linear on average. The error power still depends on the input (between 0 and $q^2/4$): noise modulation. Total power $q^2/6$, 3.01 dB worse.</li>
<li><strong>TPDF</strong> (triangular, 2 LSB p-p, variance $q^2/6$): both the mean and the power of the error are independent of the input. Total power $q^2/4$, 4.77 dB worse. This is the usual choice for audio.</li>
<li><strong>Gaussian</strong> with rms $\\sigma$: the mean-error ripple falls as $\\tfrac{1}{\\pi}e^{-2\\pi^2\\sigma^2/q^2}$, 0.23 % of an LSB (peak) at σ = 0.5 LSB, so it is nearly but not exactly linearising.</li>
</ul>
<p>In the drawing’s equivalent model the clipping error $c$ is a third additive term; it is negligible until the peaks reach full scale. The third graph shows $E[\\varepsilon\\,|\\,x]$ and the rms error at each input, exactly from the probability of each output level: flat lines mean an error independent of the signal. Subtractive dither (removed again after the quantizer) costs nothing in SNR but needs the dither sequence at the output, and is not modelled.</p>`,
    },
    {
      title: 'Solving for bits or level',
      html: `<p>Give a target SNR and click ◎ on the resolution or the input level. Every noise term except clipping scales with $q^2$, so the bits come out in closed form, rounded up to a whole bit (the exact value is in the note). The level is found by bracketed root finding over −300…+30 dBFS; since the SNR rises and then falls once the peaks clip, the page returns the lowest level that meets the target and notes the other one.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Real converters are worse.</strong> Thermal noise, DNL, jitter and distortion usually exceed q²/12 by several dB; the <a href="#/signal/adc-snr">ADC SNR</a> page builds that budget.</li>
<li><strong>Leave headroom.</strong> Peaks above full scale clip hard; a sine is usually run at −1 dBFS and a multicarrier signal 10–13 dB down.</li>
<li><strong>q²/12 needs a busy signal.</strong> Below a few LSB rms, or for a signal locked to the sample rate, the error is distortion; dither makes it noise again.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>W. R. Bennett, “Spectra of Quantized Signals,” <em>Bell System Technical Journal</em>, vol. 27, pp. 446–472, 1948.</li>
<li>W. Kester, “Taking the Mystery out of the Infamous Formula, ‘SNR = 6.02N + 1.76dB’…,” Analog Devices Tutorial MT-001, 2009.</li>
<li>N. S. Jayant and P. Noll, <em>Digital Coding of Waveforms</em>, Prentice-Hall, 1984, ch. 4 (uniform quantization, loading factor, overload noise).</li>
<li>L. Schuchman, “Dither Signals and Their Effect on Quantization Noise,” <em>IEEE Trans. Communication Technology</em>, vol. 12, pp. 162–165, 1964.</li>
<li>S. P. Lipshitz, R. A. Wannamaker and J. Vanderkooy, “Quantization and Dither: A Theoretical Survey,” <em>J. Audio Eng. Soc.</em>, vol. 40, no. 5, pp. 355–375, 1992.</li>
<li>R. M. Gray and T. G. Stockham, “Dithered Quantizers,” <em>IEEE Trans. Information Theory</em>, vol. 39, no. 3, pp. 805–812, 1993.</li>
</ul>`,
    },
  ],
};
