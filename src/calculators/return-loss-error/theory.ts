import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Return-loss measurement error — how this calculator works',
    lead:
      'A return-loss bridge or directional coupler separates the reflected wave from the incident one, but a little of the incident wave always leaks into the detector. That leakage, set by the directivity, adds to the true reflection with an unknown phase, so a scalar or uncorrected reading lies somewhere in a band around the truth. The page gives that band, the worst-case error, the directivity a target error needs and the largest return loss a setup can measure.',
  },
  sections: [
    {
      title: 'The error model',
      html: `<p>The one-port error model of a reflectometer normalised with a short or open (reflection tracking 1) is (Agilent AN 1287-3)</p>
$$\\Gamma_m = E_D + \\frac{\\Gamma}{1 - E_S\\,\\Gamma}$$
<p>where $E_D$ is the directivity error, $|E_D| = d = 10^{-D/20}$, and $E_S$ the source match of the test port, $|E_S| = s = 10^{-M_S/20}$. Nothing is known about the phases, so with $\\rho = |\\Gamma| = 10^{-RL/20}$ the second term has a magnitude between $\\rho/(1+s\\rho)$ and $\\rho/(1-s\\rho)$ and the leakage adds with any phase:</p>
$$|\\Gamma_m|_{max} = d + \\frac{\\rho}{1 - s\\rho},\\qquad |\\Gamma_m|_{min} = \\max\\!\\left(0,\\ \\frac{\\rho}{1+s\\rho} - d,\\ d - \\frac{\\rho}{1-s\\rho}\\right)$$
<p>To first order this is the familiar $\\rho \\pm (d + s\\rho^2)$ of the application notes; the page uses the exact bounds and also shows the first-order value. The measured return loss is $-20\\log_{10}|\\Gamma_m|$ at both ends. The reading errs further on the high side (the device looks better than it is), and when the leakage is as large as the reflection the two can cancel completely: the meter can then show any return loss, which is why the upper limit and the error become ∞.</p>`,
    },
    {
      title: 'The rule of thumb',
      html: `<p>The error depends on how far the directivity is above the return loss being measured, $D - RL$. With source match ignored:</p>
<table><tr><th>D − RL</th><th>reads (dB)</th></tr>
<tr><td>0 dB</td><td>−6.0 … ∞</td></tr><tr><td>6 dB</td><td>−3.5 … +6.0</td></tr><tr><td>10 dB</td><td>−2.4 … +3.3</td></tr><tr><td>20 dB</td><td>−0.83 … +0.92</td></tr><tr><td>30 dB</td><td>−0.27 … +0.28</td></tr></table>
<p>So a 35 dB bridge reads a 20 dB return loss somewhere between about 18.6 and 21.7 dB (−1.4/+1.7 dB), and to measure 30 dB within 1 dB you need roughly 50 dB of directivity, or vector error correction.</p>`,
    },
    {
      title: 'Test cable and adapters',
      html: `<p>A well-matched cable of one-way loss α between the coupler and the device, normalised at its far end, attenuates the device’s reflection by $2\\alpha$ but not the leakage, so it costs $2\\alpha$ of directivity; it also improves the source match the device sees by $2\\alpha$, because the re-reflected wave crosses it twice. An adapter or connector saver at the device adds its own reflection $\\rho_a$ to both the directivity and the source-match terms (worst case). The page applies</p>
$$d_{eff} = 10^{-D/20}\\,10^{2\\alpha/20} + \\rho_a,\\qquad s_{eff} = 10^{-M_S/20}\\,10^{-2\\alpha/20} + \\rho_a$$`,
    },
    {
      title: 'How solve-for works',
      html: `<p>With <strong>worst-case error</strong> as the unknown the page evaluates the bounds directly. For the <strong>directivity needed</strong> it searches 0–200 dB for the directivity at which the larger of the two errors equals your target (Brent’s method on the same bounds), taking the root above which every directivity meets the target. For the <strong>largest measurable return loss</strong> it searches the true return loss the same way and reports the largest one that still meets the target. If even a perfect coupler cannot meet the target, because the source match and the adapter leave too much error, the page says so.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Directivity is specified over a band and degrades at its edges and through any connector at the test port; use the worst value in the band.</li>
<li>The error ripples with frequency as the phase between the leakage and the reflection turns: a “ripple” on a swept return-loss trace with a period set by the electrical distance to the DUT is the directivity at work.</li>
<li>A vector network analyser removes most of $E_D$ and $E_S$ by calibration (short, open, load); the residual directivity after calibration (typically 40–50 dB with a good kit) can be entered here as the directivity.</li>
<li>For the conversions between return loss, VSWR and |Γ| see the <a href="#/rf/vswr-return-loss">VSWR / return loss</a> page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Agilent Technologies, <em>Applying Error Correction to Network Analyzer Measurements</em>, Application Note 1287-3 (one-port error model, directivity and source match).</li>
<li>Agilent Technologies, <em>Exploring the Architectures of Network Analyzers</em>, Application Note 1287-2 (directivity of couplers and bridges).</li>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §7.1 (directional couplers: coupling, directivity, isolation).</li>
</ul>`,
    },
  ],
};
