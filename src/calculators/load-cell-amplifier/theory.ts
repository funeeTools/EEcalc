import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Load-cell amplifier — how this calculator works',
    lead:
      'A load cell is a full strain-gauge bridge whose output at capacity is given in millivolts per volt of excitation. This page follows that small signal through an instrumentation amplifier (or the PGA of an HX711) into an ADC: the gain that fills the ADC, the counts per kilogram, the noise-free resolution from the amplifier, bridge and ADC noise, and the number of scale intervals the result supports.',
  },
  sections: [
    {
      title: 'Signal and gain',
      html: `<p>With rated output $C$ (V/V) and excitation $E$, the output at capacity $W_{max}$ is $V_{FS} = C\\,E$ and at load $W$ it is $V_{FS}\\,W/W_{max}$ (a 2 mV/V cell at 5 V gives 10 mV). After a gain $G$ the full-load signal uses a fraction of the ADC’s positive range</p>
$$\\eta_{FS} = \\frac{G\\,C\\,E}{V_{ref}}$$
<p>Solving for $G$ or $E$ rearranges this one equation. With a <strong>ratiometric</strong> reference, $V_{ref} = k\\,E$, the excitation cancels: $\\eta_{FS} = G\\,C/k$, and drift of the excitation supply no longer changes the reading. That is why bridge ADCs (and the HX711, with $V_{ref}$ effectively $0.5\\,AVDD$) take their reference from the excitation. Leave 10–20 % headroom: the cell’s zero balance, the dead load of the platform and overloads all add to the signal.</p>
<p>For resistor-programmed in-amps the gain resistor follows the data-sheet equation: INA128 $G = 1 + 50\\,\\text{k}\\Omega/R_G$, INA129 $G = 1 + 49.4\\,\\text{k}\\Omega/R_G$, INA125 $G = 4 + 60\\,\\text{k}\\Omega/R_G$, INA333 $G = 1 + 100\\,\\text{k}\\Omega/R_G$. The page gives the exact $R_G$ and the nearest E96 value with the gain it actually produces.</p>`,
    },
    {
      title: 'Counts and noise-free resolution',
      html: `<p>An $N$-bit ADC has $\\mathrm{LSB} = V_{ref}/2^N$ (unipolar) or $2V_{ref}/2^N$ (bipolar); the full load gives $G V_{FS}/\\mathrm{LSB}$ counts. Counts alone say little: what matters is how many of them are stable. The input-referred noise in the band $f_L … f_H$ is</p>
$$\\sigma^2 = K\\ln\\frac{f_H}{f_L} + e_n^2 (f_H - f_L) + 4kTR_b(f_H-f_L) + \\frac{\\sigma_{ADC}^2 + \\mathrm{LSB}^2/12}{G^2}$$
<p>where $e_n$ is the amplifier’s white noise density and $K$ its 1/f coefficient. Data sheets give $K$ indirectly, as the peak-to-peak noise from 0.1 to 10 Hz; the page fits it with $(v_{pp}/6.6)^2 = K\\ln 100 + 9.9\\,e_n^2$. Peak-to-peak noise is taken as 6.6 σ, so the <strong>noise-free resolution</strong> is $V_{FS}/(6.6\\,\\sigma)$ counts, or $\\log_2$ of that in bits. Raising $G$ divides the ADC’s share by $G$ until the amplifier’s own noise dominates; the first graph shows where further gain stops paying. Narrowing the bandwidth (slower data rate, more averaging) is the other lever, until 1/f noise takes over.</p>
<p>The HX711 data sheet specifies its total input noise directly (50 nV rms at gain 128 and 10 samples/s); the preset enters it as ADC noise at the PGA output.</p>`,
    },
    {
      title: 'Scale intervals (OIML R 76)',
      html: `<p>A trade scale of capacity Max and verification interval $e$ has $n = \\text{Max}/e$ intervals. OIML R 76-1 Table 3 sets the allowed $e$ and $n$ per accuracy class: class III (medium) allows $100 \\le n \\le 10\\,000$ for $0.1\\,\\text{g} \\le e \\le 2\\,\\text{g}$ and $500 \\le n \\le 10\\,000$ for $e \\ge 5$ g; class II up to 100 000. The page lists the classes whose rows admit your $e$ and $n$ (the other requirements of R 76 — minimum capacity, temperature range, the load-cell approval under R 60 — are not checked). The signal per interval at the cell, $\\Delta u = V_{FS}/n$, must not be below the indicator’s rated minimum (R 76 C.1.5); R 76 treats 1 µV/e and below as very low. For a steady display the peak-to-peak noise should stay well under one interval.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Six-wire connection.</strong> Long cables drop part of the excitation; sense lines (or a ratiometric reference taken at the cell) remove the error.</li>
<li><strong>Offset and drift</strong> of the amplifier add directly to the reading; zero-drift in-amps (INA333) remove most of it and have no 1/f noise, at the price of a higher white noise.</li>
<li><strong>Amplifier headroom.</strong> The page does not check the in-amp’s output swing or input common-mode range; a bridge at mid-supply with single-supply in-amps needs a rail-to-rail output stage and a reference pin at a suitable voltage.</li>
<li><strong>Creep, hysteresis and temperature effects</strong> of the cell are separate data-sheet items and usually exceed the electronics’ noise at full scale.</li>
</ul>
<p>For one-gauge or half-bridge sensors see the <a href="#/sensor/strain-gauge-bridge">strain-gauge bridge</a> page; for the bridge circuit itself, the <a href="#/sensor/wheatstone-bridge">Wheatstone bridge</a> page.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Texas Instruments, INA128/INA129 data sheet SBOS051 (gain equations, 8 nV/√Hz, 0.2 µV p-p); INA125 data sheet SBOS060 (G = 4 + 60 kΩ/R_G, 38 nV/√Hz, 0.8 µV p-p); INA333 data sheet SBOS445 (G = 1 + 100 kΩ/R_G, 50 nV/√Hz, 1 µV p-p).</li>
<li>Avia Semiconductor, HX711 24-bit ADC for weigh scales, data sheet (gains 32/64/128, input range ±0.5·AVDD/G, 50 nV rms input noise at gain 128, 10 SPS).</li>
<li>Analog Devices, MT-048, “Op amp noise relationships: 1/f noise, RMS noise, and equivalent noise bandwidth” (1/f + white integration, 6.6 peak-to-peak factor).</li>
<li>OIML R 76-1:2006, <em>Non-automatic weighing instruments, Part 1</em>, Table 3 (accuracy classes) and Annex C.1.5, C.3.1.1 (minimum input signal per interval).</li>
<li>Vishay Micro-Measurements, TN-507-1 (full-bridge arrangement of load-cell gauges).</li>
</ul>`,
    },
  ],
};
