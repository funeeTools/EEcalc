import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Sensor accuracy budget — how this calculator works',
    lead:
      'An accuracy budget lists every error of a measurement chain — sensor, signal conditioning, reference and ADC — converts each one from the unit its data sheet uses into the unit of the measured quantity, and combines them. This page gives the worst case, the root-sum-square, and the expanded uncertainty of the GUM (JCGM 100), which treats limits and typical figures differently, at a chosen reading and temperature.',
  },
  sections: [
    {
      title: 'Converting the terms',
      html: `<p>Data sheets state errors in many forms. With the full-scale span $FS$, the reading $x$, the temperature excursion $\\Delta T$ and an $N$-bit ADC, each entered half-width $a$ becomes a bound in the measurand’s unit:</p>
<ul>
<li>% FS: $a/100\\cdot FS$; ppm FS: $a\\cdot10^{-6}FS$ — offset, nonlinearity, hysteresis, repeatability;</li>
<li>% reading, ppm reading: $a/100\\cdot|x|$ — gain or span, reference accuracy;</li>
<li>LSB: $a\\cdot FS/2^N$ — INL, quantization, noise in codes;</li>
<li>absolute: $a$ in the measurand’s unit (a thermometer tolerance in °C);</li>
<li>the same per °C, multiplied by $|\\Delta T|$ — offset and span tempcos, reference drift.</li>
</ul>
<p>So every bound has the form $c_i + d_i|x|$: fixed terms and terms proportional to the reading. That is why the error in percent of reading grows without limit at small readings (the turn-down limit of a sensor).</p>`,
    },
    {
      title: 'Standard uncertainty of each term (GUM)',
      html: `<p>The GUM converts each term to a standard deviation $u_i$ according to what the figure means:</p>
<ul>
<li><strong>Limits</strong> (a data-sheet maximum, “within ±a”) with no knowledge of where inside: a rectangular distribution, $u = a/\\sqrt3$ (JCGM 100 §4.3.7). If values near the middle are more likely, a triangular one, $u = a/\\sqrt6$ (§4.3.9).</li>
<li><strong>A stated multiple of σ</strong> (noise as 1σ rms, a calibration at 2σ or 3σ): $u = a/k$ (§4.3.3). A 95 % interval of a normal distribution: $u = a/1.96$ (§4.3.4).</li>
</ul>
<p>The quantization error of an ideal converter is uniform over ±½ LSB, so 0.5 LSB with limits gives $u = q/\\sqrt{12}$, the familiar result.</p>`,
    },
    {
      title: 'Combining: worst case, RSS and expanded uncertainty',
      html: `<p>For independent errors that add directly to the result (sensitivity 1), the variances add (§5.1.2), and the expanded uncertainty applies a coverage factor (§6.2.1):</p>
$$u_c = \\sqrt{\\sum u_i^2},\\qquad U = k\\,u_c$$
<p>$k = 2$ gives about 95 % coverage and $k = 3$ about 99 % when the result is close to normal (§6.3.3) — which it is when several terms of similar size contribute. When one rectangular term dominates, the total is nearly rectangular and $k = 2$ covers essentially all of it.</p>
<p>The <strong>worst case</strong> adds the bounds linearly, $\\sum|e_i|$, taking normal terms at 3σ (a 1σ noise figure is not a bound). It is the guaranteed figure only if every limit is a hard maximum, and it grows much faster than $U$ as terms are added. The page also shows the common shortcut $\\sqrt{\\sum a_i^2}$, the RSS of the entered values without the distribution divisors, for comparison with other budgets.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<ul>
<li><strong>Total:</strong> the budget at the entered reading and $\\Delta T$.</li>
<li><strong>Lowest reading:</strong> $U(x)/x$ falls monotonically with $|x|$ toward the floor set by the reading-proportional terms alone; Brent’s method finds the reading where it equals the target in % of reading. No answer exists when that floor is above the target, or when every term is proportional to the reading.</li>
<li><strong>Largest ΔT:</strong> $U$ in % FS grows with $|\\Delta T|$ through the tempco terms; Brent’s method finds the excursion that meets the % FS target.</li>
</ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Correlated errors (two terms caused by the same reference, gain errors that a single calibration removes) must be combined into one term first: RSS assumes independence.</li>
<li>A two-point calibration removes offset and gain at the calibration temperature; keep only the residuals, the calibration standard’s uncertainty, nonlinearity, hysteresis, noise and the drift terms.</li>
<li>“Typical” data-sheet figures are often near 1σ; “maximum” figures are limits. Mixing the two without the right distribution is the most common budget error.</li>
<li>Platinum RTDs: IEC 60751 class A allows ±(0.15 + 0.002|t|) °C, a fixed plus a %-of-reading term in °C, as in the example.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>JCGM 100:2008, <em>Evaluation of measurement data — Guide to the expression of uncertainty in measurement</em> (GUM), BIPM, §4.3.3–4.3.9, 5.1.2, 6.2–6.3.</li>
<li>IEC 60751:2022, <em>Industrial platinum resistance thermometers and platinum temperature sensors</em>, tolerance classes.</li>
<li>W. Kester (ed.), <em>Data Conversion Handbook</em>, Analog Devices / Newnes, 2005, ch. 2 (ADC static errors, quantization noise $q/\\sqrt{12}$).</li>
</ul>`,
    },
  ],
};
