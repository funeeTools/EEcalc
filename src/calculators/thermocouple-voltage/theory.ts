import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Thermocouples — how this calculator works',
    lead:
      'A thermocouple is two wires of different alloys joined at the point being measured. It produces a few tens of microvolts per kelvin, set by the temperature difference between that hot junction and the cold junction where the alloys meet the copper of the instrument. This page converts between temperatures and voltage with the NIST ITS-90 reference functions for types B, E, J, K, N, R, S and T, applies cold-junction compensation, and gives the Seebeck coefficient, the IEC 60584-1 tolerance and the amplifier gain for an ADC.',
  },
  sections: [
    {
      title: 'Reference functions',
      html: `<p>NIST Monograph 175 (adopted unchanged as IEC 60584-1) gives the voltage of each type with its reference junction at 0 °C as a polynomial in the temperature $t$ (°C), split into two or three ranges:</p>
$$E(t) = \\sum_{i=0}^{n} c_i\\,t^i\\quad\\text{mV},$$
<p>and for type K above 0 °C an extra term $a_0\\,e^{a_1(t - a_2)^2}$ that models a bump in the curve near 127 °C. This page uses those coefficients exactly as NIST publishes them; its results agree with every entry of NIST’s 1 °C tables to the tables’ 0.001 mV rounding. The Seebeck coefficient $S = dE/dt$ is the analytic derivative: about 41 µV/°C for type K near room temperature, 6 µV/°C for type S, and almost zero for type B below 100 °C.</p>`,
    },
    {
      title: 'Cold-junction compensation',
      html: `<p>The voltage at the copper terminals depends on both junctions. By the law of intermediate temperatures</p>
$$V_m = E(T_{hot}) - E(T_{cj}),\\qquad T_{hot} = E^{-1}\\!\\left(V_m + E(T_{cj})\\right).$$
<p>So the instrument measures the terminal temperature $T_{cj}$ (a thermistor, RTD or silicon sensor on an isothermal block), converts it to the voltage the thermocouple would give at that temperature, adds it to the reading and only then converts to temperature. Adding $T_{cj}$ to the uncompensated temperature instead is exact only for a straight-line curve; the Results tab shows how far off that shortcut is (a few kelvin for type J at 600 °C, tens of kelvin for type T at −150 °C).</p>
<p><strong>Inverse.</strong> NIST also publishes approximate inverse polynomials, good to a few hundredths of a kelvin over most of each range. The page uses them only as the starting point of Newton’s method on the reference function itself (kept inside a bisection bracket), so “temperature from voltage” is the exact inverse and a round trip returns the starting value. Type B is special: its voltage dips to a minimum near 21 °C, so below about 42 °C one voltage belongs to two temperatures; the page returns the upper one and warns.</p>`,
    },
    {
      title: 'Tolerances',
      html: `<p>IEC 60584-1 gives the permitted deviation of a thermocouple as the larger of a fixed value and a fraction of $|t|$, over a stated range:</p>
<table><tr><th>Type</th><th>Class 1</th><th>Class 2</th><th>Class 3</th></tr>
<tr><td>T</td><td>−40…350 °C: ±0.5 °C or 0.004|t|</td><td>−40…350 °C: ±1 °C or 0.0075|t|</td><td>−200…40 °C: ±1 °C or 0.015|t|</td></tr>
<tr><td>J</td><td>−40…750 °C: ±1.5 °C or 0.004|t|</td><td>−40…750 °C: ±2.5 °C or 0.0075|t|</td><td>—</td></tr>
<tr><td>K, N</td><td>−40…1000 °C: ±1.5 °C or 0.004|t|</td><td>−40…1200 °C: ±2.5 °C or 0.0075|t|</td><td>−200…40 °C: ±2.5 °C or 0.015|t|</td></tr>
<tr><td>E</td><td>−40…800 °C: ±1.5 °C or 0.004|t|</td><td>−40…900 °C: ±2.5 °C or 0.0075|t|</td><td>−200…40 °C: ±2.5 °C or 0.015|t|</td></tr>
<tr><td>R, S</td><td>0…1600 °C: ±1 °C, above 1100 °C ±[1 + 0.003(t − 1100)]</td><td>0…1600 °C: ±1.5 °C or 0.0025|t|</td><td>—</td></tr>
<tr><td>B</td><td>—</td><td>600…1700 °C: ±1.5 °C or 0.0025|t|</td><td>600…1700 °C: ±4 °C or 0.005|t|</td></tr></table>
<p>These apply to new wire as delivered. Drift in use (oxidation, contamination, the type K short-range ordering between about 250 and 550 °C, the phase change of iron in type J above 760 °C) is often larger.</p>`,
    },
    {
      title: 'Amplifier and ADC',
      html: `<p>To map a range $T_{lo}…T_{hi}$ onto an ADC span $V_{FS}$ the gain is $G = V_{FS}/[E(T_{hi}) - E(T_{lo})]$, with the input offset $E(T_{lo}) - E(T_{cj})$ removed (or added back digitally). One ADC step then corresponds to $\\Delta T = (V_{FS}/2^N)/(G\\,S)$. For type K this means microvolt-level offsets and noise matter: 1 µV is 0.025 °C.</p>`,
    },
    {
      title: 'Practical design notes',
      html: `<ul>
<li><strong>The cold junction sets the accuracy floor.</strong> An error in $T_{cj}$ passes almost one-to-one into the result. Keep both terminals on one isothermal block with the CJC sensor, away from regulators and power parts.</li>
<li><strong>Extension wire</strong> of the same alloy (or matched compensating cable) must run all the way to the cold junction; copper anywhere before it moves the cold junction to that point.</li>
<li><strong>Grounded tips and noise.</strong> A grounded-junction probe ties the input to the process; use a differential input with a bias path, and filter: the signal is microvolts on long leads.</li>
<li><strong>Open-thermocouple detection.</strong> A small bias current or pull-up drives the input to a rail when the wire breaks; dedicated converters flag it.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>G. W. Burns, M. G. Scroger, G. F. Strouse, M. C. Croarkin, W. F. Guthrie, <em>Temperature-Electromotive Force Reference Functions and Tables for the Letter-Designated Thermocouple Types Based on the ITS-90</em>, NIST Monograph 175, 1993; NIST ITS-90 Thermocouple Database (SRD 60), its90.nist.gov (coefficients and 1 °C tables used here).</li>
<li>IEC 60584-1:2013, <em>Thermocouples — Part 1: EMF specifications and tolerances</em> (reference functions, Table 12 tolerance classes).</li>
<li>SAB Bröckskes, <em>Tolerances of thermocouples</em>, technical data (restatement of the IEC 60584-1 class limits used for the tolerance table).</li>
</ul>`,
    },
  ],
};
