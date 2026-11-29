import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Johnson–Nyquist noise — how this calculator works',
    lead:
      'Every resistor at a temperature above absolute zero produces a random voltage from the thermal motion of its charge carriers. This page gives that noise as a density, an rms voltage or current in a bandwidth and an available power, for one resistor or two in series or parallel, into an open circuit, a matched load or a capacitor (the kT/C noise of a sampling capacitor), with the quantum correction where it matters. It solves for the resistance, bandwidth, temperature or capacitance that gives a target noise.',
  },
  sections: [
    {
      title: 'The noise of a resistor',
      html: `<p>Johnson measured it and Nyquist derived it in 1928: a resistor $R$ at temperature $T$ behaves as a noiseless resistor in series with a white noise voltage source of density</p>
$$e_n^2 = 4kTR\\ \\ [\\text{V}^2/\\text{Hz}],\\qquad v_n = \\sqrt{4kTRB}$$
<p>or, equivalently (Norton), a noiseless resistor in parallel with a current source $i_n^2 = 4kT/R$. Here $k = 1.380649\\times10^{-23}$ J/K and $B$ is the noise bandwidth. A 1 kΩ resistor at 300 K gives 4.07 nV/√Hz, so 4.07 µV rms in 1 MHz. Note that the noise is set by $R$ and $T$ only; the resistor type matters only for excess (1/f) noise when DC current flows, which this page does not model.</p>`,
    },
    {
      title: 'Available power: kTB and −174 dBm/Hz',
      html: `<p>Into a matched load $R_L = R$ half the open-circuit voltage appears across the load, and the power delivered is</p>
$$P_n = \\frac{(v_n/2)^2}{R} = kTB$$
<p>independent of $R$. At the reference $T_0 = 290$ K, $kT_0 = 4.00\\times10^{-21}$ W/Hz = −173.98 dBm/Hz: the familiar −174 dBm/Hz floor of every receiver noise calculation, and the reference of the noise figure (see the <a href="#/signal/snr-calculator">SNR calculator</a>).</p>`,
    },
    {
      title: 'Resistors in series and in parallel',
      html: `<p>The noise of different resistors is uncorrelated, so powers add. In series the voltage densities add in power, $e^2 = 4kT(R_1 + R_2)$; in parallel the current densities add, $i^2 = 4kT(1/R_1 + 1/R_2)$. Either way a network of resistors at one temperature has exactly the noise of its equivalent resistance, as the second law requires. The page also shows each resistor’s own density and its share at the terminals (in parallel each source is divided down by the other resistor).</p>`,
    },
    {
      title: 'kT/C: the noise on a capacitor',
      html: `<p>When the resistor drives a capacitor, the RC low-pass shapes the spectrum to $4kTR/(1+(2\\pi fRC)^2)$. Integrated from 0 to $B$:</p>
$$v_n^2 = \\frac{2kT}{\\pi C}\\arctan(2\\pi RCB)\\ \\xrightarrow{B\\to\\infty}\\ \\frac{kT}{C}$$
<p>The resistance cancels: a larger $R$ makes more noise but narrows the band, the noise bandwidth being $1/(4RC)$. That is why a switched-capacitor sampler or an image-sensor pixel, once its switch opens, holds a random voltage of rms $\\sqrt{kT/C}$ (64 µV for 1 pF at 300 K), a charge of $\\sqrt{kTC}$ (400 e⁻). It also means no resistance or bandwidth can give more noise across $C$ than $\\sqrt{kT/C}$: the page reports a target above that as impossible.</p>`,
    },
    {
      title: 'The quantum (Planck) correction',
      html: `<p>Nyquist’s derivation counts the energy per mode of a transmission line; with quantum statistics $kT$ is replaced by the mean energy of a harmonic oscillator,</p>
$$kT \;\\to\; \\frac{hf}{e^{hf/kT}-1}$$
<p>so the noise is white only up to about $kT/h$ — 6 THz at 290 K, but 21 GHz at 1 K and 0.4 GHz at 20 mK. Integrated over 0…$B$ the classical result is multiplied by $D(X)/X$ with $X = hB/kT$ and $D(X) = \\int_0^X x/(e^x-1)\\,dx$, which this page evaluates exactly (Bernoulli series and exponential tail). The available power into a matched load is therefore $kTB\,D(X)/X$, and the page always gives it in this form (it equals $kTB$ to rounding outside the quantum regime). Callen and Welton’s fluctuation–dissipation theorem (1951) gives the symmetrized voltage spectral density $S_v = 4R\,hf\,\big(\tfrac12 + 1/(e^{hf/kT}-1)\big) = 2R\,hf\coth(hf/2kT)$, which includes a zero-point term $hf/2$ per hertz. That term delivers no power to a load (a resistor at 0 K cannot heat another one); it shows up only as part of a linear amplifier’s quantum limit. It is therefore shown only as that labelled density, never in a power or a load voltage. The Planck-corrected $v_n$, the symmetrized density and a warning appear when the correction exceeds 0.05 %; the solves use the classical formula.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Type the target as an rms voltage or a density and click ◎ on the unknown. The noise rises monotonically with $R$, $T$ and $B$ and falls with $C$, so each solve is a single bracketed root (Brent) on the same forward equations. The density does not depend on $B$ or $C$, so solving those switches the target to the rms voltage. With two resistors the first one is solved; the second bounds the answer (a series pair is noisier than $R_2$ alone, a parallel pair quieter).</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Use the noise bandwidth</strong> of the measurement, not the 3 dB bandwidth (1.57× for one pole).</li>
<li><strong>Low-noise front ends</strong> keep source and feedback resistors small: 50 Ω is 0.9 nV/√Hz, comparable to a good op-amp’s voltage noise.</li>
<li><strong>Cooling</strong> lowers the density as √T: 77 K gains 5.8 dB over 290 K, 4.2 K gains 18.4 dB.</li>
<li><strong>Not modelled:</strong> excess (1/f) and shot noise, and the noise of amplifiers; add those on the SNR page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>J. B. Johnson, “Thermal Agitation of Electricity in Conductors,” <em>Physical Review</em>, vol. 32, pp. 97–109, 1928.</li>
<li>H. Nyquist, “Thermal Agitation of Electric Charge in Conductors,” <em>Physical Review</em>, vol. 32, pp. 110–113, 1928.</li>
<li>H. B. Callen and T. A. Welton, “Irreversibility and Generalized Noise,” <em>Physical Review</em>, vol. 83, pp. 34–40, 1951.</li>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §10.1 (noise in microwave circuits, kTB).</li>
<li>P. R. Gray, P. J. Hurst, S. H. Lewis and R. G. Meyer, <em>Analysis and Design of Analog Integrated Circuits</em>, 5th ed., Wiley, 2009, ch. 11 (noise; kT/C).</li>
</ul>`,
    },
  ],
};
