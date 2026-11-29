import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'FM modulation index — how this calculator works',
    lead:
      'A tone that frequency-modulates a carrier produces an infinite set of spectral lines spaced by the tone frequency, with amplitudes given by Bessel functions of the modulation index. This page computes the index, the lines, Carson’s bandwidth and the bandwidths that hold the significant lines or 99 % of the power, the carrier nulls used to calibrate deviation, and the above-threshold noise advantage of FM.',
  },
  sections: [
    {
      title: 'Modulation index and line spectrum',
      html: `<p>With peak deviation $\\Delta f$ and tone frequency $f_m$ the phase swings by $\\beta = \\Delta f/f_m$ radians:</p>
$$s(t) = A\\cos\\left(2\\pi f_c t + \\beta\\sin 2\\pi f_m t\\right) = A\\sum_{n=-\\infty}^{\\infty} J_n(\\beta)\\cos 2\\pi (f_c + n f_m) t$$
<p>(Haykin §2.7; Proakis &amp; Salehi §3.3). The line at $f_c + nf_m$ has amplitude $J_n(\\beta)$ relative to the unmodulated carrier, and $J_{-n} = (-1)^n J_n$. The envelope is constant, so $\\sum J_n^2 = 1$: modulation does not change the transmitted power, it moves it from the carrier into the sidebands. The carrier share is $J_0^2(\\beta)$; it vanishes at the zeros of $J_0$, $\\beta = 2.4048,\\ 5.5201,\\ 8.6537,\\ldots$ (Abramowitz &amp; Stegun Table 9.5).</p>
<p>$J_n(\\beta)$ is computed by Miller’s downward recurrence $J_{k-1} = (2k/\\beta)J_k - J_{k+1}$, normalised with $J_0 + 2\\sum J_{2k} = 1$ (A&amp;S 9.1.27, 9.1.46), which is accurate to about $10^{-14}$ for every order and index used here; a power series is used below $\\beta = 1$.</p>`,
    },
    {
      title: 'Bandwidth',
      html: `<p>Carson’s rule</p>
$$B_C = 2(\\Delta f + f_m) = 2f_m(\\beta + 1)$$
<p>holds about 98 % of the power for a tone. The Bessel bandwidth counts the lines that matter: $B_{\\varepsilon} = 2n_{max}f_m$ with $n_{max}$ the highest order with $|J_n(\\beta)| \\ge \\varepsilon$; the usual choice is $\\varepsilon = 1\\,\\%$ (−40 dB), and a smaller threshold is needed for adjacent-channel work. The 99 % power bandwidth is the narrowest $\\pm n f_m$ that holds 99 % of the power, the occupied-bandwidth definition of radio regulations. For $\\beta \\ll 1$ (narrow-band FM) only $J_1 \\approx \\beta/2$ matters and $B \\approx 2f_m$; for $\\beta \\gg 1$ the bandwidth approaches $2\\Delta f$.</p>`,
    },
    {
      title: 'Deviation calibration with a carrier null',
      html: `<p>A spectrum analyser shows the carrier line disappear exactly when $J_0(\\beta) = 0$. Modulate with a known tone, raise the level from zero and count the nulls: at the $k$-th null the deviation is $\\Delta f = \\beta_k f_m$. With a 1 kHz tone the first null is at ±2.405 kHz; to check ±5 kHz at the first null use $f_m = 5/2.4048 = 2.079$ kHz. The first-sideband nulls ($J_1 = 0$ at 3.8317, 7.0156…) give a second check.</p>`,
    },
    {
      title: 'Noise advantage',
      html: `<p>Above the FM threshold (carrier-to-noise ratio above about 10 dB in the Carson bandwidth) a discriminator gives, for a tone,</p>
$$\\left(\\frac{S}{N}\\right)_o = \\frac{3}{2}\\beta^2\\left(\\frac{S}{N}\\right)_b, \\qquad \\left(\\frac{S}{N}\\right)_b = \\frac{P_R}{N_0 W}$$
<p>(Proakis &amp; Salehi §5.3.2): the gain over baseband (or DSB-SC) transmission with the same received power and noise density. Relative to the CNR in the Carson bandwidth $2(\\beta + 1)W$ the gain is $3\\beta^2(\\beta + 1)$. Below threshold, clicks appear and the output SNR collapses. Pre-emphasis and de-emphasis (75 µs in the Americas, 50 µs elsewhere) add a further gain that is not included.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Press ◎ on the index (from the deviation and the tone), on the deviation (for an index, for example a carrier null) or on the tone frequency (for an index at a given deviation). The relation $\\beta = \\Delta f/f_m$ inverts in closed form; the spectrum is then evaluated at that index.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>Use the highest audio frequency for $f_m$: a lower tone at the same deviation has a larger β but a narrower spectrum (the bandwidth tends to $2\\Delta f$).</li>
<li>Broadcast FM: ±75 kHz is 100 % modulation and the channels are on a 200 kHz raster (100 kHz in some regions); mono audio reaches 15 kHz, a stereo multiplex signal 53 kHz (and RDS 57 kHz), which widens the real spectrum beyond the tone estimate.</li>
<li>Narrow-band land-mobile FM uses ±5 kHz in 25 kHz channels and about ±2.5 kHz in 12.5 kHz channels, with audio limited to about 3 kHz.</li>
<li>Real programme material is not a tone: the spectrum is closer to the distribution of the instantaneous frequency, and the 99 % bandwidth of speech is usually below the tone value.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>S. Haykin, <i>Communication Systems</i>, 4th ed., Wiley, 2001, §2.7 (FM spectrum, Carson’s rule).</li>
<li>J. G. Proakis, M. Salehi, <i>Communication Systems Engineering</i>, 2nd ed., Prentice Hall, 2002, §3.3 (angle modulation) and §5.3 (FM noise, threshold).</li>
<li>B. P. Lathi, Z. Ding, <i>Modern Digital and Analog Communication Systems</i>, 4th ed., Oxford University Press, 2009, §5.2.</li>
<li>M. Abramowitz, I. A. Stegun, <i>Handbook of Mathematical Functions</i>, NBS AMS 55, 1964, §9.1 (Bessel recurrences) and Table 9.5 (zeros of J₀, J₁).</li>
<li>47 CFR §73.310 (FM broadcast: 100 % modulation is ±75 kHz).</li></ul>`,
    },
  ],
};
