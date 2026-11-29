import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Phase noise to jitter — how this calculator works',
    lead:
      'The page integrates a single-sideband phase-noise profile over an offset band to get the rms phase error and the rms time jitter of a clock, and the limit that jitter puts on the SNR of an ADC sampling a given input frequency. The profile is a list of datasheet points joined by straight lines on the log-log plot, and each segment is integrated exactly. With a single flat level it also works backwards, from a jitter target to the phase noise allowed.',
  },
  sections: [
    {
      title: 'From ℒ(f) to rms phase and jitter',
      html: `<p>$\\mathcal{L}(f)$ is the noise power in a 1 Hz band at offset $f$ on one side of the carrier, relative to the carrier power. For small phase deviations it is half the spectral density of the phase, $\\mathcal{L}(f) \\approx S_\\varphi(f)/2$, so the phase variance over an offset band $[f_a, f_b]$ counts both sidebands:</p>
$$\\sigma_\\varphi^2 = 2\\int_{f_a}^{f_b} 10^{\\mathcal{L}(f)/10}\\,df \\quad [\\mathrm{rad}^2]$$
$$\\sigma_t = \\frac{\\sigma_\\varphi}{2\\pi f_0}$$
<p>The integrated phase noise $A = 10\\log_{10}\\int 10^{\\mathcal{L}/10} df$ is the single-sideband area in dBc; some documents quote the double-sideband figure $10\\log_{10}\\sigma_\\varphi^2 = A + 3.01$ dB instead, so the page shows both. A clock divided by $N$ keeps its time jitter but gets $20\\log_{10}N$ dB less phase noise; a multiplied one the reverse.</p>`,
    },
    {
      title: 'Integrating a piecewise profile exactly',
      html: `<p>Phase-noise plots are straight lines on log-log axes between corner frequencies (slopes of −30, −20, −10 and 0 dB/decade for flicker FM, white FM, flicker PM and white PM noise). Between two points $(f_1, \\mathcal{L}_1)$ and $(f_2, \\mathcal{L}_2)$ that is a power law</p>
$$S(f) = S_1\\left(\\frac{f}{f_1}\\right)^{b} \\qquad b = \\frac{\\mathcal{L}_2 - \\mathcal{L}_1}{10\\log_{10}(f_2/f_1)}$$
<p>with $S_1 = 10^{\\mathcal{L}_1/10}$, and its integral is closed-form:</p>
$$\\int_{f_1}^{f_2} S\\,df = \\frac{S_1 f_1}{b+1}\\left[\\left(\\frac{f_2}{f_1}\\right)^{b+1} - 1\\right] \\qquad (b \\ne -1)$$
<p>which becomes $S_1 f_1 \\ln(f_2/f_1)$ for a −10 dB/decade segment; the page evaluates it in a form with no cancellation near that slope. The band edges cut segments where they fall, at the level the line has there. Beyond the first and last points the level is held flat; the page warns when the band extends past them, because a real oscillator keeps rising towards the carrier. The table shows each segment’s share of $\\sigma_\\varphi^2$: usually the flat far-out floor dominates a wide band, and the close-in noise a band that starts low.</p>`,
    },
    {
      title: 'Jitter and ADC SNR',
      html: `<p>Sampling a full-scale sine of frequency $f_{in}$ with a clock of rms jitter $\\sigma$ makes an error equal to the slope of the sine times the timing error; its power relative to the signal is $(2\\pi f_{in}\\sigma)^2$:</p>
$$\\mathrm{SNR}_j = -20\\log_{10}\\bigl(2\\pi f_{in}\\sqrt{\\sigma_t^2 + t_{ap}^2}\\bigr)$$
<p>where the ADC’s own aperture jitter $t_{ap}$ adds in root-sum-square. The input frequency matters, not the clock frequency: 100 fs limits the SNR to 84 dB at 100 MHz but to 52 dB at 4 GHz. For the converter’s quantisation and thermal noise combined with jitter see the <a href="#/signal/adc-snr">ADC SNR</a> page; for peak-to-peak jitter at a bit error ratio see <a href="#/protocol/clock-jitter">Clock jitter</a>.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>The rms jitter is the result by default. With one flat level, type a jitter target and click ◎ on the level: the inverse is exact,</p>
$$\\mathcal{L}_0 = 10\\log_{10}\\frac{(2\\pi f_0\\sigma_t)^2}{2\\,(f_b - f_a)}$$
<p>A profile of points has no single level to solve for; the page instead reports the equivalent flat level, the one that would give the same area over the band.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Use the band the receiving system sees: 12 kHz – 20 MHz for SONET/SDH and many Ethernet clocks, the PLL bandwidth to about half the sampling rate for an ADC clock. Jitter below the lower limit is tracked or is wander.</li>
<li>Spurs are lines, not densities: a spur of $S$ dBc adds $2\\cdot10^{S/10}$ rad² to $\\sigma_\\varphi^2$. They are not included here.</li>
<li>Datasheet profiles stop at the instrument’s floor; the buffer and the board often add a higher floor that sets the jitter of a wide band.</li>
<li>The small-angle relation $\\mathcal{L} \\approx S_\\varphi/2$ needs $\\sigma_\\varphi$ well below 1 rad; the page warns above 0.2 rad.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>W. Kester, <em>MT-008: Converting Oscillator Phase Noise to Time Jitter</em>, Analog Devices, 2008.</li>
<li>Texas Instruments, <em>SNAA334: Impact of PLL Jitter to GSPS ADC’s SNR and Performance Optimization</em>, 2020 (phase noise to jitter, eqs 6–10; aperture jitter in RSS, eq. 11; example 1).</li>
<li>IEEE Std 1139-2008, <em>Definitions of Physical Quantities for Fundamental Frequency and Time Metrology — Random Instabilities</em> (definition of ℒ(f)).</li>
<li>B. Brannon, <em>AN-756: Sampled Systems and the Effects of Clock Phase Noise and Jitter</em>, Analog Devices, 2004.</li>
</ol>`,
    },
  ],
};
