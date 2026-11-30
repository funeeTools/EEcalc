import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'H-bridge selection',
    lead: 'An H-bridge drives a brushed DC motor in both directions from one supply. Choosing one comes down to three numbers: the start-up (stall) current it must survive, the highest bus voltage it will see, and the heat it makes at the working current. The page works these out for your motor, then checks five common driver ICs, or a discrete MOSFET bridge, against them.',
  },
  sections: [
    {
      title: 'Start-up and stall current',
      html: p(
        'A motor at standstill has no back-EMF, so at start-up (and when it stalls) only resistance limits the current: the winding and brushes $R_M$ and the two conducting switches.',
        '$$I_{stall} = \\frac{V_{bus}}{R_M + R_{HS} + R_{LS}}$$',
        'This is typically 5–10 times the running current. Every bridge must either carry it for the start-up time or limit it: integrated drivers regulate the current by chopping (DRV8871 ILIM resistor, DRV8874 ITRIP), and their overcurrent protection shuts the outputs off if the current passes the trip level, so a motor whose start-up current is above the OCP level never starts unless the regulation is set below it. The page uses the cold (25 °C) resistances, the worst case.',
      ),
    },
    {
      title: 'Voltage rating',
      html: p(
        'The bridge sees more than the nominal supply. When the motor brakes or is driven by its load, it acts as a generator and pushes current back into the supply; a battery absorbs it, but a bench or mains supply usually cannot, and the bus capacitor charges up. Add the supply tolerance and charger voltage. The page asks for that rise as a percentage and requires',
        '$$V_{bus,max} = V_M\\,(1 + \\Delta V_{bus}) \\le V_{M,max}$$',
        'with $V_{M,max}$ the driver’s recommended operating maximum (the absolute maximum is a damage limit, not a working voltage). For a discrete bridge the MOSFET rating must also cover the ringing at each switching edge, so only a share $k_V$ of $V_{DS,max}$ is used. If the bus can rise further, clamp it with a TVS or a brake chopper.',
      ),
    },
    {
      title: 'Losses and junction temperature',
      html: p(
        'With sign-magnitude PWM, one leg switches and the other holds the motor’s far end low. In every interval the current flows through two switches, so the conduction loss is',
        '$$P_{cond} = I_{rms}^2\\,(R_{HS} + R_{LS})(T_J), \\qquad R(T) = R_{25}\\,[1 + \\alpha\\,(T - 25\\,°\\mathrm{C})]$$',
        'The switching leg loses energy at each edge while voltage and current overlap; from the data-sheet output rise and fall times',
        '$$P_{sw} = \\tfrac12\\,V_M\\,I\\,(t_r + t_f)\\,f_{PWM}$$',
        'For a discrete bridge the edge times follow from the gate charges and the gate-drive current (the MOSFET dissipation page’s model). During each dead time the body diode carries the current, $P_{dt} = V_F\\,t_{dt}\\,f\\,(I_{pk} + I_{v})$, and the driver’s own supply current adds $P_q = V_M I_{VM}$. The die temperature is $T_J = T_A + \\theta_{JA} P(T_J)$; because the on-resistance grows with temperature this is solved in closed form, and when $\\theta_{JA}\\,\\alpha\\,P_{cond,25} \\ge 1$ there is no steady state (thermal runaway). The L298 is bipolar: its drop is a saturation voltage of 2–4 V, not a resistance, so it wastes far more power at the same current.',
        'Dead time also costs voltage: while both switches of the leg are off, the output sits at the wrong rail, so the mean motor voltage falls by about $V_M\\,t_{dt}\\,f$ per switching leg. At high PWM frequency and low duty this becomes a visible share of the motor voltage.',
      ),
    },
    {
      title: 'Gate drive: bootstrap and charge pump',
      html: p(
        'An N-channel high-side MOSFET needs its gate several volts above the supply. Integrated drivers make that voltage with an internal charge pump, so they can stay on at 100 % duty. A discrete bridge with a bootstrap supply refreshes the bootstrap capacitor only while the low side conducts, so it cannot hold 100 % duty for long; use a gate driver with a charge pump, or limit the duty. The gate charge $Q_g V_{drv} f$ per switching FET is dissipated in the gate driver, not in the MOSFETs.',
      ),
    },
    {
      title: 'How solve-for works',
      html: p(
        'The analysis checks the selected bridge at the continuous current. Solving for the continuous current finds, with Brent’s method on the same loss model, the current at which the junction reaches its limit; if the bridge stays cool even at the stall current, the answer is the stall current and the page says so. For a more detailed loss breakdown at an operating point, with ripple and slow or fast decay, use the motor driver power page.',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>Data-sheet R_θJA is measured on a JEDEC test board; a small two-layer board can be much worse, a board with large copper pours better. The DRV8871 data sheet itself reports about 2 A rms at 25 °C on a standard FR-4 board.</li><li>Startup lasts milliseconds to seconds; a short overload above the continuous rating is fine as long as the peak rating and protection allow it.</li><li>Put a bulk capacitor at the bridge supply: it carries the ripple current and absorbs braking energy.</li><li>The L298 needs four external fast diodes; the MOSFET drivers use their body diodes.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>N. Mohan, T. M. Undeland, W. P. Robbins, <i>Power Electronics: Converters, Applications and Design</i>, 3rd ed., Wiley, 2003 — switching loss (eq. 2-6), full-bridge PWM (§7-6), dead (blanking) time, dc motor drives (ch. 13).</li><li>Texas Instruments, DRV8874 data sheet, SLVSF66A (2019) — power dissipation example (eq. 8–22).</li><li>Texas Instruments, DRV8871 data sheet, SLVSCY9B (2016); DRV8833 data sheet, SLVSAR1E (2015).</li><li>STMicroelectronics, L298 data sheet, DS0218 rev 5 (2023); VNH5019A-E data sheet, DocID15701 rev 11 (2017).</li><li>J. Balogh, “Fundamentals of MOSFET and IGBT gate driver circuits”, TI SLUA618A — gate-charge switching times.</li><li>A. Hughes, B. Drury, <i>Electric Motors and Drives</i>, 4th ed., Newnes, 2013 — brushed DC motor at stall and start-up.</li></ol>',
      ),
    },
  ],
};
