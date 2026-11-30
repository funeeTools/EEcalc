import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'USB termination — how this calculator works',
    lead:
      'A USB 2.0 port terminates its data lines in three ways: the driver’s own output impedance (with a series resistor) matches the 90 Ω cable, a 1.5 kΩ pull-up in the device tells the host it is attached and at which speed, and 15 kΩ pull-downs in the host hold an empty port low. A Type-C port adds the CC line, where a source pull-up Rp and a sink pull-down Rd form a divider whose voltage tells the sink how much current it may draw. This page checks all of them against USB 2.0 chapter 7 and the Type-C specification.',
  },
  sections: [
    {
      title: 'Driver impedance and series resistors',
      html: `<p>USB 2.0 uses a 90 Ω ± 15 % differential pair, so each line sees 45 Ω in the differential mode. Full- and low-speed links are terminated at the source only: the driver, including any series resistor, must present</p>
$$Z_{DRV} = R_{drv} + R_S, \\qquad 28\\ \\Omega \\le Z_{DRV} \\le 44\\ \\Omega$$
<p>A CMOS buffer has a few ohms to fifteen ohms of its own, and the rest comes from an external resistor, which is why 22–27 Ω parts sit next to so many USB microcontrollers. A high-speed-capable transceiver must hold 45 Ω ± 10 % (40.5–49.5 Ω), because in high-speed mode the same drivers, held at SE0, are the 45 Ω parallel termination at both ends. The specification prefers a buffer under 5 Ω with the balance in $R_S$; most current PHYs calibrate the whole 45 Ω on chip.</p>
<p>In high-speed mode the transmitter steers 17.78 mA into one line, which sees 45 Ω at each end: $V_{HSOH} = 17.78\\ \\text{mA}\\times 22.5\\ \\Omega = 400$ mV, and the specification allows ± 10 %. The page shows how far your termination moves that level and the reflection $\\Gamma = (Z_{DRV} - 45)/(Z_{DRV} + 45)$.</p>`,
    },
    {
      title: 'Pull-up, pull-downs and the idle level',
      html: `<p>A full- or high-speed device pulls D+ up (a low-speed device D−) with 1.5 kΩ ± 5 % to $V_{TERM}$ = 3.0–3.6 V. The host pulls both lines down with 15 kΩ ± 5 %, so the idle line sits at</p>
$$V_{idle} = V_{TERM}\\,\\frac{R_{PD}}{R_{PU} + R_{PD}}$$
<p>which must stay between 2.7 V and 3.6 V ($V_{IHZ}$) for the host to detect the attach and the speed. The page evaluates the worst corners: 3.0 V with $R_{PU}$ 5 % high and $R_{PD}$ 5 % low gives exactly 2.70 V, so the specified parts leave no slack. A later ECN allows pull-downs up to 24.8 kΩ and a switched pull-up (900–1575 Ω idle), which raises the idle voltage toward 4 V.</p>`,
    },
    {
      title: 'Type-C CC detection',
      html: `<p>The source pulls CC up with $R_p$ (or a current source) and the sink pulls it down with $R_d$ = 5.1 kΩ:</p>
$$V_{CC} = V_{pu}\\,\\frac{R_d}{R_p + R_d} \\qquad\\text{or}\\qquad V_{CC} = I_p R_d$$
<p>Type-C Table 4-20 sets $R_p$ for each advertisement: 56 kΩ / 22 kΩ / 10 kΩ to 5 V, 36 kΩ / 12 kΩ / 4.7 kΩ to 3.3 V, or 80 / 180 / 330 µA. The sink compares $V_{CC}$ with 0.2 V, 0.66 V and 1.23 V and reads Default USB power, 1.5 A or 3.0 A; Table 4-32 gives the guaranteed windows (0.25–0.61 V, 0.70–1.16 V, 1.31–2.04 V). The page evaluates every corner of the supply range, the $R_p$ or current tolerance and $R_d$ ± 10 %, and flags any combination that leaves the window. The windows are quoted to 10 mV and the specification’s own corners reach them to within 5 mV, so that much rounding is allowed.</p>
<p>An electronically marked cable puts $R_a$ = 800–1200 Ω on the other CC pin (VCONN). The source tells it from $R_d$ by its lower voltage: below 0.15 V, 0.35 V or 0.75 V for the three advertisements (Tables 4-28 to 4-30).</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Solve for the series resistor to hit a target $Z_{DRV}$ (the window centre is a good choice: 36 Ω full speed, 45 Ω high speed), or analyse a given resistor. The relation is linear, so the solved value round-trips exactly. The Tables tab lists the E24 values with the impedance at both driver-spread corners; pick a green row.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Place series resistors next to the transceiver pins, not at the connector, so the stub between pin and resistor stays short.</li>
<li>Check the transceiver data sheet before adding $R_S$: many microcontrollers already include it, and adding another pushes $Z_{DRV}$ above 44 Ω.</li>
<li>A Type-C sink that only uses 5 V at Default power still needs both 5.1 kΩ $R_d$, one per CC pin; leaving them out means a Type-C source never turns VBUS on.</li>
<li>Do not use a single $R_d$ shared by both CC pins: a marked cable’s $R_a$ then appears in parallel and the source may read the wrong voltage.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>USB Implementers Forum, <i>Universal Serial Bus Specification</i>, Revision 2.0 (2000), chapter 7 (§7.1.1, §7.1.5, Tables 7-7 and 7-9).</li>
<li>USB-IF, <i>Pull-up/pull-down Resistors</i> Engineering Change Notice to USB 2.0.</li>
<li>USB-IF, <i>USB Type-C Cable and Connector Specification</i>, Release 1.3 (2017), §4.11, Tables 4-20 to 4-32.</li>
</ol>`,
    },
  ],
};
