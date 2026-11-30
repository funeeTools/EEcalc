import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Hall sensor and magnet — how this calculator works',
    lead:
      'A Hall sensor turns the flux density perpendicular to its package into a voltage (linear sensors) or an on/off output (switches). This page computes the field of a cylinder or block magnet on its axis in closed form, follows it through the sensor’s transfer function and an ADC, and solves for the air gap that gives a target field or output.',
  },
  sections: [
    {
      title: 'Field of a magnet on its axis',
      html: `<p>A uniformly magnetised magnet with remanence $B_r$ behaves like two sheets of magnetic charge on its pole faces, $\\sigma = \\pm B_r/\\mu_0$. On the axis, outside the magnet, each face contributes in proportion to the solid angle $\\Omega$ it subtends at the point, so</p>
$$B(z) = \\frac{B_r}{4\\pi}\\big[\\Omega_{near}(z) - \\Omega_{far}(z+L)\\big]$$
<p>where $z$ is the distance from the near face and $L$ the length along the magnetisation. A disc of radius $R$ subtends $\\Omega = 2\\pi(1 - z/\\sqrt{z^2+R^2})$, which gives for a <strong>cylinder</strong></p>
$$B(z) = \\frac{B_r}{2}\\left[\\frac{z+L}{\\sqrt{R^2+(z+L)^2}} - \\frac{z}{\\sqrt{R^2+z^2}}\\right]$$
<p>and a rectangle $a \\times b$ subtends $\\Omega = 4\\arctan\\frac{ab}{2z\\sqrt{4z^2+a^2+b^2}}$, which gives for a <strong>block</strong></p>
$$B(z) = \\frac{B_r}{\\pi}\\left[\\arctan\\frac{ab}{2z\\sqrt{4z^2+a^2+b^2}} - \\arctan\\frac{ab}{2(z+L)\\sqrt{4(z+L)^2+a^2+b^2}}\\right]$$
<p>Both are exact for an ideal magnet (rigid, uniform magnetisation, recoil permeability 1). NdFeB and SmCo (μ<sub>rec</sub> ≈ 1.05) follow them within a few percent; ferrite less well; Alnico is left out because its magnetisation sags in short shapes. At the face of a long magnet $B \\to B_r/2$; far away the field falls as $1/z^3$, like a dipole. The Hall element sits below the package face, so the page evaluates $B$ at the gap plus the element depth.</p>
<p>$B_r$ falls reversibly with temperature, $B_r(T) = B_r(20\\,°\\text{C})\\,[1 + \\alpha(T - 20\\,°\\text{C})]$, with $\\alpha \\approx -0.12\\,\\%/°\\text{C}$ for NdFeB, $-0.035\\,\\%/°\\text{C}$ for Sm₂Co₁₇ and $-0.2\\,\\%/°\\text{C}$ for ferrite.</p>`,
    },
    {
      title: 'Linear sensors',
      html: `<p>A linear Hall IC outputs</p>
$$V_{out} = V_Q + S\\,B\\,[1 + STC\\,(T - 25\\,°\\text{C})]$$
<p>inside its linear output range $V_L \\le V_{out} \\le V_H$, and clips outside it. Data sheets count $B$ positive when a south pole faces the marked side. In a <strong>ratiometric</strong> part (DRV5055, A1324) both $V_Q$ and $S$ scale with $V_{CC}/V_{nom}$; with the ADC referenced to the same supply, supply drift cancels. Parts such as the DRV5055A raise their sensitivity by about +0.12 %/°C to cancel the fall of an NdFeB magnet. Units: 1 mT = 10 G, so 1 mV/G = 10 mV/mT.</p>
<p>A bare <strong>Hall plate</strong> of thickness $t$ with $n$ carriers per m³ and a control current $I$ gives $V_H = I B / (n q t)$, the Hall coefficient being $R_H = 1/(nq)$. Real plates give somewhat less (Hall factor and shorting by the contacts) and have an offset that dominates at low field, so calibrate.</p>
<p>The ADC code is $\\lfloor V_{out}/V_{ref}\\cdot 2^N \\rfloor$; one LSB corresponds to $V_{ref}/(2^N S)$ of field. The sensor noise is $B_n = B_{ND}\\sqrt{BW}$ rms (about 6.6× that peak-to-peak), and divided by the field gradient $dB/dz$ it becomes a position noise.</p>`,
    },
    {
      title: 'Switches and latches',
      html: `<p>A Hall switch turns on when $B$ rises above its operate point $B_{OP}$ and off when it falls below the release point $B_{RP} < B_{OP}$. Along the magnet axis the field falls monotonically with the gap, so the switch operates inside the gap where $B = B_{OP}$ and releases beyond the gap where $B = B_{RP}$: the hysteresis in field becomes a hysteresis in distance. A latch has $B_{RP} < 0$ and only releases on the opposite pole. Use the data sheet’s minimum and maximum $B_{OP}$ / $B_{RP}$ with the minimum $B_r$ to check the worst case.</p>`,
    },
    {
      title: 'Solving for the gap',
      html: `<p>For a target field, or a target output converted to a field with $B = (V_{out} - V_Q)/S$, the page finds the gap by bisection on the monotone axial field: the answer is unique. It reports no solution when the target needs more field than the magnet gives with the package touching it, the opposite pole, or an output at the clipping limit (where the field cannot be read back). With “Field given directly” the same output target solves for the field instead.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The formulas hold on the axis. A sideways offset of a fraction of the magnet size lowers the field noticeably; steel nearby (a shaft, a bracket) concentrates or shunts it.</li>
<li>Tolerances add up: B_r ±3 %, sensitivity ±5 %, the gap and the element depth (±0.05–0.1 mm). Near the magnet the field changes fastest, which is good for resolution but bad for tolerance to the gap.</li>
<li>Keep NdFeB below its grade’s maximum temperature (80 °C for N grades): above it the loss is permanent.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>E. P. Furlani, <em>Permanent Magnet and Electromechanical Devices</em>, Academic Press, 2001, ch. 4 (charge model of a permanent magnet).</li>
<li>Magnetic Materials Producers Association, <em>Standard Specifications for Permanent Magnet Materials</em>, MMPA Standard No. 0100-00, tables III-1, III-5, IV-1, IV-4.</li>
<li>Eclipse Magnetics, <em>Technical Data Sheet — NdFeB Magnets</em> (minimum B_r per grade, reversible temperature coefficients).</li>
<li>Texas Instruments, <em>DRV5055 Ratiometric Linear Hall-Effect Sensor</em>, SBAS640C (eq. 1 and its worked example); <em>DRV5053 Analog-Bipolar Hall Effect Sensor</em>, SLIS153D; <em>DRV5023 Digital-Switch Hall Effect Sensor</em>, SLIS151G.</li>
<li>Allegro MicroSystems, <em>A1324, A1325, A1326 Low-Noise Linear Hall-Effect Sensor ICs with Analog Output</em>, data sheet.</li>
<li>R. S. Popović, <em>Hall Effect Devices</em>, 2nd ed., IOP Publishing, 2004 (Hall voltage of a plate).</li>
</ul>`,
    },
  ],
};
