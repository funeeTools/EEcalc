import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'Battery runtime of a motor',
    lead: 'How long does a battery run a motor-driven machine? The page refers each motor’s current to the battery through its PWM driver, averages the loads over their duty, and divides the usable capacity (depth of discharge, temperature, Peukert) by that average current. It can also size the pack for a target runtime.',
  },
  sections: [
    {
      title: 'From motor current to battery current',
      html: p(
        'A PWM driver chops the pack voltage down to the mean motor voltage $V_{mot}$ (back-EMF plus $IR$). The motor current $I$ flows only during the on-time when seen from the battery, so the battery current is much smaller than the motor current at low speed. By power balance through a driver of efficiency $\\eta$:',
        '$$I_{bat,k} = \\frac{V_{mot,k}\\,I_k}{\\eta_k\\,V_{bat}}$$',
        'Other loads (controller, sensors, lights) draw their current directly. Each load runs a share $D_k$ of the time:',
        '$$\\bar I_{bat} = \\sum_k D_k\\,I_{bat,k}$$',
        'The pack voltage is taken at its nominal value $N_s V_{nom}$. As the cells discharge the voltage falls and a motor held at the same speed draws proportionally more battery current; at the cutoff the page reports by how much.',
      ),
    },
    {
      title: 'Usable capacity and runtime',
      html: p(
        '$$t = \\frac{C\\cdot DoD\\cdot f_T}{\\sum_k D_k\\,I_{bat,k}/f_P(I_{bat,k})}, \\qquad f_P(I) = \\left(\\frac{C/H}{I}\\right)^{k-1} \\text{ for } I > C/H \\text{ (else 1)}$$',
        'with the rated capacity $C$ at the rated discharge time $H$, the usable depth of discharge, the capacity factor at the operating temperature (from the cell data sheet) and Peukert’s rate factor (lead-acid $k$ = 1.1–1.3; lithium and NiMH $k \\approx 1$ — enter the data-sheet capacity at your rate instead). Peukert’s law holds for a constant current, so it is applied to each load’s own battery current while it runs (coulomb counting with Peukert). Applying it to the average current instead is never more pessimistic (Jensen’s inequality) and can be far too optimistic for short heavy bursts: a 5.4 A load at 10 % duty on a 7 Ah lead-acid battery lasts 3.75 h, not the 5.94 h the average current suggests. The page shows that average-current figure as an optimistic bound. Loads that run at the same time add their currents and cost more again. This is the battery model of the battery life page, without self-discharge, which is negligible over hours.',
      ),
    },
    {
      title: 'Cutoff voltage',
      html: p(
        'The rated capacity runs down to the end-of-discharge voltage $N_s V_{end}$. If the driver’s undervoltage lockout or the battery protection stops the system higher, part of that capacity is never used: read the share above your cutoff from the discharge curve and enter it as the usable depth. A cutoff below $N_s V_{end}$ over-discharges the cells. The page checks the cutoff and warns but does not change the runtime from it. Near cutoff the driver may also run out of duty: once the pack voltage is below the motor voltage the motor slows down before the system stops.',
      ),
    },
    {
      title: 'How solve-for works',
      html: p(
        'Runtime is the forward analysis. The capacity for a target runtime is found by Brent root finding on the same runtime equation (Peukert makes it non-linear), so feeding it back reproduces the target.',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>Use the motor current at the real working load (torque / K_t plus the no-load current), not the stall or rated current; the DC motor speed page gives the current and voltage at a load.</li><li>Start-up current is short and does not change the runtime much, but it sets the pack’s C-rate and the driver rating (H-bridge selection page).</li><li>Driver efficiency at low current is dominated by its quiescent and switching losses (motor driver power page).</li><li>Leave 10–20 % margin for ageing and cell spread.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>D. Linden, T. B. Reddy, <i>Handbook of Batteries</i>, 4th ed., McGraw-Hill, 2011 — capacity, rate and temperature effects.</li><li>W. Peukert, “Über die Abhängigkeit der Kapazität von der Entladestromstärke bei Bleiakkumulatoren”, <i>Elektrotechnische Zeitschrift</i> 18, 1897.</li><li>N. Mohan, T. M. Undeland, W. P. Robbins, <i>Power Electronics</i>, 3rd ed., Wiley, 2003 — dc motor drives fed from a chopper (ch. 13).</li><li>IEC 61960-3 (Li-ion) and IEC 61951-2 (NiMH): rated capacity at 0.2 C.</li></ol>',
      ),
    },
  ],
};
