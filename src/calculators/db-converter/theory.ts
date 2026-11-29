import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Decibels — how this converter works',
    lead:
      'A decibel value is ten times the base-10 logarithm of a power ratio. This page converts a ratio between dB, power ratio and amplitude ratio, and an absolute level between dBm, dBW, dBµV, dBmV, dBV, dBµA, watts, volts and amperes in a chosen system impedance. It also adds several levels (in power, and in amplitude for the in-phase worst case).',
  },
  sections: [
    {
      title: 'Power and root-power quantities',
      html: `<p>For a <strong>power quantity</strong> (power, energy, power density) the level difference is</p>
$$G = 10\\log_{10}\\frac{P_2}{P_1}\\ \\text{dB}$$
<p>A <strong>root-power quantity</strong> (voltage, current, field strength, sound pressure) is one whose square is proportional to power. If both are measured in the same impedance, $P \\propto F^2$, so the same level difference is</p>
$$G = 20\\log_{10}\\frac{F_2}{F_1}\\ \\text{dB}$$
<p>That is why 3 dB is a factor of 2 in power but only $\\sqrt2 = 1.414$ in voltage, and 20 dB is ×100 in power and ×10 in voltage. The neper is the natural-log counterpart for amplitudes: $1\\ \\text{Np} = \\ln(F_2/F_1) = 20/\\ln 10\\ \\text{dB} \\approx 8.686\\ \\text{dB}$ (IEC 60027-3, ISO 80000-3).</p>`,
    },
    {
      title: 'Absolute levels',
      html: `<p>A suffix after “dB” names a fixed reference, which turns a ratio into an absolute level:</p>
$$L_{dBm} = 10\\log_{10}\\frac{P}{1\\ \\text{mW}},\\quad L_{dBW} = L_{dBm} - 30$$
$$L_{dB\\mu V} = 20\\log_{10}\\frac{V_{rms}}{1\\ \\mu\\text{V}},\\quad L_{dBmV} = L_{dB\\mu V} - 60,\\quad L_{dBV} = L_{dB\\mu V} - 120$$
$$L_{dB\\mu A} = 20\\log_{10}\\frac{I_{rms}}{1\\ \\mu\\text{A}}$$
<p>Power and voltage levels are linked by the system impedance $Z_0$ (a resistance): $P = V_{rms}^2/Z_0 = I_{rms}^2 Z_0$. In 50 Ω, 0 dBm is 223.6 mV rms and 107.0 dBµV, so the handy rule is $L_{dB\\mu V} = L_{dBm} + 107$; in 75 Ω it is +108.8 and 0 dBmV is −48.75 dBm. The audio unit dBu is referenced to 0.7746 V, the voltage of 1 mW in 600 Ω, so 0 dBm in 600 Ω is also 0 dBu.</p>
<p>All voltages and currents here are rms. For a sine wave the peak is $\\sqrt2$ times the rms value and the peak-to-peak value is $2\\sqrt2$ times; for other waveforms the crest factor differs, and the page’s sine figures do not apply.</p>`,
    },
    {
      title: 'Adding levels',
      html: `<p>Decibels do not add directly. <strong>Uncorrelated</strong> signals (noise, signals at different frequencies) add in power:</p>
$$L_\\Sigma = 10\\log_{10}\\sum_k 10^{L_k/10}$$
<p>so two equal levels give +3.01 dB, and a level 10 dB below another adds only 0.41 dB. <strong>Coherent</strong> signals of the same frequency add as phasors; in phase (the worst case) their amplitudes add: $L = 20\\log_{10}\\sum_k 10^{L_k/20}$, +6.02 dB for two equal levels. The page also gives the difference of the first two levels in dB and the power subtraction $10\\log_{10}(10^{L_1/10} - 10^{L_2/10})$, which removes a known uncorrelated contribution such as the noise floor from a “signal plus noise” reading.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>Each section has one white row, the value you typed; every green row is calculated from it. Click ◎ on a green row to type in that form instead. The impedance preset fills the impedance; typing your own impedance switches the preset to Custom. The level graph plots power and rms voltage over ±40 dB around your level, and the Tables tab lists the levels from −30 dBm to +40 dBm in the chosen impedance.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>A voltage level only tells you the power if the impedance is the one you assumed. A 50 Ω generator set to 0 dBm gives 0.447 V rms open-circuit, twice the 0.224 V it delivers into 50 Ω; a high-impedance scope probe reads the open-circuit value.</li>
<li>EMC receivers report dBµV at their 50 Ω input; field strength in dBµV/m needs the antenna factor, and current probes report dBµA through their transfer impedance.</li>
<li>dB gains and losses add along a chain (a 10 dB amplifier after a 3 dB pad is +7 dB), but absolute levels never add: use the power sum.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 60027-3:2002, <em>Letter symbols to be used in electrical technology — Part 3: Logarithmic and related quantities, and their units</em>.</li>
<li>ISO 80000-3:2019, <em>Quantities and units — Part 3: Space and time</em> (level of a power quantity, of a root-power quantity; neper and bel).</li>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012 (the note on decibels and nepers; dBm).</li>
<li>Keysight Technologies, <em>Spectrum Analysis Basics</em>, Application Note 150 (adding uncorrelated levels, noise floor correction).</li>
</ul>`,
    },
  ],
};
