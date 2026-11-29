import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Power amplifier efficiency — how this calculator works',
    lead:
      'The page turns a measured operating point (output power, gain, supply voltage and current) into drain efficiency, power-added efficiency, total and line-up efficiency and the heat the device must shed, and compares it with the ideal limit of the amplifier class from the reduced-conduction-angle analysis. A second part gives the ideal class A and B efficiency in back-off and the average efficiency for a signal with a high peak-to-average ratio, such as OFDM.',
  },
  sections: [
    {
      title: 'Efficiency figures',
      html: `<p>With $P_{out}$ the fundamental power in the load, $P_{in}$ the available drive power and $P_{DC} = V_{DC} I_{DC}$ the power drawn from the supply:</p>
$$\\eta_D = \\frac{P_{out}}{P_{DC}}$$
$$\\mathrm{PAE} = \\frac{P_{out} - P_{in}}{P_{DC}} = \\eta_D\\left(1 - \\frac{1}{G}\\right)$$
$$\\eta_{tot} = \\frac{P_{out}}{P_{DC} + P_{in}}$$
<p>Drain (collector) efficiency ignores the drive; PAE charges the amplifier for it, so PAE approaches $\\eta_D$ only at high gain (at 10 dB gain PAE is 90 % of $\\eta_D$, at 20 dB 99 %). The total efficiency counts the drive as an input, which keeps it at or below 100 % even for low-gain stages whose drain efficiency can pass 100 %. With a driver of gain $G_{drv}$ and DC power $P_{DC,drv}$ the line-up efficiency is $P_{out}/(P_{DC} + P_{DC,drv} + P_{in}/G_{drv})$.</p>
<p>Energy that does not reach the load becomes heat: $P_{diss} = P_{DC} + P_{in} - P_{out}$. This is the figure for the heatsink. It includes the RF lost in the matching networks and any harmonic power absorbed on the board; if harmonics reach the load and are counted in a broadband power reading, both $P_{out}$ and the efficiencies are flattered.</p>`,
    },
    {
      title: 'Conduction angle and the class limits',
      html: `<p>In the classic analysis of classes A, AB, B and C the transistor is a current source whose drain current is a cosine cut off below zero: it conducts for an angle $\\alpha$ of each cycle and peaks at $I_{max}$. The load presents a resistance at the fundamental and shorts every harmonic, so the drain voltage is a sinusoid that swings from 0 to $2V_{DC}$. Taking the Fourier components of the current pulse gives</p>
$$I_{DC} = \\frac{I_{max}}{2\\pi}\\,\\frac{2\\sin(\\alpha/2) - \\alpha\\cos(\\alpha/2)}{1 - \\cos(\\alpha/2)}$$
$$I_1 = \\frac{I_{max}}{2\\pi}\\,\\frac{\\alpha - \\sin\\alpha}{1 - \\cos(\\alpha/2)}$$
$$\\eta_{max} = \\frac{V_{DC} I_1/2}{V_{DC} I_{DC}} = \\frac{\\alpha - \\sin\\alpha}{2\\,\\bigl(2\\sin(\\alpha/2) - \\alpha\\cos(\\alpha/2)\\bigr)}$$
<p>Class A ($\\alpha = 360°$) gives 50 %, class B ($180°$) $\\pi/4 = 78.5$ %, and class C tends to 100 % as the angle shrinks, but the fundamental current, and with it the output power at the same $I_{max}$, falls away: at 120° the output is 1.1 dB below class A, at 60° 3.7 dB. Class AB gives a little more fundamental current than class A or B at the same peak (up to about +0.3 dB near 240°), which is one reason it is the usual linear choice. The graph shows both curves.</p>
<p>Harmonic tuning breaks the 78.5 % ceiling. Class F with only the third harmonic voltage added to a class B current reaches $(\\pi/4)(2/\\sqrt3) = 90.7$ %: the largest fundamental a non-negative waveform $V_{DC} - a_1\\cos\\theta + a_3\\cos 3\\theta$ allows is $a_1 = (2/\\sqrt3)V_{DC}$ with $a_3 = a_1/6$. With all harmonics (a square voltage) class F, and class E with an ideal switch, reach 100 %. These are limits for ideal devices: knee voltage, on-resistance, finite harmonic terminations and matching loss cost real stages 10–30 % of the figure.</p>`,
    },
    {
      title: 'Back-off and average efficiency',
      html: `<p>With a fixed supply, an ideal class A stage draws the same DC power at every output level, so its efficiency falls in proportion to the output power. A class B stage draws DC current in proportion to the output amplitude, so its efficiency falls with the square root of the power. For an output back-off OBO (dB below the maximum):</p>
$$\\eta_A = 0.5\\times10^{-\\mathrm{OBO}/10} \\qquad \\eta_B = \\frac{\\pi}{4}\\times10^{-\\mathrm{OBO}/20}$$
<p>A modulated signal does not sit at one back-off; its envelope moves. The average efficiency is the ratio of the mean output power to the mean DC power. For a signal made of many carriers (OFDM) the envelope $r$ is close to Rayleigh distributed. With the peak power, set PAPR above the mean, at saturation and the rare higher peaks clipped there, $u = 10^{\\mathrm{PAPR}/10}$ and</p>
$$\\bar\\eta_A = \\frac{1 - e^{-u}}{2u} \\qquad \\bar\\eta_B = \\frac{\\pi}{4}\\,\\frac{2\\,(1 - e^{-u})}{\\sqrt{\\pi u}\\;\\mathrm{erf}(\\sqrt u)}$$
<p>For class B this is about 13 % ($2/\\sqrt\\pi$) better than running at a constant back-off equal to the PAPR, because the DC current follows the envelope. At 8 dB PAPR it is 35.2 % instead of 31.3 %. The share of time the peak is exceeded is $e^{-u}$; the page warns when it is above 1 %. Doherty, envelope-tracking and outphasing architectures exist to recover the efficiency lost in back-off; they are not modelled here.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>The PAE box is the result by default. Type a target PAE and click ◎ on another quantity to solve for it; each is a closed-form inverse of $\\mathrm{PAE} = P_{out}(1 - 1/G)/(V_{DC} I_{DC})$:</p>
<ul>
<li>supply current: $I_{DC} = P_{out}(1 - 1/G)/(\\mathrm{PAE}\\,V_{DC})$;</li>
<li>output power: $P_{out} = \\mathrm{PAE}\\,P_{DC}/(1 - 1/G)$, needs a gain above 0 dB;</li>
<li>gain: $G = P_{out}/(P_{out} - \\mathrm{PAE}\\,P_{DC})$, which exists only while the target PAE is below the drain efficiency.</li>
</ul>
<p>Any state whose output power exceeds the DC power plus the drive is refused, since it would create energy.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Measure $I_{DC}$ at the operating output, not the quiescent bias current: in class AB and B the current rises with drive.</li>
<li>Quote the efficiency at the same output power the system uses. A PA rated at 60 % at saturation may deliver 25–35 % with an OFDM signal backed off 8 dB.</li>
<li>Use the heat figure, plus the driver’s, for the thermal design; the junction temperature then follows from the device’s thermal resistance (heatsink calculators on this site).</li>
<li>For a cascade of noise figure, gain and intercept points see the <a href="#/rf/noise-figure-cascade">cascaded noise figure</a> page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>S. C. Cripps, <em>RF Power Amplifiers for Wireless Communications</em>, 2nd ed., Artech House, 2006: ch. 3 (reduced conduction angle), ch. 7 (class F).</li>
<li>F. H. Raab, P. Asbeck, S. Cripps, P. B. Kenington, Z. B. Popović, N. Pothecary, J. F. Sevic, N. O. Sokal, “Power amplifiers and transmitters for RF and microwave”, <em>IEEE Trans. Microwave Theory Tech.</em> 50(3), 814–826, 2002.</li>
<li>F. H. Raab, “Average efficiency of power amplifiers”, <em>Proc. RF Technology Expo</em>, Anaheim, 1986, pp. 474–486.</li>
<li>N. O. Sokal and A. D. Sokal, “Class E — a new class of high-efficiency tuned single-ended switching power amplifiers”, <em>IEEE J. Solid-State Circuits</em> SC-10(3), 168–176, 1975.</li>
</ol>`,
    },
  ],
};
