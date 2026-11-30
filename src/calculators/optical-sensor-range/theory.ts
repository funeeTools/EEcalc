import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Optical sensor range — how this calculator works',
    lead:
      'A reflective (proximity or presence) sensor sends infrared light at a target and measures the fraction that a diffuse surface scatters back into a photodiode. This page follows that light with the inverse-square law and Lambert’s cosine law, adds the ambient light and the noise of the receiver, and finds the distance at which the signal falls to what the detector needs, with a safety factor on top.',
  },
  sections: [
    {
      title: 'Emitter beam',
      html: `<p>LED and laser data sheets give the on-axis radiant intensity $I_e$ (mW/sr) and the angle of half intensity $\\varphi_{1/2}$. A beam $I(\\theta) = I_e\\cos^m\\theta$ has half intensity at $\\varphi_{1/2}$ when</p>
$$m = -\\frac{\\ln 2}{\\ln\\cos\\varphi_{1/2}},\\qquad P_e = \\int I\\,d\\Omega = \\frac{2\\pi I_e}{m+1}$$
<p>$m = 1$ ($\\varphi_{1/2} = 60°$) is a bare Lambertian chip; a ±17° lensed LED has $m \\approx 15$. The irradiance on a surface square to the axis at distance $d$ is $E = I_e/d^2$ on the axis.</p>`,
    },
    {
      title: 'Diffuse target and received power',
      html: `<p>A Lambertian surface of reflectance $\\rho$ under irradiance $E$ has the same radiance $L = \\rho E/\\pi$ in every direction. A receiver of area $A_r$ beside the emitter collects $L\\,dA\\cos\\theta\\cdot A_r\\cos\\theta/r^2$ from each element of the target. With $r = d/\\cos\\theta$ and $E(\\theta) = I_e\\cos^{m+3}\\theta/d^2$, integrating over a disc seen within the half-angle $\\alpha$ gives</p>
$$P_r = \\frac{2\\rho A_r I_e}{(m+5)\\,d^2}\\left(1 - \\cos^{m+5}\\alpha\\right),\\qquad \\alpha = \\min\\left(\\arctan\\frac{D_t}{2d},\\ \\beta\\right)$$
<p>Two limits matter. A target larger than the beam and the view (a wall) returns $P_r = 2\\rho A_rI_e/((m+5)d^2)$, falling as $1/d^2$ — and, for a narrow beam, close to $\\rho A_r P_e/(\\pi d^2)$. A target much smaller than the beam intercepts only $I_eA_t/d^2$ and returns $P_r = \\rho A_r I_e A_t/(\\pi d^4)$, falling as $1/d^4$ like a radar echo. That is why data sheets quote range on a large card of known reflectance (the white and 18 % grey sides of the photographic test card); range scales as $\\sqrt{\\rho}$ in the $1/d^2$ regime.</p>`,
    },
    {
      title: 'Ambient light, noise and the detection criterion',
      html: `<p>The receiver also sees the scene lit by ambient light. A diffuse scene of reflectance $\\rho$ under in-band irradiance $E_a$ has radiance $\\rho E_a/\\pi$, and a receiver with a half field of view $\\beta$ collects $P_a = \\rho E_a A_r\\sin^2\\beta$. Both powers become photocurrents $I = \\mathcal{R}\\tau P$ (responsivity and optics transmission). The rms noise in a bandwidth $B$ is</p>
$$i_n = \\sqrt{2q\\,(I_s + I_a + I_d)\\,B + i_{amp}^2 B}$$
<p>Ambient light adds shot noise even when its DC level is removed by modulation and filtering. The detector needs either a fixed current $I_{min}$ or an SNR $S$; the second gives $I_{req} = S^2qB + \\sqrt{(S^2qB)^2 + S^2(2q(I_a+I_d)B + i_{amp}^2B)}$. The signal must reach $SF\\cdot I_{req}$, the safety factor (excess gain) covering dirt, ageing, tolerances and misalignment.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<ul>
<li><strong>Analysis:</strong> signal, SNR and margin at the distance you enter, plus the maximum range.</li>
<li><strong>Maximum range:</strong> Brent’s method finds the distance where $I_s(d) = SF\\cdot I_{req}$ on the same forward model (the signal falls monotonically with distance).</li>
<li><strong>Emitter intensity:</strong> the received power is proportional to $I_e$ and the required current does not depend on it, so $I_e$ is scaled exactly to give a margin of 1 at the entered distance.</li>
</ul>`,
    },
    {
      title: 'Practical notes and limits',
      html: `<ul>
<li>The model assumes emitter and receiver side by side and far from the target. At a few centimetres the parallax between the two beams and their fields of view decide the signal — and there is a blind zone near the sensor.</li>
<li>Glossy targets are not Lambertian: square to the beam they return far more, tilted almost nothing. Dark materials can be below 5 % in the near infrared, and some black plastics are bright there.</li>
<li>Pulsed drive (1 A for 100 µs) raises $I_e$ roughly in proportion to the current; synchronous detection removes the ambient DC but not its shot noise.</li>
<li>No atmospheric loss, no crosstalk through the cover glass (often the real limit of proximity sensors behind a window).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>W. R. McCluney, <em>Introduction to Radiometry and Photometry</em>, 2nd ed., Artech House, 2014, ch. 2–3 (intensity, radiance, Lambertian sources).</li>
<li>W. L. Wolfe, <em>Introduction to Radiometry</em>, SPIE Press, 1998.</li>
<li>Vishay data sheets TSAL6200 (doc. 81010) and VSLY5850 (doc. 83160); BPW34 (doc. 81521). Hamamatsu S5971 (KPIN1025E).</li>
</ul>`,
    },
  ],
};
