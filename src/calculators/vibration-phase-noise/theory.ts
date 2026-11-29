import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Vibration-induced phase noise — how this calculator works',
    lead:
      'A crystal oscillator changes frequency in proportion to the acceleration on it. This page turns the acceleration sensitivity Γ and a sinusoidal or random vibration into the sidebands or phase noise they cause, scaled through any frequency multiplication, compares them with the oscillator’s phase noise at rest, and solves for the Γ, amplitude or vibration PSD a specification allows.',
  },
  sections: [
    {
      title: 'Acceleration sensitivity',
      html: `<p>Acceleration strains the quartz plate and its mount, so the fractional frequency shifts linearly with it:</p>
$$\\frac{\\Delta f}{f_0} = \\vec\\Gamma\\cdot\\vec a$$
<p>$\\Gamma$ is a vector, usually quoted in parts per billion per g; the largest effect is along its direction, with magnitude $|\\Gamma| = \\sqrt{\\Gamma_x^2 + \\Gamma_y^2 + \\Gamma_z^2}$. It is measured statically with a 2 g tip-over test (turning the part upside down) or dynamically on a shaker. AT-cut crystals are typically 1–5 ppb/g, good SC-cut OCXOs 0.1–1 ppb/g. Near a mechanical resonance of the mount the effective Γ is multiplied by the resonance’s Q.</p>`,
    },
    {
      title: 'Sinusoidal vibration: sidebands',
      html: `<p>A vibration $a(t) = A\\sin(2\\pi f_v t)$ frequency-modulates the carrier with peak deviation $\\Delta f = \\Gamma A f_0$ and modulation index $\\beta = \\Delta f / f_v$. The spectrum has sidebands at $\\pm n f_v$ of relative amplitude $J_n(\\beta)$. For the usual small index, the first pair is</p>
$$\\mathcal{L}(f_v) = 20\\log_{10}\\frac{\\Gamma A f_0}{2 f_v}\\quad \\mathrm{dBc}$$
<p>For example 200 MHz, 1 ppb/g and 1 g at 100 Hz give −60 dBc at ±100 Hz. The level falls 20 dB per decade of vibration frequency, so low-frequency vibration (fans, rotors) is the hardest. Above an index of about 0.2 the small-index form drifts from the exact $20\\log_{10}|J_1(\\beta)|$, and the page lists the exact Bessel sidebands up to the fifth.</p>`,
    },
    {
      title: 'Random vibration: phase noise',
      html: `<p>Random vibration is described by its one-sided acceleration PSD $G(f)$ in g²/Hz. The frequency fluctuations then have a PSD $(\\Gamma f_0)^2 G(f)$; dividing by $f^2$ turns frequency into phase, and $\\mathcal{L} = S_\\varphi/2$:</p>
$$S_\\varphi(f) = \\frac{(\\Gamma f_0)^2\\,G(f)}{f^2}$$
$$\\mathcal{L}(f) = 20\\log_{10}\\frac{\\Gamma f_0\\sqrt{2\\,G(f)}}{2f}\\quad \\mathrm{dBc/Hz}$$
<p>A flat PSD therefore gives phase noise falling 20 dB per decade across the vibration band, and none outside it. With 10 MHz, 1 ppb/g and 0.1 g²/Hz this is −53 dBc/Hz at 1 Hz and −73 dBc/Hz at 10 Hz. The page reads it at the offset you choose, gives the vibration’s g rms, and integrates the phase over the whole band, $\\sigma_\\varphi^2 = (\\Gamma f_0)^2\\int G/f^2\\,df$, which is exact for a profile of straight log-log segments. That phase is turned into time jitter with $\\sigma_t = \\sigma_\\varphi/(2\\pi f_0)$; for a sine it is $\\beta/\\sqrt2$.</p>`,
    },
    {
      title: 'Frequency multiplication and comparison',
      html: `<p>Multiplying the frequency by $N$ (a multiplier chain, or a PLL inside its loop bandwidth) multiplies the phase deviation by $N$, so every level rises by $20\\log_{10}N$: a 100 MHz reference multiplied to 10 GHz gains 40 dB. The time jitter stays the same. The static phase noise you enter is scaled the same way, and the total under vibration is the power sum of the two. Note that the vibration level does not depend on how quiet the oscillator is at rest: two parts with the same Γ degrade to the same level.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>The vibration level is the result by default. Type a specification for it and click ◎ on another quantity; each is an exact inverse of the same equation:</p>
<ul>
<li>g-sensitivity: the largest Γ that meets the sideband or phase-noise level;</li>
<li>sine amplitude: the largest acceleration at $f_v$;</li>
<li>flat PSD: the largest acceleration density, read at the offset $f_m$.</li>
</ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Vibration isolators lower $G(f)$ above their own resonance but amplify it near it; enter the PSD the oscillator really sees.</li>
<li>Measure or ask for Γ over frequency: datasheet values are often the static 2 g tip-over figure, which misses mount resonances.</li>
<li>A PLL cleans the noise outside its loop bandwidth only if its own VCO is less sensitive; vibration inside the bandwidth passes through with the $20\\log_{10}N$ gain.</li>
<li>For the jitter of a whole phase-noise profile, use the <a href="#/rf/phase-noise-to-jitter">phase noise to jitter</a> page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>R. L. Filler, “The acceleration sensitivity of quartz crystal oscillators: a review”, <em>IEEE Trans. Ultrason., Ferroelect., Freq. Contr.</em> 35(3), 297–305, 1988.</li>
<li>CTS Corporation, <em>Vibration Induced Phase Noise in Quartz Oscillators</em>, technical paper (sinusoidal sidebands, eq. 1 and the 200 MHz example; random-vibration phase noise and the 10 MHz, 0.1 g²/Hz table; mount resonance example).</li>
<li>M. Abramowitz and I. A. Stegun, <em>Handbook of Mathematical Functions</em>, 1964, §9.1 (Bessel functions).</li>
</ol>`,
    },
  ],
};
