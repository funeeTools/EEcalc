import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Capacitor codes — how this page reads them',
    lead:
      'Small capacitors carry a short code instead of their value: digits in picofarads with a multiplier digit, or a letter in place of the decimal point, followed by a tolerance letter, often with an EIA temperature characteristic such as X7R or C0G. The page reads a code, or makes the codes for a value, and compares the value with the IEC 60063 preferred series.',
  },
  sections: [
    {
      title: 'The numeric code',
      html: `<p>The value is in picofarads. Three digits are two significant digits $d_1 d_2$ and a multiplier digit $n$:</p>
$$C = d_1 d_2 \\times 10^{n}\\ \\text{pF},\\qquad n = 0 \\ldots 7$$
<p>with two special digits for small values: $n = 9$ means $\\times 0.1$ and $n = 8$ means $\\times 0.01$. So 104 is $10\\times10^4$ pF = 100 nF, 229 is 2.2 pF and 508 is 0.5 pF (KEMET ordering information: “use 9 for 1.0 – 9.9 pF, use 8 for 0.5 – 0.99 pF”). A final 0 adds no zeros: 100 is 10 pF, a classic misreading. Four-digit codes carry three significant digits with the same multiplier (4751 = 4.75 nF), and one or two digits alone are plain picofarads (47 = 47 pF).</p>`,
    },
    {
      title: 'The letter code',
      html: `<p>IEC 60062 writes a value with a unit letter in place of the decimal point, so that a lost dot cannot change it: 4p7 = 4.7 pF, 4n7 = 4.7 nF, 100n = 100 nF, 2µ2 = 2.2 µF. Ceramic parts below 10 pF are often marked with R as the decimal point (4R7 = 4.7 pF). The page writes the letter code with up to three significant digits and picks the unit that keeps the number between 1 and 999.</p>`,
    },
    {
      title: 'Tolerance letters',
      html: `<p>A letter after the code gives the tolerance: B ±0.10 pF, C ±0.25 pF and D ±0.5 pF are absolute tolerances used for small values (below 10 pF); F ±1 %, G ±2 %, J ±5 %, K ±10 % and M ±20 % are relative; Z (+80/−20 %) belongs to general-purpose Class III ceramics. The Tables tab lists every letter with its limits for the current value, and the first graph draws the limits on the E-series ladder.</p>`,
    },
    {
      title: 'Temperature characteristic codes',
      html: `<p>Class I (temperature-compensating) ceramics are coded by their temperature coefficient: a letter for the significant figure, a digit for the multiplier and a letter for the tolerance, in ppm/°C. C0G (also sold as NP0) is $0 \\pm 30$ ppm/°C; U2J is $7.5\\times(-100) = -750 \\pm 120$ ppm/°C. The capacitance change is then about</p>
$$\\frac{\\Delta C}{C} \\approx \\alpha\\,(T - 25\\ {}^\\circ\\text{C})$$
<p>Class II and III (high-permittivity) ceramics are coded by a box instead: the low temperature (X −55, Y −30, Z +10 °C), the high temperature (2 +45, 4 +65, 5 +85, 6 +105, 7 +125, 8 +150, 9 +200 °C) and the largest capacitance change across that range (P ±10 %, R ±15 %, S ±22 %, T +22/−33 %, U +22/−56 %, V +22/−82 %, and A–F for ±1 % to ±7.5 %). X7R is therefore −55 … +125 °C within ±15 %; Y5V is −30 … +85 °C within +22/−82 %. The second graph draws this box or the Class I band.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The temperature code says nothing about <strong>DC bias</strong>: a Class II capacitor can lose a large part of its capacitance at its rated voltage, especially in small cases. Check the maker’s bias curve.</li>
<li>Class II and III ceramics <strong>age</strong>: their capacitance falls by a few percent per decade of time after the last heating above the Curie point; Class I does not age.</li>
<li>Most multilayer chip capacitors carry no marking at all; the codes here are printed on leaded discs, film and tantalum parts and used in part numbers.</li>
<li>Voltage codes are not decoded: makers use different schemes, so read the voltage from the data sheet.</li>
</ul>`,
    },
    {
      title: 'Using the page',
      html: `<p>In <em>Read</em> mode type the printed code; the capacitance row turns green and is computed. Click ◎ on it, or choose <em>Make</em>, to type a capacitance and get its codes instead. The dielectric code is optional in both modes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>IEC 60062:2016, <em>Marking codes for resistors and capacitors</em> (letter code, multiplier and tolerance letters).</li>
<li>EIA-198 (ECIA), <em>Ceramic dielectric capacitors classes I, II, III and IV</em> (temperature characteristic codes).</li>
<li>KEMET Electronics, <em>Surface mount multilayer ceramic chip capacitors, C0G dielectric</em>, ordering information (C1062, 2014): capacitance code, use of 8 and 9, tolerance letters B–M.</li>
<li>KEMET Electronics, <em>Multilayer ceramic capacitors / axial &amp; radial leaded</em> catalogue, application notes Tables 1 and 2 (EIA temperature characteristic codes) and C320 ordering information (tolerance Z).</li>
<li>IEC 60063:2015, <em>Preferred number series for resistors and capacitors</em>.</li>
</ol>`,
    },
  ],
};
