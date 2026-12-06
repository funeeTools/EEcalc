import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'ESD protection with a shunt clamp — how this calculator works',
    lead:
      'An IEC 61000-4-2 strike drives about 3.75 A per kV into the pin for a nanosecond and keeps tens of amperes flowing for 100 ns. A shunt clamp (TVS diode, polymer, or steering diodes to the supply) takes that current to ground, and the question is what is left for the IC. This page drives the standard’s current waveform into one circuit for every view: the clamp with its stub inductance, in parallel with the IC pin behind an optional series resistor. It checks one part in depth, or compares several on the same line.',
  },
  sections: [
    {
      title: 'The IEC 61000-4-2 discharge current',
      html: `<p>The standard’s idealised contact-discharge current (IEC 61000-4-2:2008, Annex B) is the sum of two terms:</p>
$$i(t) = \\frac{I_1}{k_1}\\frac{(t/\\tau_1)^n}{1+(t/\\tau_1)^n}e^{-t/\\tau_2} + \\frac{I_2}{k_2}\\frac{(t/\\tau_3)^n}{1+(t/\\tau_3)^n}e^{-t/\\tau_4},\\qquad k_1 = e^{-\\frac{\\tau_1}{\\tau_2}\\left(\\frac{n\\tau_2}{\\tau_1}\\right)^{1/n}},\\ k_2 = e^{-\\frac{\\tau_3}{\\tau_4}\\left(\\frac{n\\tau_4}{\\tau_3}\\right)^{1/n}}$$
<p>with $\\tau_1 = 1.1$ ns, $\\tau_2 = 2$ ns, $\\tau_3 = 12$ ns, $\\tau_4 = 37$ ns, $I_1 = 16.6$ A, $I_2 = 9.3$ A at 4 kV and $n = 1.8$, scaled in proportion to the test voltage. It gives 3.73 A/kV at the first peak (1.46 ns), a 0.81 ns rise and 2.0 A/kV and 1.0 A/kV at 30 ns and 60 ns after the 10 % point, which are the standard’s Table 3 values (3.75, 2 and 1 A/kV). The levels are contact 2, 4, 6, 8 kV and air 2, 4, 8, 15 kV. The standard defines no air-discharge current; the page drives the contact waveform at the air voltage, an upper estimate. The 330 Ω discharge resistor is far above any clamp, so the generator is a current source.</p>`,
    },
    {
      title: 'One circuit for both views',
      html: `<p>The current enters the line at the pin. Two paths share it:</p>
<ul>
<li><b>The clamp</b>, modelled by the line a datasheet gives from TLP measurements, $V = V_0 + R_{dyn} I$, in series with the stub inductance $L$ of its trace and via. $V_0$ is the minimum breakdown voltage of a TVS, the datasheet clamp voltage of a polymer (with $R = 0$), or $V_{DD}$ plus the diode onset for a steering array.</li>
<li><b>The IC pin</b>, behind a series resistor $R_s$. A high-voltage pin (CAN, RS-485) does not conduct below its rating, so all the current goes into the clamp and the IC sees the line voltage. A logic pin has its own diodes: it conducts above $V_{int}$ through $R_{int}$, and what matters is the current it takes.</li>
</ul>
<p>With an open pin the IC voltage is $V_0 + R I + L\\,\\mathrm dI/\\mathrm dt$. When both paths conduct, the clamp current $i_c$ follows</p>
$$L\\frac{\\mathrm d i_c}{\\mathrm dt} = V_{int} + (R_s + R_{int})(i - i_c) - V_0 - R\\,i_c$$
<p>which the page integrates exactly step by step. With $L = 0$ it is the static split $i_c = (V_{int} - V_0 + R_b i)/(R + R_b)$. The inductance delays the clamp, so on the rising edge more current goes into the pin; a series resistor pushes it back into the clamp.</p>
<p>The IC is judged by the chosen measure: at 30 ns, where datasheets quote their clamp voltage, or at the whole-pulse peak, which includes the first-nanosecond spike $L\\,\\mathrm dI/\\mathrm dt$ (4.7 V per nH for every kV of test voltage at the steepest point of the rise). No clamp holds a DC absolute maximum in that first nanosecond; the page shows both and marks a pass with only the spike above the limit.</p>`,
    },
    {
      title: 'Ratings, surge and energy',
      html: `<p><b>Standoff:</b> the clamp must stay off at the highest working voltage, $V_{RWM} \\ge V_{work}$ (a steering array tolerates the line up to $V_{DD} + 0.3$ V). <b>IEC rating:</b> the datasheet contact or air rating must cover the test. <b>8/20 µs surge</b> (IEC 61000-4-5): the test current is $i(t) = I_p\\,(t/\\tau)^3 e^{-t/\\tau}/(27e^{-3})$ with $\\tau = 3.911$ µs (front 8.02 µs, half-value 19.94 µs). The clamp voltage rises linearly from $V_{BR}$ to $P_{PP}/I_{PP}$ at the rated current; a surge above $I_{PP}$ fails, and the energy a TVS absorbs in the ESD pulse is compared with what it takes in its rated 8/20 µs pulse. Peak powers are not comparable between the two pulses (the ESD peak lasts a nanosecond), so the page compares energy.</p>`,
    },
    {
      title: 'Capacitance on the line',
      html: `<p>A shunt capacitance $C$ on a matched line of impedance $Z_0$ sees the source and the load in parallel, $Z_0/2$. The insertion loss, the −3 dB frequency and the 10–90 % rise time it adds are</p>
$$IL = 10\\log_{10}\\left[1 + (\\pi f C Z_0)^2\\right],\\qquad f_{-3\\,dB} = \\frac{1}{\\pi Z_0 C},\\qquad t_{r,C} = 2.2\\,\\frac{Z_0}{2}\\,C$$
<p>The capacitance budget comes from a loss allowance at the signal frequency (for data, half the bit rate), $C_{max} = \\sqrt{10^{IL/10} - 1}/(\\pi f Z_0)$, or from a slow-down of the edge when the rise times add in quadrature, $C_{max} = t_r\\sqrt{(1+\\Delta)^2 - 1}/(1.1 Z_0)$. For a differential pair use half the differential impedance.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Click ◎ beside a quantity to make it the unknown. The target is the voltage at the IC for an open pin and the current into the IC for a pin with its own clamp, by the chosen measure:</p>
<ul>
<li><b>Highest test voltage</b> that still meets the target. If every voltage up to 50 kV meets it (at 30 ns the current is falling, so a stub can even lower the voltage), the answer is capped at 50 kV with a note.</li>
<li><b>Largest dynamic resistance</b> and <b>largest stub inductance</b> (always judged at the whole-pulse peak, because at 30 ns a longer stub lowers the voltage).</li>
<li><b>Series resistor:</b> the smallest $R_s$ that brings the IC current to the target; 0 Ω when the clamp alone meets it. The next E24 value is shown.</li>
</ul>
<p>Each solve is a bisection on the same simulation, so the answer fed back reproduces the target.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Put the clamp at the connector, before anything else on the line, with its ground via right at the pad: every nanohenry of stub adds about 4.7 V per kV of test voltage to the first spike (38 V at 8 kV).</li>
<li>The HBM rating of an IC (100 pF through 1.5 kΩ) does not predict how it survives a system-level strike; $V_{HBM}/1.5$ kΩ is only an indicative current. The Industry Council on ESD Target Levels (White Paper 3) explains why.</li>
<li>A series resistor of a few to a few tens of ohms is the cheapest way to protect a logic pin on slow lines; on fast lines it forms a low-pass with the IC input capacitance.</li>
<li>Polymer suppressors have tiny capacitance but fire at hundreds of volts in the first nanosecond; this page judges them only at their datasheet clamp voltage and always flags that.</li>
<li>The model has no turn-on overshoot of the TVS, no capacitance of the clamp in the pulse and no negative strike (a bidirectional part behaves the same way for either polarity).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 61000-4-2:2008 (Ed. 2.0), <i>Electrostatic discharge immunity test</i>: Table 1 (levels), Table 3 (waveform parameters), Annex B (current equation).</li>
<li>IEC 61000-4-5:2014, <i>Surge immunity test</i> (8/20 µs current); IEEE C62.41.2-2002, Annex B (the closed-form 8/20 µs waveform).</li>
<li>Datasheets: TI ESD2CANFD24-Q1 (SLVSFW5D, 2026), TPD1E10B06 (SLLSEB1G, 2024), TPD4E05U06 (SLVSBO7O, 2024), TPD2E001 (SLLS684I, 2016); Littelfuse PGB1010603 product data (PulseGuard PGB1 series).</li>
<li>H. Johnson and M. Graham, <i>High-Speed Digital Design</i>, Prentice Hall, 1993, ch. 4 (capacitive loads on lines).</li>
<li>ANSI/ESDA/JEDEC JS-001 (HBM); Industry Council on ESD Target Levels, White Paper 3, <i>System Level ESD</i>.</li>
<li>H. W. Ott, <i>Electromagnetic Compatibility Engineering</i>, Wiley, 2009, ESD chapter.</li>
</ul>`,
    },
  ],
};
