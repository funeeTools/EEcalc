import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Platinum RTDs — how this calculator works',
    lead:
      'A platinum resistance thermometer (Pt100, Pt1000) is a platinum film or wire whose resistance rises by about 0.39 % per kelvin. This page converts between temperature, element resistance and the voltage an instrument measures, using the IEC 60751 Callendar–Van Dusen curve, and adds the class tolerance, the lead-wire error of 2-, 3- and 4-wire connections and the self-heating from the measuring current into one error budget.',
  },
  sections: [
    {
      title: 'The IEC 60751 curve',
      html: `<p>IEC 60751 defines the nominal resistance of an industrial platinum sensor from −200 °C to +850 °C by two polynomials in the temperature $t$ (°C):</p>
$$R_t = R_0\\left[1 + At + Bt^2 + C(t - 100\\,°\\mathrm{C})\\,t^3\\right]\\quad (-200 \\le t < 0),\\qquad R_t = R_0\\left(1 + At + Bt^2\\right)\\quad (0 \\le t \\le 850)$$
<p>with $A = 3.9083\\times10^{-3}\\,°\\mathrm{C}^{-1}$, $B = -5.775\\times10^{-7}\\,°\\mathrm{C}^{-2}$ and $C = -4.183\\times10^{-12}\\,°\\mathrm{C}^{-4}$. The same coefficients apply to any $R_0$, so a Pt1000 reads exactly ten times a Pt100. The mean coefficient between 0 and 100 °C is $\\alpha = (R_{100} - R_0)/(100\\,R_0) = 0.003\\,850\\,55\\,°\\mathrm{C}^{-1}$, the “385” curve. Since the 2022 edition the formula is normative and the printed tables only informative. A sensor calibrated individually comes with its own A, B and C, which you can enter instead.</p>
<p>The sensitivity is $dR/dt = R_0(A + 2Bt)$ above 0 °C: 0.391 Ω/°C for a Pt100 at 0 °C, falling to 0.293 Ω/°C at 850 °C.</p>`,
    },
    {
      title: 'Temperature from resistance',
      html: `<p>Above 0 °C ($R \\ge R_0$) the quadratic inverts exactly. With $x = R/R_0 - 1$, the form that avoids cancellation is</p>
$$t = \\frac{2x}{A + \\sqrt{A^2 + 4Bx}}.$$
<p>Below 0 °C the $C$ term makes the relation a quartic with no convenient closed form. The page solves it by Newton’s method from the quadratic estimate, kept inside $[-200, 0]$ °C by bisection, to machine precision. Firmware lookup tables approximate the same curve; the Tables tab lists one for your range.</p>
<p><strong>Solve options.</strong> Type a temperature and the page gives $R_T$ and the measured voltage; type $R_T$ and it gives the temperature; type the measured voltage and it removes the lead resistance that the chosen wiring leaves in the reading, then gives $R_T$ and the temperature.</p>`,
    },
    {
      title: 'Tolerance classes',
      html: `<p>The permitted deviation from the curve, in kelvin, is $\\pm(a + b|t|)$:</p>
<table><tr><th>Thermometer</th><th>Element</th><th>Tolerance (°C)</th><th>Validity, wire wound</th><th>Validity, film</th></tr>
<tr><td>AA</td><td>W/F 0.1</td><td>±(0.1 + 0.0017|t|)</td><td>−50…250 (element −100…350)</td><td>0…150</td></tr>
<tr><td>A</td><td>W/F 0.15</td><td>±(0.15 + 0.002|t|)</td><td>−100…450</td><td>−30…300</td></tr>
<tr><td>B</td><td>W/F 0.3</td><td>±(0.3 + 0.005|t|)</td><td>−196…600 (element …660)</td><td>−50…500</td></tr>
<tr><td>C</td><td>W/F 0.6</td><td>±(0.6 + 0.01|t|)</td><td>−196…600 (element …660)</td><td>−50…600</td></tr></table>
<p>Outside its range of validity a class says nothing, and the page warns. In ohms the tolerance is $\\Delta R = \\Delta t\\cdot dR/dt$: a class B Pt100 at 0 °C is 100 ± 0.12 Ω. The standard also requires 3- or 4-wire connection for thermometers better than class B.</p>`,
    },
    {
      title: 'Leads: 2, 3 and 4 wires',
      html: `<p>The instrument sees the element plus whatever lead resistance its wiring leaves in series, $R_x$, and the reading is high by about $R_x/(dR/dt)$:</p>
<ul>
<li><strong>2-wire:</strong> $R_x = 2R_L$. With 0.5 Ω per lead a Pt100 reads about 2.6 K high, so the leads must be short, subtracted, or a Pt1000 used (ten times less error).</li>
<li><strong>3-wire</strong> with current excitation: a lead-compensating input (two matched current sources, or measuring a lead and subtracting it) cancels the leads if they are equal; what remains is the mismatch, $R_x = m\\,R_L$. On a plain divider the third (sense) wire removes one lead but the return lead stays, $R_x = R_L$; a bridge or matched currents are needed to cancel it.</li>
<li><strong>4-wire:</strong> the current flows in one pair and the voltage is sensed with the other, which carries no current: $R_x = 0$.</li>
</ul>
<p>With current excitation $V_m = I(R_T + R_x)$. With a divider (reference resistor $R_{ref}$ from $V_S$, RTD and both force leads to ground) $V_m = V_S(R_T + R_x)/(R_T + 2R_L + R_{ref})$, which the page inverts exactly for “temperature from $V_m$”.</p>`,
    },
    {
      title: 'Self-heating and the error budget',
      html: `<p>The measuring current dissipates $P = I^2R_T$ in the element, which then sits above the medium by</p>
$$\\Delta T = \\frac{P}{\\delta},$$
<p>where δ is the dissipation constant (mW/K; data sheets often give its inverse, the self-heating coefficient in K/mW). IEC 60751 limits the measuring current so that self-heating stays below 25 % of the class tolerance; for a 100 Ω wire-wound element that is usually no more than 1 mA. δ depends strongly on the mounting and the medium: a small film chip in still air may be 1–3 mW/K, the same chip in flowing water ten times more.</p>
<p>The worst-case error adds the class tolerance, the uncorrected lead error and the self-heating; the root-sum-square value treats them as independent. Leads and self-heating are systematic, so in practice they are corrected or designed down, leaving the tolerance (or the calibration uncertainty).</p>`,
    },
    {
      title: 'Practical design notes',
      html: `<ul>
<li><strong>Ratiometric readout.</strong> Deriving the ADC reference from the same excitation current through a reference resistor (TI SBAA275) makes the result independent of the current’s value; only the reference resistor’s tolerance and drift remain.</li>
<li><strong>Pt100 or Pt1000.</strong> A Pt1000 gives ten times the signal for the same current and ten times less lead error, but ten times the self-heating; use 0.1–0.3 mA.</li>
<li><strong>Thermoelectric offsets.</strong> Junctions of different metals in the leads produce microvolts; reversing the excitation and averaging removes them.</li>
<li><strong>Immersion.</strong> Heat conducted along the sheath makes a short probe read towards ambient; a common rule is at least ten sheath diameters of immersion.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 60751:2022, <em>Industrial platinum resistance thermometers and platinum temperature sensors</em>: §4.2 (equations and coefficients), Tables 1–2 (tolerance classes and ranges of validity), §5.3 (measuring current), §5.5 (connection).</li>
<li>Isotech, <em>Industrial Platinum Resistance Thermometer Tables, R(0) = 100.00 Ω, IEC 60751 Ed. 2 2008</em> (table values used in the tests).</li>
<li>Texas Instruments, SBAA275A, <em>A Basic Guide to RTD Measurements</em>, 2023: Table 1-1 (tolerance at 0 and 100 °C), §1.5.2 (self-heating), §1.3 (wiring).</li>
<li>H. L. Callendar, “On the practical measurement of temperature,” <em>Phil. Trans. R. Soc. A</em> 178, 1887; M. S. Van Dusen, “Platinum-resistance thermometry at low temperatures,” <em>J. Am. Chem. Soc.</em> 47, 1925.</li>
</ul>`,
    },
  ],
};
