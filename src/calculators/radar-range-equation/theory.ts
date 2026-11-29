import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Radar range equation — how this calculator works',
    lead:
      'The radar range equation balances the echo from a target against the receiver noise. This page evaluates the monostatic form with transmit power, antenna gain, wavelength, radar cross section, noise figure or system temperature, bandwidth or pulse width and losses; adds coherent or non-coherent pulse integration; finds the SNR a detector needs from P_d and P_fa with Albersheim’s equation; and solves for the maximum range, the power, the smallest cross section or the SNR at a range.',
  },
  sections: [
    {
      title: 'The equation',
      html: `<p>A transmitter of peak power $P_t$ and antenna gain $G_t$ produces the power density $P_t G_t / 4\\pi R^2$ at the target. The target intercepts and re-radiates as if it had the area $\\sigma$ (its radar cross section), and the echo spreads again over $4\\pi R^2$ on the way back, where an antenna of effective area $G_r\\lambda^2/4\\pi$ collects it. Dividing by the noise power $k T_s B$ and the losses $L_s$ gives the single-pulse SNR (Skolnik ch. 2, Richards ch. 2):</p>
$$\\text{SNR}_1 = \\frac{P_t\\,G_t\\,G_r\\,\\lambda^2\\,\\sigma}{(4\\pi)^3\\,R^4\\,k\\,T_s\\,B\\,L_s}$$
<p>With a noise figure $F_n$ the system temperature is $T_s = T_0 F_n$, $T_0 = 290$ K (an antenna looking at a 290 K scene). A matched filter has a noise bandwidth $B \\approx 1/\\tau$, so the SNR becomes the pulse energy over the noise density, $P_t\\tau / kT_s$ times the geometry: that is why a long or compressed pulse helps as much as more power. The fourth-power law makes range expensive: 12 dB more SNR — 16 times the power or the cross section — only doubles the range.</p>`,
    },
    {
      title: 'Pulse integration',
      html: `<p>Adding $N$ pulses before the detection decision raises the SNR. <strong>Coherently</strong> (in phase, e.g. a Doppler FFT or the chirp sequence of an FMCW radar) the signal adds as $N$ and the noise power as $N$, so the gain is exactly $N$ ($10\\log_{10}N$ dB). <strong>Non-coherently</strong> (after the envelope detector) the gain is less and depends on $P_d$ and $P_{fa}$; the page takes it from Albersheim’s equation as the difference between the single-pulse SNR needed for one pulse and for $N$ pulses. For ten pulses at $P_d = 0.9$, $P_{fa} = 10^{-6}$ it is about 8.1 dB instead of 10 dB.</p>`,
    },
    {
      title: 'SNR needed for detection: Albersheim’s equation',
      html: `<p>For a steady (non-fluctuating) target, a linear envelope detector and $N$ non-coherently integrated pulses, Albersheim’s closed-form fit to Robertson’s detection curves gives the single-pulse SNR needed:</p>
$$A = \\ln\\frac{0.62}{P_{fa}},\\quad B = \\ln\\frac{P_d}{1-P_d},\\quad \\text{SNR}_1 = -5\\log_{10}N + \\left(6.2 + \\frac{4.54}{\\sqrt{N + 0.44}}\\right)\\log_{10}\\left(A + 0.12AB + 1.7B\\right)\\ \\text{dB}$$
<p>It is accurate to about 0.2 dB for $10^{-7} \\le P_{fa} \\le 10^{-3}$, $0.1 \\le P_d \\le 0.9$ and $1 \\le N \\le 8096$; the page warns outside that range. $P_d = 0.9$ at $P_{fa} = 10^{-6}$ needs 13.1 dB for one pulse. The fit also inverts for $P_d$, which the page reports at the range you enter. Fluctuating targets (Swerling 1–4) need several dB more for high $P_d$; they are not modelled.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Click ◎ beside the range, the transmit power, the cross section or the SNR to make it the unknown. The equation is a product of powers, so each inversion is exact: $R_{max} = \\big(P_t G_t G_r \\lambda^2\\sigma\\, G_i / ((4\\pi)^3 k T_s B L_s\\, \\text{SNR}_{req})\\big)^{1/4}$, and $P_t$ and $\\sigma$ scale linearly with the SNR needed at the given range. Solving for the SNR gives the value reached at the range $R$; with the P_d/P_fa requirement the page also compares it with the threshold.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Losses add up fast:</strong> transmit and receive lines (1–3 dB each way), radome, beam-shape loss for a scanning beam (about 1.6 dB per plane), signal-processing and CFAR losses (1–3 dB) and atmospheric loss over the two-way path. 6–10 dB in total is a realistic first figure.</li>
<li><strong>Cross sections fluctuate</strong> by 10–20 dB with aspect angle and frequency. The presets are the typical microwave values from O’Donnell’s MIT Lincoln Laboratory lecture table (adapted there from Skolnik), not guarantees.</li>
<li><strong>Eclipsing:</strong> a pulsed monostatic radar cannot receive while it transmits, so targets closer than $c\\tau/2$ are blind; FMCW radars with separate antennas do not have this limit.</li>
<li><strong>Clutter and multipath</strong> (sea, ground, rain) often limit detection more than noise; this page is the noise-limited free-space case.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>M. I. Skolnik, <em>Introduction to Radar Systems</em>, 3rd ed., McGraw-Hill, 2001, ch. 2 (the radar equation, detection of signals in noise, integration).</li>
<li>M. A. Richards, <em>Fundamentals of Radar Signal Processing</em>, 2nd ed., McGraw-Hill, 2014, ch. 2 (radar equation) and ch. 6 (detection, Albersheim’s equation).</li>
<li>W. J. Albersheim, “A closed-form approximation to Robertson’s detection characteristics,” <em>Proceedings of the IEEE</em> 69(7), 1981, p. 839.</li>
<li>R. M. O’Donnell, <em>Radar Systems Engineering</em>, lecture 7 “Radar cross section,” IEEE New Hampshire Section / MIT Lincoln Laboratory, 2010 (table of example cross sections used for the presets).</li>
</ul>`,
    },
  ],
};
