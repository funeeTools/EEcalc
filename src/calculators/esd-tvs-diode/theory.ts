import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'ESD TVS diodes — how this calculator works',
    lead:
      'A TVS diode sits from the signal line to ground and turns on when an electrostatic discharge drives the line past its breakdown voltage. This page drives the IEC 61000-4-2 discharge current through a TVS modelled the way datasheets characterise it (breakdown voltage plus a TLP dynamic resistance), adds the inductive spike of the path to ground, and compares the voltage the protected IC sees with its limit. It also checks the standoff voltage, the TVS ratings (IEC level, 8/20 µs surge) and what the TVS capacitance does to the signal.',
  },
  sections: [
    {
      title: 'The IEC 61000-4-2 current',
      html: `<p>The ESD gun is a 150 pF capacitor discharged through 330 Ω. For contact discharge the standard defines the current into a low-impedance target (Ed. 2.0, 2008, Figure 2) as the sum of two Heidler terms:</p>
$$I(t) = \\frac{I_1}{k_1}\\frac{(t/\\tau_1)^n}{1+(t/\\tau_1)^n}e^{-t/\\tau_2} + \\frac{I_2}{k_2}\\frac{(t/\\tau_3)^n}{1+(t/\\tau_3)^n}e^{-t/\\tau_4}$$
$$k_1 = \\exp\\!\\Big(-\\frac{\\tau_1}{\\tau_2}\\Big(\\frac{n\\tau_2}{\\tau_1}\\Big)^{1/n}\\Big),\\quad k_2 = \\exp\\!\\Big(-\\frac{\\tau_3}{\\tau_4}\\Big(\\frac{n\\tau_4}{\\tau_3}\\Big)^{1/n}\\Big)$$
<p>with $\\tau_1 = 1.1$ ns, $\\tau_2 = 2$ ns, $\\tau_3 = 12$ ns, $\\tau_4 = 37$ ns, $I_1 = 16.6$ A, $I_2 = 9.3$ A at 4 kV and $n = 1.8$. The page scales it with the test voltage. At 4 kV it gives a first peak of 14.9 A rising in 0.81 ns (10–90 %), 8.0 A at 30 ns and 4.0 A at 60 ns (counted from the 10 % point), matching Table 3 (15 A ±15 %, 0.8 ns ±25 %, 8 A and 4 A ±30 %). The test levels are 2/4/6/8 kV contact and 2/4/8/15 kV air. The standard defines no air-discharge current, because the arc makes it vary from strike to strike; the page uses the contact waveform at the air voltage, an upper estimate.</p>`,
    },
    {
      title: 'Clamp voltage',
      html: `<p>TVS datasheets characterise the clamp with transmission-line pulses (TLP, 100 ns rectangular pulses) and quote the slope of the I–V curve as the dynamic resistance $R_{dyn}$, typically fitted between 10 and 20 A. The clamp is then a straight line from the breakdown voltage:</p>
$$V_{TVS}(t) = V_{BR} + R_{dyn}\\,I(t)$$
<p>The protected IC is connected where the line meets the stub to the TVS, so it also sees the voltage across the inductance of that stub and of the TVS ground via:</p>
$$V_{IC}(t) = V_{BR} + R_{dyn}I(t) + L_{stub}\\frac{dI}{dt}$$
<p>At 8 kV the current rises at about 40 A/ns, so every nanohenry (roughly a millimetre of trace and via) adds about 40 V during the rising edge. Datasheets compare the clamp 30 ns into the pulse; the first-nanosecond spike is shared with the IC’s own ESD diodes. The page shows both and lets you judge by either.</p>`,
    },
    {
      title: 'Ratings',
      html: `<ul>
<li><b>Standoff.</b> $V_{RWM}$ must be at least the line’s highest working voltage, or the TVS conducts in normal operation; $V_{BR}$ should sit comfortably above it because leakage rises steeply near breakdown.</li>
<li><b>IEC rating.</b> The TVS’s own IEC 61000-4-2 rating (contact and air) must cover the test level; this is the real ESD survival limit.</li>
<li><b>8/20 µs surge.</b> IEC 61000-4-5 surges are 1000 times longer than ESD. The page models the rated pulse as $i = I_{PP}(t/\\tau)^3e^{3-t/\\tau}/27$ with $\\tau = 3.911\\ \\mu$s (front 8.02 µs, duration 19.94 µs) and a clamp rising linearly from $V_{BR}$ to $P_{PP}/I_{PP}$:
$$E_{PP} = V_{BR}\\int i\\,dt + \\frac{V_{C} - V_{BR}}{I_{PP}}\\int i^2\\,dt$$
The ESD energy $\\int V_{TVS}\\,I\\,dt$ is usually well under a percent of it. The peak power in an ESD pulse is often several times $P_{PP}$, which is not a failure, because the pulse is so short. An optional surge current is checked against $I_{PP}$.</li>
</ul>`,
    },
    {
      title: 'Capacitance and the signal',
      html: `<p>A shunt capacitance in the middle of a matched line sees $Z_0/2$ (the line in both directions), so</p>
$$|S_{21}| = \\frac{1}{|1 + j\\omega C Z_0/2|},\\qquad f_{3dB} = \\frac{1}{\\pi Z_0 C},\\qquad t_{r,C} = 2.2\\,\\frac{Z_0}{2}C$$
<p>Use the single-ended impedance to ground: 50 Ω, or half the differential impedance of a pair (45 Ω for USB, 50 Ω for HDMI, 60 Ω for CAN). Half a picofarad on a 45 Ω line adds about 25 ps of rise time. A 12 pF general-purpose TVS is fine for GPIO and audio but not for USB 3 or HDMI.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Above $V_{BR}$ the IC voltage is proportional to the test voltage, so the <b>highest test voltage</b> for a target is found in closed form. The <b>largest dynamic resistance</b> and the <b>largest stub inductance</b> are found with Brent’s method: the IC voltage rises monotonically with each. The target is the “Voltage at the IC” box; set it to the IC limit to design to the limit. A target at or below $V_{BR}$ has no answer, because the line always rises above breakdown during the strike.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Put the TVS at the connector, with its ground pad on a via straight into the ground plane, and route the line through the TVS pad to the IC rather than branching a stub to it.</li>
<li>No TVS keeps an IC under its DC absolute-maximum voltage during an IEC strike. The IC’s internal ESD diodes carry the rest; a small series resistor between TVS and IC limits that current (see the ESD clamp selection page).</li>
<li>$V_{BR}$ is quoted as a minimum; clamp voltages at the typical $V_{BR}$ are a little higher. Snapback devices clamp below their trigger voltage: enter the holding voltage as $V_{BR}$.</li>
<li>Bidirectional TVSs clamp both polarities alike; unidirectional ones clamp the negative strike at a diode drop plus $R_{dyn}I$.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 61000-4-2:2008 (Ed. 2.0), <em>Electromagnetic compatibility — Testing and measurement techniques — Electrostatic discharge immunity test</em>: Table 1 (levels), Table 3 and Figure 2 with the waveform equation.</li>
<li>IEC 61000-4-5:2014, <em>Surge immunity test</em> (8/20 µs current); IEEE Std C62.41.2-2002, Annex B (the t³e^(−t/τ) form of the 8/20 µs wave).</li>
<li>Texas Instruments datasheets: ESD2CANFD24-Q1, TPD1E10B06 (SLLSEB1G), TPD4E05U06 (TLP R_dyn fits, 8/20 µs and IEC ratings).</li>
<li>H. Johnson, M. Graham, <em>High-Speed Digital Design</em>, Prentice Hall, 1993, ch. 4 (capacitive loading of a transmission line).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, chapter on electrostatic discharge (protection of I/O lines, transient suppressors).</li>
</ul>`,
    },
  ],
};
