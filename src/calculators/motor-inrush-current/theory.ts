import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Motor inrush current — how this calculator works',
    lead:
      'A motor at standstill has no back-EMF, so switching it on draws far more than its running current. For induction motors this page gives the locked-rotor current from the catalogue ratio or the NEMA code letter, the worst-case asymmetrical first peak from the locked-rotor power factor, and the NEC maximum ratings of fuses and breakers; for brushed DC motors it simulates the start with a voltage ramp and finds the ramp that keeps the peak below a limit.',
  },
  sections: [
    {
      title: 'Locked-rotor current of an AC motor',
      html: `<p>The steady inrush of an induction motor is its locked-rotor current: catalogue values are 5–8 × the rated current for standard motors. On NEMA nameplates the code letter states the locked-rotor kVA per horsepower; with $P$ in hp,</p>
$$I_{LR} = \\frac{(\\text{kVA/hp})\\,P\\cdot 1000}{\\sqrt{3}\\,V_L}$$
<p>This current flows for the whole run-up (see the starting-torque page for its duration), then drops to the load current.</p>`,
    },
    {
      title: 'Asymmetrical first peak',
      html: `<p>At standstill each phase is a resistance in series with an inductance, with $\\cos\\varphi_{LR}$ typically 0.2–0.5. Closing onto $v = \\sqrt{2}V\\sin(\\omega t + \\alpha)$ gives a steady sinusoid plus a decaying DC term that keeps the current continuous at $t = 0$:</p>
$$i(t) = \\sqrt{2}\\,I_{LR}\\left[\\sin(\\omega t + \\alpha - \\varphi) - \\sin(\\alpha - \\varphi)\\,e^{-t/\\tau}\\right],\\qquad \\tau = \\frac{L}{R} = \\frac{\\tan\\varphi}{\\omega}$$
<p>The first peak is largest when the contact closes near a voltage zero ($\\alpha - \\varphi \\approx -90°$). The page searches every closing angle and reports $\\kappa = i_{pk}/(\\sqrt{2}I_{LR})$, which approaches 2 as $X/R$ grows — the “up to 2.8 × the rms locked-rotor current” ($2\\sqrt{2}$) that the US DOE motor tip sheet warns of. Premium-efficiency motors have a lower locked-rotor power factor and hence a larger peak, which can trip an instantaneous breaker that tolerated the old motor. Only one phase can be at its worst angle when three poles close together.</p>`,
    },
    {
      title: 'Protective devices (NEC 430.52)',
      html: `<p>NEC Table 430.52(C)(1) (Table 430.52 before 2023) caps the branch-circuit short-circuit and ground-fault protection of a motor as a percentage of its table full-load current: for squirrel-cage, single-phase and synchronous motors 300 % for a non-time-delay fuse, 175 % for a dual-element time-delay fuse and 250 % for an inverse-time breaker; 150 % for all three with wound-rotor and DC motors. When the result is not a standard rating the next higher one may be used. These devices must ride through the inrush: a time-delay fuse carries the locked-rotor current for the run-up, while an inverse-time breaker’s instantaneous element must sit above the first peak.</p>`,
    },
    {
      title: 'DC motor start with a voltage ramp',
      html: `<p>A brushed DC motor obeys</p>
$$L\\frac{di}{dt} = V(t) - Ri - K\\omega,\\qquad J\\frac{d\\omega}{dt} = Ki - T_L$$
<p>Switched on directly, the current rises with $\\tau_e = L/R$ towards the stall current $V/R$ while the rotor accelerates with $\\tau_m = JR/K^2$; when $\\tau_m \\gg \\tau_e$ the peak is close to $V/R$. A linear voltage ramp of length $t_r \\gg \\tau_m$ keeps the motor near the ramp and the current near</p>
$$I \\approx \\frac{T_L}{K} + \\frac{J\\,V}{K^2\\,t_r}$$
<p>The equations are linear, so the page steps them with their exact matrix-exponential propagator (stable even when one time constant is far shorter than the other) and, given a peak-current limit, finds the ramp time with Brent’s method.</p>`,
    },
    {
      title: 'Related pages',
      html: '<p>Capacitor-bank and hot-plug inrush through wiring inductance are covered by the <a href="#/power/inrush-overshoot">Inrush Current &amp; Overshoot</a> page; the run-up time and reduced-voltage starters by <a href="#/motor/motor-starting-torque">Motor Starting Torque</a>.</p>',
    },
    {
      title: 'References',
      html: `<ul>
<li>US Department of Energy, <em>Avoid Nuisance Tripping with Premium Efficiency Motors</em>, Motor Systems Tip Sheet #6, DOE/GO-102012-3731, 2012.</li>
<li>NFPA 70, <em>National Electrical Code</em>, 2023, 430.52 and Table 430.52(C)(1); Table 430.7(B) (code letters). Values as summarised by L. Mari, EEPower, “Protecting motor branch circuits from short circuits and ground faults” (2024).</li>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, §7-9 (starting current, code letters).</li>
<li>A. Hughes, B. Drury, <em>Electric Motors and Drives</em>, 4th ed., Newnes, 2013, ch. 3 (DC motor transients).</li>
</ul>`,
    },
  ],
};
