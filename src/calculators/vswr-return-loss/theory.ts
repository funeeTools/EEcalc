import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'VSWR and return loss — how this converter works',
    lead:
      'VSWR, reflection coefficient, return loss, mismatch loss and the reflected and delivered power are six ways of stating one number: how much of the incident wave a load sends back. Type any one and the page gives the others, the two resistive loads that produce that reflection, and the mismatch uncertainty when the source is not matched either.',
  },
  sections: [
    {
      title: 'One reflection, six numbers',
      html: `<p>A load $Z_L$ on a line of real characteristic impedance $Z_0$ reflects (Pozar §2.3)</p>
$$\\Gamma = \\frac{Z_L - Z_0}{Z_L + Z_0}$$
<p>The incident and reflected waves add to a standing wave whose envelope swings between $|V^+|(1+|\\Gamma|)$ and $|V^+|(1-|\\Gamma|)$, so</p>
$$\\text{VSWR} = \\frac{V_{max}}{V_{min}} = \\frac{1+|\\Gamma|}{1-|\\Gamma|},\\qquad |\\Gamma| = \\frac{\\text{VSWR}-1}{\\text{VSWR}+1}$$
$$RL = -20\\log_{10}|\\Gamma|\\ \\text{dB},\\qquad ML = -10\\log_{10}\\left(1-|\\Gamma|^2\\right)\\ \\text{dB}$$
<p>The reflected share of the incident power is $|\\Gamma|^2$ and the delivered share $1-|\\Gamma|^2$. Return loss is a positive number of dB; a network analyser shows the same quantity as $S_{11} = -RL$ dB. Mismatch loss is the drop in delivered power compared with a matched load. A purely resistive load gives the reflection $|\\Gamma|$ when $R = Z_0\\cdot\\text{VSWR}$ or $R = Z_0/\\text{VSWR}$: a 75 Ω and a 33.3 Ω load on a 50 Ω line are both VSWR 1.5.</p>`,
    },
    {
      title: 'Mismatch uncertainty',
      html: `<p>When the source is not matched either, the wave the load reflects is partly re-reflected by the source, and the power delivered depends on the phases of both reflections (Pozar §2.6):</p>
$$\\frac{P_L}{P_{Z_0}} = \\frac{1-|\\Gamma_L|^2}{|1-\\Gamma_s\\Gamma_L|^2}$$
<p>where $P_{Z_0}$ is the power the source delivers into a matched load. With the phases unknown, $|1-\\Gamma_s\\Gamma_L|$ lies between $1-|\\Gamma_s||\\Gamma_L|$ and $1+|\\Gamma_s||\\Gamma_L|$, so the power lies between</p>
$$-20\\log_{10}(1+|\\Gamma_s||\\Gamma_L|)\\quad\\text{and}\\quad -20\\log_{10}(1-|\\Gamma_s||\\Gamma_L|)\\ \\text{dB}$$
<p>of its value with a matched source. This is the mismatch uncertainty of power-meter and insertion-loss measurements (Agilent AN 1449-3), often written $20\\log_{10}(1\\pm\\rho_s\\rho_L)$; here each limit carries the sign of the power change. For a source of VSWR 1.3 and a load of VSWR 1.5 it is +0.23/−0.22 dB. The page also gives the mismatch loss against the source’s available power, which uses both $1-|\\Gamma_s|^2$ and $1-|\\Gamma_L|^2$.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the value you typed; the green rows are calculated from it. Click ◎ on a green row to type that form instead. A perfect match has an infinite return loss and a total reflection an infinite VSWR; those boxes then show ∞. The reference impedance matters only for the load resistance. The phase of Γ is not needed for any of these conversions: for complex loads, impedance matching and line transformations use the <a href="#/rf/smith-chart">Smith Chart</a> page.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Common specs: VSWR 2 (RL 9.5 dB, 11 % reflected, 0.51 dB mismatch loss) is a typical antenna limit; VSWR 1.5 (RL 14 dB) a typical amplifier port; a good test port is better than VSWR 1.1 (RL 26 dB).</li>
<li>A cable between a transmitter and a mismatched antenna improves the VSWR seen at the transmitter, because the reflected wave is attenuated twice: an RL of 10 dB behind 3 dB of cable reads 16 dB. A good VSWR at the radio can hide a bad antenna.</li>
<li>Return loss measured on an uncorrected bridge or coupler is limited by its directivity; see the <a href="#/rf/return-loss-error">return loss measurement error</a> page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012: §2.3 (the terminated lossless line: Γ, SWR, return loss), §2.6 (generator and load mismatches).</li>
<li>Agilent Technologies, <em>Fundamentals of RF and Microwave Power Measurements (Part 3)</em>, Application Note 1449-3 (mismatch uncertainty).</li>
</ul>`,
    },
  ],
};
