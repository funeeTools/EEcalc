import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Accelerometer sensitivity and resolution — how this calculator works',
    lead:
      'This page follows an acceleration through the sensor’s sensitivity, the amplifier and the ADC to an output voltage or code, and works out the resolution in the chosen bandwidth from the sensor’s noise density and the converter step. It covers analog and digital MEMS parts, IEPE and charge-output piezoelectric sensors, tilt measurement with one axis, and the usable band below the sensor’s resonance.',
  },
  sections: [
    {
      title: 'Sensitivity chain',
      html: `<ul>
<li><strong>Analog MEMS</strong> (ADXL335): $V_{out} = V_{0g} + S\\,a$, between the output swing limits. In a ratiometric part $S$ and $V_{0g}$ scale with $V_S/V_{nom}$ (300 mV/g at 3 V becomes 330 mV/g at 3.3 V); referencing the ADC to $V_S$ cancels supply drift. A gain $G$ about the zero-g level and a unipolar $N$-bit ADC follow: one step is $V_{ref}/(2^N G S)$ in g.</li>
<li><strong>Digital MEMS</strong> (ADXL355, LIS3DH): the output is a signed code, $\\text{code} = S_d\\,a$ with $S_d$ in LSB/g, limited to $-2^{N-1} \\dots 2^{N-1}-1$; one LSB is $1/S_d$.</li>
<li><strong>IEPE</strong>: a built-in amplifier fed by a constant current outputs $S\\,a$ on top of a DC bias (about 10 V); the signal is AC-coupled into a bipolar ADC. The discharge time constant $\\tau$ sets the low corner $f_L = 1/(2\\pi\\tau)$.</li>
<li><strong>Charge output</strong>: the crystal produces $q = S_q a$; a charge amplifier outputs $V = q/C_f$ (with a sign inversion), independent of the cable capacitance. $R_f$ across $C_f$ sets the low corner $1/(2\\pi R_f C_f)$.</li>
</ul>`,
    },
    {
      title: 'Noise and resolution',
      html: `<p>MEMS and piezo noise is specified as a density $a_{nd}$ (µg/√Hz). Over a bandwidth set by a filter its rms value is</p>
$$\\sigma_n = a_{nd}\\sqrt{K \\cdot BW}$$
<p>where $K\\,BW$ is the filter’s equivalent noise bandwidth: $K = 1$ for a brick wall, $\\pi/2 \\approx 1.57$ for a single RC pole (the ADXL335 data sheet rounds it to 1.6) and $(\\pi/2n)/\\sin(\\pi/2n)$ for an $n$-pole Butterworth (1.11 for two poles). The converter adds quantisation noise of one step divided by √12, so the total is $\\sigma = \\sqrt{\\sigma_n^2 + (\\text{LSB}/\\sqrt{12})^2}$. Peak-to-peak noise is about $6.6\\sigma$ (exceeded 0.1 % of the time). Solving for the bandwidth inverts the first term; a target finer than the quantisation noise alone has no solution.</p>
<p>In a charge amplifier the op amp’s voltage noise $e_n$ is amplified by the noise gain $1 + (C_s + C_c)/C_f$, so referred to the input it is $e_n (C_s + C_c + C_f)/S_q$ per √Hz: a long cable does not change the gain, but it raises the noise.</p>`,
    },
    {
      title: 'Tilt',
      html: `<p>At rest an axis tilted by $\\theta$ from horizontal sees $a = g\\sin\\theta$. The angle is $\\theta = \\arcsin(a/g)$ and a noise $\\sigma$ blurs it by</p>
$$\\Delta\\theta \\approx \\frac{\\sigma}{g\\cos\\theta}\\ \\text{(near 0°)},\\qquad \\Delta\\theta = \\arccos\\!\\left(1 - \\frac{\\sigma}{g}\\right)\\ \\text{(at 90°)}$$
<p>The page uses the exact step for a reading σ lower, $\\Delta\\theta = \\theta - \\arcsin(\\sin\\theta - \\sigma/g)$, which gives both limits and is about 1.6× smaller than the linear estimate between 75° and 90°. Near 90° the sine is flat and a single axis is nearly blind; a second axis at right angles (θ = atan2(a_x, a_y)) gives constant resolution all round. Piezoelectric sensors do not respond to static acceleration and cannot measure tilt.</p>`,
    },
    {
      title: 'Resonance and usable band',
      html: `<p>An accelerometer is a seismic mass on a spring, a single-degree-of-freedom system with natural frequency $f_n$ and damping ratio $\\zeta$. Its amplitude response is</p>
$$|H(r)| = \\frac{1}{\\sqrt{(1-r^2)^2 + (2\\zeta r)^2}}, \\qquad r = f/f_n$$
<p>With the light damping of piezoelectric sensors ($\\zeta \\approx 0.01$–$0.05$) the response rises towards the resonance: about +5 % at $f_n/5$ and +10 % at $f_n/3$. The page finds the frequency where $|H|$ first leaves the chosen flatness band and warns when the measurement bandwidth goes past it.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Data-sheet sensitivities have ±5–10 % tolerance: calibrate against gravity (±1 g by turning the sensor over) for MEMS parts, with a shaker for piezo sensors.</li>
<li>Zero-g offset and its drift (tens of mg) dominate tilt accuracy long before the noise does.</li>
<li>The mounting (stud, adhesive, magnet) lowers the usable resonance; data-sheet values are for stud mounting.</li>
<li>The page assumes white noise; piezo sensors and amplifiers have more noise at low frequency (see the spectral noise table of the data sheet).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Analog Devices, <em>ADXL335 Small, Low Power, 3-Axis ±3 g Accelerometer</em>, data sheet Rev. 0 (sensitivity, noise density, rms noise = density × √(1.6 BW), peak-to-peak table).</li>
<li>Analog Devices, <em>ADXL354/ADXL355 Low Noise, Low Drift, Low Power, 3-Axis MEMS Accelerometers</em>, data sheet Rev. A.</li>
<li>STMicroelectronics, <em>LIS3DH MEMS digital output motion sensor</em>, data sheet (sensitivity in mg/digit, noise density, bandwidth ODR/2).</li>
<li>PCB Piezotronics, <em>Model 352C33</em> (ICP) and <em>Model 357B11</em> (charge output) specification sheets.</li>
<li>C. J. Fisher, <em>Using an Accelerometer for Inclination Sensing</em>, Analog Devices AN-1057.</li>
<li>J. Karki, <em>Signal Conditioning Piezoelectric Sensors</em>, Texas Instruments SLOA033A (charge amplifier).</li>
<li>M. Serridge, T. R. Licht, <em>Piezoelectric Accelerometers and Vibration Preamplifiers</em>, Brüel &amp; Kjær, 1987 (resonance, usable range, charge amplifier noise).</li>
</ul>`,
    },
  ],
};
