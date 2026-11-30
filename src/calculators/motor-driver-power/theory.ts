import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'Motor driver power',
    lead: 'How hot does a motor driver run at a given operating point? The page splits the bridge loss into conduction, switching, dead-time and quiescent parts switch by switch, for slow or fast decay, and turns it into a junction temperature through θ_JA. It also finds the largest current, or the largest board thermal resistance, that keeps the junction at its limit.',
  },
  sections: [
    {
      title: 'Operating point',
      html: p(
        'The motor needs a mean voltage $V_{mot} = K_e\\omega + I R$ and a mean current $I$ set by the load torque. In slow decay the off-time shorts the motor through both low sides, so $V_{mot} = D V_M$; in fast decay the opposite diagonal turns on and the motor sees $-V_M$, so $V_{mot} = (2D-1) V_M$. During the on-time the winding inductance sees $V_M - V_{mot}$, which sets the ripple:',
        '$$\\Delta I_{pp} = \\frac{V_{step}}{R}\\,\\frac{(1-e^{-Dx})(1-e^{-(1-D)x})}{1-e^{-x}}, \\qquad x = \\frac{R}{L f}, \\qquad I_{rms}^2 = I^2 + \\langle \\tilde\\imath^{\\,2} \\rangle$$',
        'This is the exact periodic steady state of the winding’s $R$ and $L$ driven by a square wave of height $V_{step} = V_M$ (slow decay) or $2V_M$ (fast decay). It never exceeds $V_{step}/R$, and when the time constant $L/R$ is much longer than the PWM period it becomes the familiar small-ripple form $V_M D(1-D)/(Lf)$ in slow decay and twice that (with its own $D$) in fast decay. The RMS adds the mean square of the zero-mean ripple $\\tilde\\imath$, integrated in closed form over the two exponential segments: it is $\\Delta I_{pp}^2/12$ (a triangle) for $L/R \\gg T$ and grows towards $\\Delta I_{pp}^2/4$ (a square wave) when $L/R \\ll T$, where the triangle formula would understate the conduction loss several times. The page warns when $L/R$ is shorter than the period: the current then follows each pulse.',
      ),
    },
    {
      title: 'Loss per switch',
      html: p(
        'Forward PWM switches leg A; the current always flows through two switches. Each switch conducts for its share of the period: slow decay HS-A $D$, LS-A $1-D$, LS-B all the time; fast decay HS-A and LS-B $D$, LS-A and HS-B $1-D$.',
        '$$P_{cond,k} = s_k\\,I_{rms}^2\\,R_{on}(T_J), \\qquad R_{on}(T) = R_{25}\\,[1+\\alpha(T-25\\,°\\mathrm{C})]$$',
        'The hard-switched devices (HS-A; in fast decay also LS-B) lose energy at each edge, turning on at the valley current and off at the peak:',
        '$$P_{sw} = \\tfrac12\\,V_M\\,(I_{v}\\,t_r + I_{pk}\\,t_f)\\,f$$',
        'The devices on the other side carry the current in their body diodes during the dead time at both edges, $P_{dt} = V_F\\,t_{dt}\\,f\\,(I_{pk}+I_v)$, and the driver’s supply current adds $P_q = V_M I_{VM}$. This is the method of TI’s application note SLVA504A, whose H-bridge example (100 mΩ per FET, 1 A, 13.5 V, 50 %, 20 kHz) gives 0.474 W plus 0.135 W quiescent; the page reproduces it. Fast decay doubles the switching and dead-time loss because both legs commutate, and its larger ripple raises the conduction loss. For discrete MOSFETs the edge energy comes from the gate charges and the gate-drive current, plus the output-capacitance and body-diode recovery charge at turn-on (the MOSFET dissipation page’s model).',
      ),
    },
    {
      title: 'Junction temperature',
      html: p(
        'The die (or, for a discrete bridge, each MOSFET) settles where $T_J = T_A + \\theta_{JA}\\,P(T_J)$. Because only the conduction loss depends on temperature, this is linear in $T_J$:',
        '$$T_J = \\frac{T_A + \\theta_{JA}\\,[P_{fixed} + P_{cond,25}(1 - 25\\alpha)]}{1 - \\theta_{JA}\\,\\alpha\\,P_{cond,25}}$$',
        'When the denominator reaches zero there is no steady state: thermal runaway. Data-sheet θ_JA values are for the JEDEC test board (JESD51-7); your board can be better or worse, so solving for the largest θ_JA tells you what the layout must achieve. For a full junction–case–sink–ambient network use the junction temperature page.',
      ),
    },
    {
      title: 'How solve-for works',
      html: p(
        'The analysis computes the losses and $T_J$. The largest motor current and the largest θ_JA for the T_J limit are found with Brent’s method on the same model, so feeding them back reproduces the limit. The motor voltage stays fixed while the current is solved (the speed changes with the load in a real drive).',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>R_DS(on) roughly doubles from 25 °C to 150 °C (TI SLVA504A); use the data-sheet curve for α. The DRV8874 data sheet uses ×1.25 at 85 °C.</li><li>Start-up and stall currents are much higher than the running current; check them on the H-bridge selection page.</li><li>Current regulation (chopping) changes the operating point: the current is held at the trip level and the decay mode sets the ripple.</li><li>The supply current in fast decay partly flows back into the supply: size the bulk capacitor for it.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>Texas Instruments, “Calculating power dissipation for a H-bridge or half bridge driver”, SLVA504A (2012, rev. 2021).</li><li>Texas Instruments, DRV8874 data sheet, SLVSF66A (2019) — power dissipation example; DRV8871 SLVSCY9B; DRV8833 SLVSAR1E.</li><li>STMicroelectronics, L298 data sheet DS0218 rev 5; VNH5019A-E data sheet DocID15701 rev 11.</li><li>N. Mohan, T. M. Undeland, W. P. Robbins, <i>Power Electronics</i>, 3rd ed., Wiley, 2003 — ripple of step-down and full-bridge converters (§7-3, §7-6), dc motor drives (ch. 13).</li><li>Texas Instruments, “Semiconductor and IC package thermal metrics”, SPRA953; JEDEC JESD51-7.</li><li>J. Balogh, TI SLUA618A — gate-charge switching times.</li></ol>',
      ),
    },
  ],
};
