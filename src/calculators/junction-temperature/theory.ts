import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Junction temperature — how this calculator works',
    lead:
      'A semiconductor’s limit is the temperature of its die, the junction, which cannot be measured directly in a product. This page estimates it from the thermal metrics in the data sheet: the junction-to-ambient resistance θJA, the junction-to-case resistance with a heatsink, or the characterisation parameters ΨJT and ΨJB together with a measured package-top or board temperature. The definitions follow JEDEC JESD51 and TI’s application note SPRA953, which also explains why each metric only fits certain situations.',
  },
  sections: [
    {
      title: 'θJA: a property of the test board',
      html: `<p>In steady state the junction sits above the ambient air by the power times the thermal resistance between them:</p>
$$T_J = T_A + P_D\\,\\theta_{JA}$$
<p>$\\theta_{JA}$ is measured by JESD51-2A in still air with the part soldered to a standard test board: the low-effective-conductivity board of JESD51-3 (one signal layer) or the high-effective-conductivity 2s2p board of JESD51-7, a 76 × 114 mm card with two buried copper planes. In that test almost 70–95 % of the heat leaves the package through the leads and the board, not from the package surface (SPRA953 §1; its §2.2 quotes 60–95 % for plastic packages in general). So $\\theta_{JA}$ describes the package <em>on that board</em>. On a small two-layer board it can be twice as high, on a large multilayer board with thermal vias much lower. The TLV755P data sheet shows this for one SOT-23-5: 231 °C/W on the JEDEC board and 101 °C/W on TI’s evaluation board.</p>
<p>Use $\\theta_{JA}$ to compare packages and for a first estimate. For a design with little margin, measure (ΨJT below) or simulate your own board.</p>`,
    },
    {
      title: 'Through a heatsink: θJC + θCS + θSA',
      html: `<p>When a heatsink is attached to the case, most of the heat crosses the package to the mounting surface ($\\theta_{JC}$), the interface material ($\\theta_{CS}$) and the heatsink to the air ($\\theta_{SA}$), which add in series (SPRA953 eq. 5):</p>
$$T_J = T_A + P_D\\,(\\theta_{JC} + \\theta_{CS} + \\theta_{SA})$$
<p>Use the $\\theta_{JC}$ of the surface that touches the heatsink: $R_{\\theta JC(bot)}$ for a tab or exposed pad (TO-220, D²PAK), $R_{\\theta JC(top)}$ for a heatsink glued to the top of a plastic package. Both are measured against a cold plate (JESD51-14 for the transient dual-interface method), so they are properties of the package alone.</p>
<p>The equation ignores the heat that still leaves through the leads and the board, which makes it conservative. With <em>Board path in parallel</em> on, the page uses SPRA953 eq. 6, which treats the board as a $\\theta_{JA}$ path in parallel with the heatsink stack:</p>
$$T_J \\approx T_A + P_D\\,\\frac{\\theta_{JA}\\,(\\theta_{JC} + \\theta_{CS} + \\theta_{SA})}{\\theta_{JA} + \\theta_{JC} + \\theta_{CS} + \\theta_{SA}}$$
<p>It matters for surface-mount parts with modest heatsinks, where the board carries a real share. The result is then only as good as the $\\theta_{JA}$ you give for your board, and SPRA953 qualifies eq. 6 with “if $R_{\\theta JA}$ is known for the system configuration”. Do not use the data-sheet JEDEC value here: it was measured without a heatsink and already includes the package’s own surface and tab, which the heatsink now covers, so that heat would be counted twice. For an LM317 TO-220 at 5 W on a 10 °C/W heatsink (θCS 0.5, 50 °C ambient) it gives 86.5 °C instead of 103.0 °C. The presets therefore switch the board path off, and the page warns when it is on with a data-sheet θJA. For several devices on one heatsink, extra layers and measured interface values, use the <a href="#/thermal/heatsink-calculator">Heatsink Calculator</a>; for a general network with several parallel paths and conduction and convection helpers, use the <a href="#/thermal/thermal-resistance-network">Thermal Resistance Network</a>.</p>`,
    },
    {
      title: 'ΨJT and ΨJB: from a measured temperature',
      html: `<p>To check a real board, measure the centre of the package top $T_T$ (a 36 AWG or finer thermocouple glued on and dressed along the package, or an IR camera) or the board 1 mm from the package edge $T_B$, and use</p>
$$T_J = T_T + P_D\\,\\Psi_{JT} \\qquad T_J = T_B + P_D\\,\\Psi_{JB}$$
<p>$\\Psi_{JT}$ is defined in JESD51-2A, $\\Psi_{JB}$ in JESD51-6. They are written with Ψ, not θ, because they are <strong>not thermal resistances</strong>: in the measurement the heat flows along its natural paths, and only part of it crosses the package top, yet the temperature difference is divided by the <em>whole</em> power (SPRA953 §3). That is exactly why they work: a real board splits the heat in much the same way, so $\\Psi_{JT}$ predicts the junction well from a measured top temperature. They are small, often 0.5–2 °C/W for thin plastic packages, while $\\theta_{JC}$ is several °C/W.</p>
<p>Two common mistakes. Using $\\theta_{JC(top)}$ with a measured top temperature assumes all the heat leaves through the top and overestimates $T_J$, sometimes by tens of degrees. And Ψ must not be added in series with other resistances: it is not one. With a heatsink on the top, use the heatsink method instead (SPRA953 §3.2). Ψ varies somewhat with board and airflow (SPRA953 table 3-1), so it is most accurate on a board similar to the JEDEC one.</p>`,
    },
    {
      title: 'Derating and how the solve works',
      html: `<p>Every method has the form $T_J = T_{ref} + P_D\\,\\theta$, with $T_{ref}$ the ambient or the measured surface temperature. Holding $T_J$ at its rating gives the derating line of data sheets:</p>
$$P_{max}(T_A) = \\frac{T_{J,max} - T_A}{\\theta}$$
<p>a straight line that falls by $1/\\theta$ watts per degree and reaches zero at $T_A = T_{J,max}$. The ◎ buttons invert the same equation exactly: maximum power $P = (T_J - T_A)/\\theta$, maximum ambient $T_A = T_J - P\\theta$, the largest heatsink resistance $\\theta_{SA} = (T_J - T_A)/P - \\theta_{JC} - \\theta_{CS}$ (or the inverse of eq. 6 with the board path, which has no answer when the board alone is cool enough), and for the Ψ methods the highest surface reading that still means the target junction temperature, useful as a pass limit in a thermal test. In those modes $T_J$ is the target and $T_{J,max}$ the rating for the verdict.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Use the hot power: $R_{DS(on)}$, dropout and switching losses grow with temperature.</li>
<li>Keep 10–25 °C margin to the rating: data-sheet θ values, interface resistance and the enclosure air all scatter.</li>
<li>The rating to design to is the top of the recommended operating range, not the thermal-shutdown point (typically 150–175 °C), which only protects against faults.</li>
<li>For short pulses use the transient thermal impedance $Z_{\\theta JC}(t)$; this page is steady state.</li>
<li>The presets are the Thermal Information tables of the named TI data sheets. Another maker’s part in the same package can differ; use its own data sheet.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>JEDEC JESD51-2A, Integrated Circuits Thermal Test Method Environmental Conditions — Natural Convection (Still Air), 2008 (θJA, ΨJT).</li>
<li>JEDEC JESD51-3 / JESD51-7, low- and high-effective-thermal-conductivity test boards for leaded surface-mount packages; JESD51-6 (ΨJB, forced convection); JESD51-14 (θJC, transient dual interface).</li>
<li>Texas Instruments, SPRA953D, “Semiconductor and IC Package Thermal Metrics”, rev. March 2024 — eqs. 1, 5, 6, 8, 9; §3 on why Ψ is not θ.</li>
<li>Texas Instruments data sheets: LM317 SLVS044Z (April 2025) §6.4–6.5; LM358 SLOS068AB (October 2024) §5.4; TLV755P SBVS320D (September 2024) §5.4 and §7.1.5.</li>
</ul>`,
    },
  ],
};
