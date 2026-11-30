import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Temperature scales — how this converter works',
    lead:
      'Kelvin, Celsius, Fahrenheit and Rankine are tied together by exact definitions: two offsets (273.15 and 459.67) and one ratio (9/5). A temperature reading uses both; a temperature difference uses only the ratio, which is the most common slip in temperature conversion. Type into any row and the others follow.',
  },
  sections: [
    {
      title: 'The defining relations',
      html: `<p>Thermodynamic temperature $T$ is measured in kelvins from absolute zero. Celsius temperature $t$ is defined from it with an exact offset (NIST SP 811, §4.2.1.1):</p>
$$t/{}^\\circ\\text{C} = T/\\text{K} - 273.15$$
<p>The Fahrenheit and Rankine degrees are $5/9$ of a kelvin. Rankine starts at absolute zero, Fahrenheit is offset from it by 459.67 (NIST SP 811, App. B.9):</p>
$$T/{}^\\circ\\text{R} = 1.8\\,T/\\text{K}$$
$$t/{}^\\circ\\text{F} = T/{}^\\circ\\text{R} - 459.67 = 1.8\\,t/{}^\\circ\\text{C} + 32$$
<p>All of these numbers are exact, so the page converts with one direct formula per pair of units and shows 12 significant digits. Absolute zero is $0\\ \\text{K} = -273.15\\ {}^\\circ\\text{C} = -459.67\\ {}^\\circ\\text{F} = 0\\ {}^\\circ\\text{R}$; nothing is colder, so a reading below it is rejected.</p>
<p>The two lines $t_F = 1.8\\,t_C + 32$ and $t_F = t_C$ cross at $-40$: −40 °C and −40 °F are the same temperature.</p>`,
    },
    {
      title: 'Temperatures versus temperature differences',
      html: `<p>A rise, a fall, a gradient or a temperature coefficient is a <em>difference</em>. The offsets cancel in a difference, so only the size of the degree matters (NIST SP 811, §8.5):</p>
$$\\Delta T/\\text{K} = \\Delta t/{}^\\circ\\text{C}, \\qquad \\Delta t/{}^\\circ\\text{F} = \\Delta T/{}^\\circ\\text{R} = 1.8\\,\\Delta T/\\text{K}$$
<p>So a 10 °C temperature rise in a heatsink is an 18 °F rise, not 50 °F; a thermal resistance of 2 K/W is 2 °C/W, but 3.6 °F/W; and 100 ppm/K is 55.6 ppm/°F. Choose <em>Temperature difference</em> for these: the page then converts without the offsets and shows, for contrast, the wrong figure the offset formula would give.</p>`,
    },
    {
      title: 'Kelvin, ITS-90 and the water points',
      html: `<p>Since 2019 the kelvin is fixed by the Boltzmann constant $k = 1.380\\,649\\times10^{-23}$ J/K exactly (BIPM SI Brochure, 9th ed.). Thermometers are calibrated on the International Temperature Scale of 1990 (ITS-90), whose fixed points include the triple point of water at 273.16 K (0.01 °C). The Celsius scale is no longer defined by melting ice and boiling water: water freezes at about 0 °C and, on ITS-90, boils at 1 atm slightly below 100 °C. The graph marks both points as reminders, not definitions.</p>`,
    },
    {
      title: 'Useful quantities at a temperature',
      html: `<p>The Results tab also gives two numbers an electronics engineer needs at a given temperature, both from exact SI constants:</p>
$$V_T = \\frac{kT}{q}$$
<p>the thermal voltage in the diode and transistor equations (25.69 mV at 25 °C), and the thermal noise power density</p>
$$N_0 = kT \;\\Rightarrow\; 10\\log_{10}\\frac{kT}{1\\ \\text{mW}}\\ \\text{dBm/Hz}$$
<p>the available noise power of a resistor per hertz, −174 dBm/Hz at the IEEE reference temperature of 290 K.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; the green rows are computed. Click ◎ on a green row to type in that scale instead. The diagram draws the four scales side by side to a common height, so the green line crosses each one at the same temperature. The Tables tab lists common reference temperatures in all four scales.</p>
<p>The Réaumur scale (water from 0 to 80) is not included: it is not among the units in NIST SP 811 and is no longer used in engineering.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition: §4.2.1.1 (degree Celsius), §8.5 (temperature interval and difference), Appendix B.9 (Temperature; Temperature interval).</li>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: definition of the kelvin and the exact values of $k$ and $e$; Table 4 (degree Celsius).</li>
<li>H. Preston-Thomas, “The International Temperature Scale of 1990 (ITS-90)”, <em>Metrologia</em> 27, 3–10 (1990).</li>
</ol>`,
    },
  ],
};
