import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: '4–20 mA current loops — how this calculator works',
    lead:
      'A 4–20 mA loop carries a measurement as a current, which is the same everywhere in a series circuit and so unaffected by cable resistance as long as the supply has the voltage to push it. This page scales between the process value and the current, checks the loop’s voltage budget against the transmitter’s minimum terminal voltage (and solves for the minimum supply or the longest cable), classifies the current under NAMUR NE 43, and works out the sense-resistor voltage, the ADC code and the power a 2-wire transmitter has to live on.',
  },
  sections: [
    {
      title: 'Scaling',
      html: `<p>The current is a straight line through the two range points:</p>
$$I = I_{lo} + \\frac{PV - PV_{lo}}{PV_{hi} - PV_{lo}}\\,(I_{hi} - I_{lo}),\\qquad PV = PV_{lo} + \\frac{I - I_{lo}}{I_{hi} - I_{lo}}\\,(PV_{hi} - PV_{lo}).$$
<p>The live zero (4 mA rather than 0) lets a receiver tell a zero reading from a broken wire, and leaves the transmitter a few milliamps to power itself. A reverse-acting transmitter simply has $PV_{hi} < PV_{lo}$.</p>`,
    },
    {
      title: 'Loop voltage budget',
      html: `<p>Everything in the loop is in series, so the transmitter gets what the supply leaves after the drops:</p>
$$V_{tx} = V_S - I\\,R_{loop} - V_o,\\qquad R_{loop} = 2\\ell r_w + R_s + R_{bar} + R_o.$$
<p>The transmitter regulates the current only while $V_{tx}$ stays at or above its minimum (lift-off, compliance) voltage $V_{tx,min}$. The check has to hold at the highest current it will ever drive, $I_{max}$: not just 20 mA but the 20.5 mA over-range limit and, for diagnostics to work, the upscale alarm current (21 mA or more). That gives the three closed-form design answers this page solves for:</p>
$$V_{S,min} = V_{tx,min} + I_{max}R_{loop} + V_o,\\qquad R_{loop,max} = \\frac{V_S - V_o - V_{tx,min}}{I_{max}},\\qquad \\ell_{max} = \\frac{R_{loop,max} - R_s - R_{bar} - R_o}{2 r_w}.$$
<p>The “load diagram” graph is the familiar data-sheet plot of $R_{loop,max}$ against the supply. Cable resistance is computed for copper at 20 °C from the conductor size: AWG diameters from their definition $d = 0.127\\,\\mathrm{mm}\\times 92^{(36 - n)/39}$, resistivity 1/58 Ω·mm²/m (IEC 60028). Copper gains about 0.4 % per kelvin, so leave margin for hot cable runs.</p>`,
    },
    {
      title: 'NAMUR NE 43 signal levels',
      html: `<p>NE 43 separates measurement from failure so a receiver can tell a broken transmitter from an extreme process value:</p>
<ul>
<li><strong>3.8–20.5 mA</strong>: measurement information. 3.8–4 mA and 20–20.5 mA are under- and over-range: the transmitter saturates there but the value is still a measurement.</li>
<li><strong>≤ 3.6 mA or ≥ 21 mA</strong>: failure information (downscale or upscale alarm).</li>
<li>3.6–3.8 and 20.5–21 mA are left as a gap so the two can never be confused.</li>
</ul>
<p>The low alarm sets the transmitter’s power budget: its own electronics must run on less than the lowest current it sends (3.6 mA or less), because that current flows through the transmitter whatever it is doing.</p>`,
    },
    {
      title: 'Readout and transmitter power',
      html: `<p>At the receiver a sense resistor turns the current into $V_s = I R_s$: 250 Ω gives 1–5 V (and is the classic minimum load for HART communication), 100 Ω gives 0.4–2 V. A single-ended ADC with reference $V_{ref}$ and $N$ bits reads code $\\lfloor V_s/V_{ref}\\cdot 2^N\\rceil$; one step is worth $\\Delta PV = \\frac{V_{ref}}{2^N R_s (I_{hi} - I_{lo})}|PV_{hi} - PV_{lo}|$. Choose $R_s$ so that the alarm current still fits under the reference, or the receiver cannot see an upscale alarm.</p>
<p>A 2-wire transmitter at its lowest current $I_q$ is guaranteed only $V_{tx,min}\\,I_q$ (any compliant loop may leave it just its minimum voltage); a particular loop may give more, up to $V_{tx}(I_q)\\,I_q$ with an ideal switching regulator; with a linear regulator to $V_{reg}$ its electronics get only $V_{reg}I_q$, about 12 mW at 3.3 V and 3.6 mA.</p>`,
    },
    {
      title: 'Practical design notes',
      html: `<ul>
<li><strong>Use the alarm current for the budget.</strong> A loop that just reaches 20 mA hides an upscale alarm: the transmitter runs out of voltage and the receiver sees a plausible value.</li>
<li><strong>Every series device counts.</strong> Barriers and isolators (often 300 Ω or more), loop-powered displays (a fixed 1–3 V) and HART resistors all come out of the same budget.</li>
<li><strong>Ground at one point.</strong> The receiver’s sense resistor is normally referenced to the supply common; a second ground on the transmitter side makes a ground loop in series with the signal.</li>
<li><strong>Protect the input.</strong> Field wiring can be shorted to the supply: the sense resistor must survive $V_S^2/R_s$ or be protected by a fuse or a current limiter.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>NAMUR NE 43, <em>Standardization of the signal level for the failure information of digital transmitters</em>; levels as stated in Texas Instruments DAC161S997 data sheet (SNAS621A, 2014, §“NAMUR NE43 recommendation”, Fig. 26) and AFE882H1 data sheet.</li>
<li>IEC 60381-1, <em>Analogue signals for process control systems — Part 1: Direct current signals</em> (the 4–20 mA live-zero signal).</li>
<li>ASTM B258, <em>Standard Specification for Standard Nominal Diameters and Cross-Sectional Areas of AWG Sizes of Solid Round Wires</em>; IEC 60028, <em>International standard of resistance for copper</em>.</li>
<li>Texas Instruments, DAC161S997 data sheet §8.2 (loop-powered transmitter design: supply range, current budget below 3 mA for the electronics).</li>
</ul>`,
    },
  ],
};
