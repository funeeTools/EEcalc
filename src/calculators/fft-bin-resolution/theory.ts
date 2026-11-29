import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'FFT resolution and windows — how this calculator works',
    lead:
      'An N-point FFT of a signal sampled at f_s splits 0…f_s/2 into bins f_s/N apart, and a record T = N/f_s long can resolve nothing finer than 1/T. The window applied to the record then decides how wide each tone really looks, how much it leaks into its neighbours and how much its amplitude is in error between bins. This page gives the bin width and record time (or the N or f_s a target needs), the window’s figures of merit, the noise floor per bin and the frequency that puts a whole, prime number of cycles in the record.',
  },
  sections: [
    {
      title: 'Bins and record length',
      html: `<p>The FFT of $N$ samples at $f_s$ has bins at $k\\,\\Delta f$ with</p>
$$\\Delta f = \\frac{f_s}{N} = \\frac{1}{T},\\qquad T = \\frac{N}{f_s}$$
<p>Only the record length matters for resolution: sampling faster with the same $T$ adds bins at higher frequencies, not finer ones. A finer grid can be had by zero-padding, but that interpolates the same spectrum and does not separate closer tones.</p>`,
    },
    {
      title: 'Windows and their figures of merit',
      html: `<p>The record is multiplied by a window $w_j$, and every tone in the spectrum takes the shape of the window’s transform. The windows here are cosine sums, $w_j = \\sum_k (-1)^k c_k \\cos(2\\pi k j/N)$; for large $N$ their transform, in bins $b$ and normalised to 1 at the centre, is</p>
$$W(b) = \\frac{1}{c_0}\\Big[c_0\\,\\mathrm{sinc}\\,b + \\sum_{k\\ge1}\\tfrac{c_k}{2}\\big(\\mathrm{sinc}(b-k) + \\mathrm{sinc}(b+k)\\big)\\Big]$$
<p>From it, following Harris (1978):</p>
<ul>
<li><strong>Coherent gain</strong> $c_0/\\sum c_k$: the window’s DC gain; amplitudes are divided by it.</li>
<li><strong>Equivalent noise bandwidth</strong> $\\mathrm{ENBW} = N\\sum w^2/(\\sum w)^2 = (c_0^2 + \\tfrac12\\sum c_k^2)/c_0^2$ bins: how much broadband noise each bin collects.</li>
<li><strong>Scallop loss</strong> $-20\\log_{10}|W(\\tfrac12)|$: the amplitude lost by a tone half-way between two bins, and the <strong>worst-case processing loss</strong>, scallop loss plus $10\\log_{10}\\mathrm{ENBW}$, the worst drop in tone-to-noise ratio.</li>
<li><strong>3 dB and 6 dB widths</strong> of the main lobe. Two tones of equal strength are resolved only when they are at least the 6 dB width apart, because their responses add coherently where they cross (Harris §IV): that is the two-tone resolution on this page.</li>
<li><strong>Highest sidelobe</strong>: how far below a strong tone its leakage stays, which limits how small a nearby spur can be seen.</li>
</ul>
<p>The page computes these from the coefficients. They match Heinzel, Rüdiger and Schilling (2002) to four digits and Harris’s Table I to its two, except four of Harris’s entries (Blackman 3 and 6 dB widths, Blackman-Harris 6 dB width, Hamming scallop loss), where a direct DFT of the window and Heinzel agree with each other but differ from Harris.</p>`,
    },
    {
      title: 'Noise floor per bin',
      html: `<p>A converter’s noise spreads over $0\\ldots f_s/2$, so each of the $N/2$ bins holds $1/(N/2)$ of it. With a full-scale tone as the 0 dBFS reference, the floor of the FFT plot lies (Kester, MT-001)</p>
$$L_{floor} = -\\mathrm{SNR} - 10\\log_{10}\\frac{N}{2} + 10\\log_{10}\\mathrm{ENBW}\\quad\\text{dBFS per bin}$$
<p>The $10\\log_{10}(N/2)$ term is the FFT processing gain: a 12-bit ADC (74 dB SNR) with 4096 points shows a floor near −107 dBFS. This is why a spur far below the converter’s SNR can still be seen in a long FFT — and why the floor of the plot is not the SNR.</p>`,
    },
    {
      title: 'Coherent sampling',
      html: `<p>When the record holds a whole number $M$ of cycles of the tone, the tone falls exactly on bin $M$ and a rectangular window shows no leakage at all. Choosing $M$ prime (and not a factor of $N$) also makes every sample hit a different phase of the waveform, which spreads the quantization error instead of repeating it. The page rounds $f_{in}\\,N/f_s$ to the nearest such prime and gives $f_{coh} = M f_s/N$; set the generator to that frequency, locked to the same reference as the ADC clock.</p>`,
    },
    {
      title: 'Solving on this page',
      html: `<p>With nothing solved, the page computes $\\Delta f$ and $T$ from $f_s$ and $N$. Click ◎ on the FFT length or the sample rate, then type the target as a bin width or a record time (◎ on either picks which one you type). $N$ is rounded up to a whole number, and to a power of two when that switch is on, so the bin width achieved is a little finer than the target; $f_s = N\\,\\Delta f$ is exact.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Choose the window for the job.</strong> Rectangular only with coherent sampling; Hann for general use; Blackman-Harris (−92 dB) to see small spurs beside a strong tone; flat-top for amplitude, accurate to about 0.005 dB anywhere between bins at the cost of a 3.8-bin noise bandwidth.</li>
<li><strong>Averaging</strong> lowers the variance of the noise floor, not its level; overlapping records (50–75 %) recovers data the window throws away.</li>
<li>To size the sample rate and anti-alias filter themselves, see <a href="#/signal/sampling-nyquist">Sampling / Nyquist</a>.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>F. J. Harris, “On the use of windows for harmonic analysis with the discrete Fourier transform,” <em>Proceedings of the IEEE</em>, vol. 66, no. 1, pp. 51–83, 1978.</li>
<li>G. Heinzel, A. Rüdiger and R. Schilling, “Spectrum and spectral density estimation by the Discrete Fourier transform (DFT), including a comprehensive list of window functions and some new flat-top windows,” Max-Planck-Institut für Gravitationsphysik, 2002.</li>
<li>W. Kester, “Taking the Mystery out of the Infamous Formula, ‘SNR = 6.02N + 1.76dB,’ and Why You Should Care,” Analog Devices Tutorial MT-001, 2009.</li>
<li>IEEE Std 1241-2010, <em>IEEE Standard for Terminology and Test Methods for Analog-to-Digital Converters</em> — coherent sampling with relatively prime cycle counts.</li>
<li>R. G. Lyons, <em>Understanding Digital Signal Processing</em>, 3rd ed., Prentice Hall, 2011, ch. 3.</li>
</ul>`,
    },
  ],
};
