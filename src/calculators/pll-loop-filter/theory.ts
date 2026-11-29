import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'PLL loop filter — how this calculator works',
    lead:
      'A charge-pump PLL’s loop filter turns the phase-detector current pulses into the VCO tuning voltage and sets the loop’s bandwidth, stability and settling. This page designs the passive 2nd-order (R1, C1, C2) or 3rd-order (+ R3, C3) filter for a loop bandwidth and phase margin, rounds the parts to an E-series and analyses the rounded filter exactly: open- and closed-loop response, lock time and the attenuation of reference spurs.',
  },
  sections: [
    {
      title: 'Loop gain',
      html: `<p>The phase detector and charge pump give $K_\\phi = I_{CP}/2\\pi$ A/rad, the VCO $K_v = 2\\pi K_{VCO}$ rad/s/V and integrates frequency into phase, and the divider feeds back $1/N$. With the filter transimpedance $Z(s)$ the open-loop gain is</p>
$$G(s) = \\frac{K_\\phi K_v Z(s)}{N s} = \\frac{K\\,(1 + sT_2)}{s^2\\,A_0(1 + sT_1)(1 + sT_3)}, \\qquad K = \\frac{I_{CP}K_{VCO}}{N}$$
<p>For this page’s filter (C2 from the charge-pump node to ground, R1 in series with C1 to ground, then R3 in series to the VCO with C3 at its input) the transimpedance is exactly</p>
$$Z(s) = \\frac{1 + sT_2}{s(A_0 + A_1 s + A_2 s^2)}, \\quad T_2 = R_1C_1,\\ A_0 = C_1 + C_2 + C_3,$$
$$A_1 = R_1C_1(C_2 + C_3) + R_3C_3(C_1 + C_2), \\quad A_2 = R_1R_3C_1C_2C_3$$
<p>and $A_0 + A_1s + A_2s^2 = A_0(1 + sT_1)(1 + sT_3)$. For the 2nd-order filter $C_3 = R_3 = 0$, so $T_1 = R_1C_1C_2/(C_1 + C_2)$. The two integrators give −180°; the zero $1/T_2$ lifts the phase back and the poles take it down again, so there is a phase maximum: the design places it at the crossover (exactly for the 2nd-order filter; for the 3rd order the maximum falls slightly below $\\omega_c$ (at 0.9–1 $\\omega_c$) and is at most a few tenths of a degree above the designed margin). Banerjee names the shunt capacitor C1 and the series pair R2–C2; this page follows the R1–C1 (zero) and C2 (pole) names, so his C1 is C2 here.</p>`,
    },
    {
      title: 'Design for bandwidth and phase margin',
      html: `<p>With $\\omega_c = 2\\pi f_c$ and phase margin $\\varphi$, choose $T_1$ so that</p>
$$\\varphi = \\arctan\\frac{1}{\\omega_cT_1(1 + T_{31})} - \\arctan(\\omega_cT_1) - \\arctan(\\omega_cT_1T_{31}), \\qquad T_3 = T_{31}T_1$$
<p>(closed form $T_1 = (\\sec\\varphi - \\tan\\varphi)/\\omega_c$ for the 2nd-order filter), then $T_2 = 1/(\\omega_c^2(T_1 + T_3))$ and</p>
$$A_0 = \\frac{K}{\\omega_c^2}\\sqrt{\\frac{1 + \\omega_c^2T_2^2}{(1 + \\omega_c^2T_1^2)(1 + \\omega_c^2T_3^2)}}$$
<p>which makes $|G(j\\omega_c)| = 1$ exactly (Keese, AN-1001; Banerjee, passive filter chapters, with his γ = 1). The 2nd-order parts follow as $C_2 = A_0T_1/T_2$, $C_1 = A_0 - C_2$, $R_1 = T_2/C_1$. For the 3rd order, with $A_1 = A_0(T_1 + T_3)$ and $A_2 = A_0T_1T_3$, Banerjee’s solution is</p>
$$C_2 = \\frac{A_2}{T_2^2}\\left(1 + \\sqrt{1 + \\frac{T_2}{A_2}(T_2A_0 - A_1)}\\right), \\quad C_3 = \\frac{-T_2^2C_2^2 + T_2A_1C_2 - A_2A_0}{T_2^2C_2 - A_2}$$
$$C_1 = A_0 - C_2 - C_3, \\qquad R_1 = T_2/C_1, \\qquad R_3 = \\frac{A_2}{C_2C_3T_2}$$
<p>(checked on this page by substituting the parts back into $A_0$, $A_1$, $A_2$ and $T_2$). A passive RC ladder always has distinct poles, so as $T_{31} \\to 1$ the solution diverges ($R_3 \\to \\infty$, $C_3 \\to 0$); the page accepts ratios up to 0.95 and warns when C3 falls toward the VCO’s own input capacitance or R3 becomes very large.</p>`,
    },
    {
      title: 'Rounding and analysis',
      html: `<p>The designed parts are rounded to the chosen E-series and the rounded filter is analysed with the exact $Z(s)$: the crossover is found by Brent’s method on $|G(j\\omega)| = 1$ and the phase margin read there. Press ◎ on the bandwidth to analyse parts you have entered (an existing board, or after a substitution); press ◎ on a part to design again. Typical rounding to E24 moves the bandwidth by a few per cent and the phase margin by about a degree; E6 can move them much more.</p>`,
    },
    {
      title: 'Closed loop, lock time and spurs',
      html: `<p>The closed-loop response (output over reference, normalised to $N$) is $T = G/(1 + G)$; it passes reference and in-band noise below about $f_c$ and suppresses VCO noise there. The lock time is found by simulating the linear loop for a frequency step $\\Delta f$ and finding when the error last leaves $\\pm f_{tol}$. For comparison the page also gives the second-order estimate</p>
$$t_{lock} \\approx \\frac{-\\ln\\left(\\dfrac{f_{tol}}{\\Delta f}\\sqrt{1 - \\zeta^2}\\right)}{\\zeta\\omega_n}, \\quad \\omega_n = \\sqrt{K/A_0},\\ \\zeta = \\frac{T_2\\omega_n}{2}$$
<p>(Banerjee, lock-time chapter), which ignores the pole $T_1$ and can differ from the simulation by tens of per cent either way. Real synthesisers often lock faster with fast-lock modes, or slower for large jumps that start with cycle slips. The reference spur at $f_{PD}$ is attenuated by the open-loop gain there; the 3rd-order filter adds $\\sqrt{1 + (\\omega_{PD}R_3C_3)^2}$ on top.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>Keep $f_c \\le f_{PD}/10$: the continuous-time model then holds, the PFD sampling delay costs little phase, and the spurs are well filtered (Gardner’s stability limit for sampled charge-pump loops lies in the region of $f_{PD}/\\pi$, and phase margin is lost long before; the page refuses bandwidths from $f_{PD}/\\pi$ up and warns above $f_{PD}/10$).</li>
<li>Design at the mid-band $K_{VCO}$ and check the ends of the tuning range: $K_{VCO}$ often varies by 2:1, which moves $f_c$ in proportion and changes the phase margin.</li>
<li>Use C0G/NP0 or film capacitors for C1 and C2 where possible: X7R loses capacitance with bias voltage and has dielectric absorption, which slows the final settling.</li>
<li>Include the VCO tuning-port capacitance in C3, and the charge-pump compliance range when choosing large values of R3.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>D. Banerjee, <i>PLL Performance, Simulation and Design</i>, 5th ed., Dog Ear Publishing, 2017 (passive 2nd- and 3rd-order loop filters, lock time, spurs).</li>
<li>W. O. Keese, <i>An Analysis and Performance Evaluation of a Passive Filter Design Technique for Charge Pump Phase-Locked Loops</i>, National Semiconductor (now TI) Application Note AN-1001, 1996.</li>
<li>F. M. Gardner, “Charge-pump phase-lock loops,” <i>IEEE Trans. Commun.</i> 28(11), 1980, pp. 1849–1858.</li>
<li>Analog Devices, MT-086, <i>Fundamentals of Phase Locked Loops (PLLs)</i>, 2009.</li></ul>`,
    },
  ],
};
