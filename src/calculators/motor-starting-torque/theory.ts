import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Motor starting torque — how this calculator works',
    lead:
      'When an induction motor is switched on it draws its locked-rotor current and produces its locked-rotor torque. This page compares direct-on-line, star–delta, autotransformer and soft-starter starting for one motor and load: the starting torque and line current of each, whether the load breaks away, and the run-up time with the total inertia, from catalogue data (or a NEMA code letter) or from the per-phase equivalent circuit.',
  },
  sections: [
    {
      title: 'Starting current and code letters',
      html: `<p>The locked-rotor current is given in catalogues as a multiple of the rated current (typically 6–8 for IE3 motors), or on NEMA nameplates as a code letter: a band of locked-rotor kVA per horsepower (NEMA MG 1; NEC Table 430.7(B)). For a three-phase motor</p>
$$I_{LR} = \\frac{(\\text{kVA/hp})\\cdot P[\\text{hp}]\\cdot 1000}{\\sqrt{3}\\,V_L}$$
<p>The bands grow by about 12 % per letter (A up to 3.15, …, G 5.6–6.3, H 6.3–7.1, J 7.1–8.0, …, V 22.4 and up); this page uses the top of the band, the worst case for the supply. With the equivalent circuit the current is computed at slip 1 and the matching code letter is shown.</p>`,
    },
    {
      title: 'Torque–speed curve',
      html: `<p>With the equivalent circuit the torque at slip $s$ is the Thevenin expression of the induction-motor page,</p>
$$T(s) = \\frac{3V_{TH}^2\\,R_2/s}{\\omega_s\\left[(R_{TH} + R_2/s)^2 + (X_{TH} + X_2)^2\\right]}$$
<p>From catalogue data the page builds the curve from three points. Between rated and breakdown torque it uses the Kloss formula fitted through both,</p>
$$\\frac{T}{T_b} = \\frac{2}{s/s_k + s_k/s},\\qquad s_k = s_N\\left(m + \\sqrt{m^2 - 1}\\right),\\ m = T_b/T_N$$
<p>and from breakdown to standstill a straight line to the locked-rotor torque. Real cage motors dip to a pull-up torque somewhere in between (NEMA design B), so the catalogue-mode run-up time is an estimate; for a load close to the pull-up torque use the manufacturer’s curve.</p>`,
    },
    {
      title: 'Reduced-voltage starting',
      html: `<p>Torque is proportional to the square of the winding voltage at every slip, and the winding current to the voltage:</p>
<table><tr><th>Method</th><th>Winding voltage</th><th>Torque</th><th>Line current</th></tr>
<tr><td>Direct on line</td><td>1</td><td>1</td><td>1</td></tr>
<tr><td>Star–delta</td><td>$1/\\sqrt{3}$</td><td>1/3</td><td>1/3</td></tr>
<tr><td>Autotransformer, tap $k$</td><td>$k$</td><td>$k^2$</td><td>$k^2$</td></tr>
<tr><td>Soft starter, voltage $u$</td><td>$u$</td><td>$u^2$</td><td>$u$</td></tr></table>
<p>The autotransformer is the most torque per line ampere, because the transformer steps the current down. A soft starter (phase-angle control) reduces the current only in proportion to the voltage but costs torque with its square. Star–delta needs a motor that runs in delta at the supply voltage. On this page the reduced voltage is held until the run-up stalls, at 98 % of the speed where motor and load torque meet; then full voltage applies. Changing over early (a heavy load on star) causes a second current peak nearly as large as a direct start.</p>`,
    },
    {
      title: 'Breakaway and run-up time',
      html: `<p>The motor starts if its starting torque exceeds the breakaway torque of the load. It then accelerates according to $J\\,d\\omega/dt = T_m(\\omega) - T_L(\\omega)$, so the run-up time is</p>
$$t_a = J\\int_0^{\\omega_{end}} \\frac{d\\omega}{T_m(\\omega) - T_L(\\omega)}$$
<p>with $J$ the total inertia referred to the motor shaft (a load behind a gear of ratio $i$ counts $J_L/i^2$). The integral runs to rated speed or to 98 % of the full-voltage operating speed, whichever is lower (the operating point itself is only approached asymptotically), and is evaluated with Simpson’s rule. Fans and pumps ($T_L \\propto n^2$) need little torque at low speed; conveyors and hoists need their full torque from standstill. Since $t_a$ is proportional to $J$, the page can also solve for the largest inertia that starts within a given time — useful against the motor’s safe stall time and the overload-relay trip class.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, §7-5 (torque–speed characteristic), §7-9 (starting induction motors, code letters).</li>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives</em>, 4th ed., Newnes, 2013, §1.7 (acceleration), ch. 6 (induction motor starting).</li>
<li>I. Boldea, S. A. Nasar, <em>The Induction Machine Handbook</em>, CRC Press, 2002 (Kloss formula).</li>
<li>NEMA MG 1, <em>Motors and Generators</em>, locked-rotor code letters; NFPA 70 (NEC) Table 430.7(B). Values as reproduced in US DOE, <em>Motor Systems Tip Sheet #6</em> (2012) and EEPower, “The meaning behind motor and multi-motor marking” (2024).</li>
</ul>`,
    },
  ],
};
