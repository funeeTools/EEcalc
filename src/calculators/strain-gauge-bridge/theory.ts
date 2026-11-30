import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Strain-gauge bridge — how this calculator works',
    lead:
      'A bonded strain gauge changes resistance in proportion to the strain under it. Wired into a Wheatstone bridge with one, two or four active gauges, that change becomes a millivolt-level output. This page evaluates the exact bridge for the arrangements of Vishay Micro-Measurements Tech Note TN-507, adds lead-wire resistance, and converts in both directions between strain and output.',
  },
  sections: [
    {
      title: 'Gauge and bridge',
      html: `<p>A gauge of resistance $R_g$ and gauge factor $GF$ strained by $\\varepsilon$ has $R = R_g(1 + GF\\,\\varepsilon)$. Each arm of the bridge is either a gauge seeing $+\\varepsilon$, $-\\varepsilon$ or $\\mp\\nu\\varepsilon$ (a “Poisson” gauge turned 90°, with $\\nu$ the specimen’s Poisson’s ratio), a dummy gauge on unstrained material, or a completion resistor equal to $R_g$. The output follows from the exact bridge equation with TN-507’s arm numbering ($R_1$, $R_4$ in one half, $R_2$, $R_3$ in the other):</p>
$$\\frac{V_o}{E} = \\frac{R_1R_3 - R_2R_4}{(R_1+R_4)(R_2+R_3)}$$
<p>For small strain this is $V_o/E \\approx N\\,GF\\,\\varepsilon/4$ with the bridge factor $N$: 1 for a quarter bridge, $1+\\nu$ for an axial + Poisson half bridge, 2 for a bending half bridge or two gauges in opposite arms, $2(1+\\nu)$ for the full Poisson bridges and 4 for a full bending bridge.</p>`,
    },
    {
      title: 'Nonlinearity (TN-507)',
      html: `<p>When the strained gauges change the current in their half of the bridge, the output is not proportional to strain. TN-507 writes $V_o/E = K\\,\\varepsilon\\,(1-\\eta)$; for one active gauge</p>
$$\\frac{V_o}{E} = \\frac{GF\\,\\varepsilon}{4 + 2\\,GF\\,\\varepsilon}, \\qquad \\eta = \\frac{GF\\,\\varepsilon}{2 + GF\\,\\varepsilon}$$
<p>about 0.1 % at 1000 µε and 1 % at 10 000 µε with $GF = 2$: tension reads low, compression high. Two gauges in opposite arms have the same percentage error with twice the output; the Poisson arrangements have $\\eta = GF\\varepsilon(1-\\nu)/(2 + GF\\varepsilon(1-\\nu))$. When the gauges in each half change by equal and opposite amounts (bending half bridge, full bending bridge, full Poisson beam bridge) the current stays constant and the output is exactly linear. The graph reproduces TN-507’s Figure 2 for both signs of strain.</p>
<p>Solving for the strain inverts the exact equation, so the result is already corrected for nonlinearity, lead loss and the number of active gauges — the job of TN-507’s correction column. The page also shows the “linear reading” an instrument set to $N$ and $GF$ would display without that correction.</p>`,
    },
    {
      title: 'Lead wires',
      html: `<p>Lead resistance $R_\\ell$ adds to whatever arm the lead is in:</p>
<ul>
<li><strong>2-wire quarter bridge:</strong> $2R_\\ell$ in series with the gauge. The bridge is unbalanced (an offset the instrument zeroes), the signal is reduced by about $R_g/(R_g+2R_\\ell)$, and the leads’ own temperature coefficient reads as strain.</li>
<li><strong>3-wire quarter bridge</strong> (and half bridges in one half): one lead in the gauge arm, one in the adjacent arm, the third only senses the output and carries no current. The bridge stays balanced, temperature changes in the leads cancel, and the loss falls to about $R_g/(R_g+R_\\ell)$.</li>
<li><strong>Full bridge, 4-wire:</strong> the two excitation leads drop part of $E$: $E_b = E\\,R_{in}/(R_{in}+2R_\\ell)$. With remote sense (6-wire) the instrument regulates the voltage at the bridge and the loss disappears.</li>
</ul>
<p>The page computes all of these from the exact circuit, not from the approximations above. The output is the change from the unstrained state, as read by an instrument zeroed before loading; the unstrained offset is listed separately.</p>`,
    },
    {
      title: 'Solving for each unknown',
      html: `<ul><li><strong>Output change</strong> from strain: the forward equation.</li>
<li><strong>Strain</strong> from a reading: Brent’s method on the same equation, within the strain range where every gauge keeps a positive resistance.</li>
<li><strong>Gauge factor</strong> from a calibration point (a known strain or a shunt-calibration step and the output it gave).</li></ul>
<p>With the amplifier and ADC switched on, the reading is followed to an ADC code and the resolution in µε per LSB. For amplifier noise and noise-free resolution, see the <a href="#/sensor/load-cell-amplifier">load-cell amplifier</a> page; for a bridge of arbitrary arms with current excitation, the <a href="#/sensor/wheatstone-bridge">Wheatstone bridge</a> page.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Excitation level.</strong> Gauge self-heating, not the instrument, sets the maximum excitation. Gauges on metals with good heat sinking tolerate several volts; on plastics and composites keep the power per gauge low.</li>
<li><strong>Temperature compensation.</strong> A self-temperature-compensated gauge matched to the specimen, or a dummy gauge in the adjacent arm, cancels apparent strain from temperature; a quarter bridge with completion resistors does not.</li>
<li><strong>Shunt calibration</strong> (TN-514) simulates a known strain at the gauge and calibrates out lead loss and gain errors together.</li>
<li><strong>Transverse sensitivity</strong> and the specimen’s Poisson’s ratio both affect the Poisson arrangements; the model takes $\\nu$ as entered and ignores transverse sensitivity.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Vishay Micro-Measurements, Tech Note TN-507-1, “Errors due to Wheatstone bridge nonlinearity” (Table 1 arrangements, nonlinearity, corrections and numerical examples).</li>
<li>Vishay Micro-Measurements, Tech Note TN-514, “Shunt calibration of strain gage instrumentation”.</li>
<li>K. Hoffmann, <em>An Introduction to Measurements using Strain Gages</em>, HBM, 1989, ch. 4 (bridge circuits, lead wires, 3-, 4- and 6-wire connection).</li>
<li>R. Pallás-Areny, J. G. Webster, <em>Sensors and Signal Conditioning</em>, 2nd ed., Wiley, 2001, §2.2 (strain gages) and §3.4 (bridges).</li>
</ul>`,
    },
  ],
};
