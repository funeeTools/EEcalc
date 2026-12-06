import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Junction temperature and heatsinks — how this calculator works',
    lead:
      'Every method on this page is the same steady-state relation: the junction sits above a reference temperature by the dissipated power times a thermal path. The methods differ in the reference (the air, or a temperature you measured on the package or the board) and in the path (one data-sheet θJA, or a junction–case–interface–heatsink stack). The equations follow TI’s application report on package thermal metrics (SPRA953D), and every solve is the exact inverse of the same equation.',
  },
  sections: [
    {
      title: 'The thermal circuit',
      html: `<p>Heat flow behaves like current in a resistor network: power $P_D$ (W) is the current, temperature the voltage and thermal resistance $\\theta$ (°C/W) the resistance, with the ambient air as ground. One resistance from junction to air gives</p>
$$T_J = T_A + P_D\\,\\theta_{JA}$$
<p>(SPRA953D eq. 1). $\\theta_{JA}$ is measured with the part soldered to a JEDEC test board in still air (JESD51-2A with the JESD51-3 or JESD51-7 boards). In that test about 70–95 % of the heat leaves through the board, not the package surface (SPRA953D §1), so θJA describes the test board as much as the package: use it to compare packages and for a first estimate, and expect your own board to differ — by a factor of two either way is common.</p>
<p><strong>θJA on this page always means junction to ambient with no heatsink</strong>, for the board the part sits on. The data-sheet value is that number for the JEDEC board.</p>`,
    },
    {
      title: 'A heatsink: the series stack',
      html: `<p>With a heatsink the heat crosses the package to its case ($\\theta_{JC}$), the interface ($\\theta_{CS}$: grease, pad, insulator), any extra layers such as a spreader, and the heatsink to the air ($\\theta_{SA}$). If all of it takes that path (SPRA953D eq. 5; TI SLVA118A eq. 8):</p>
$$T_J = T_A + P_D\\,(\\theta_{JC} + \\theta_{CS} + \\textstyle\\sum\\theta_{layer} + \\theta_{SA})$$
<p>This is conservative (the board still carries some heat) and most accurate when $\\theta_{JC}$ is small compared with $\\theta_{JA}$, i.e. a tab or pad meant for a heatsink. Use $R_{\\theta JC(bot)}$ for a tab or exposed pad and $R_{\\theta JC(top)}$ for a heatsink glued to the plastic top. A flat extra layer of thickness $t$, conductivity $k$ and area $A$ adds $\\theta = t/(kA)$ (SPRA953D eq. 7).</p>
<p><strong>Several devices on one heatsink.</strong> With $n$ identical devices each dissipating $P_D$, the heatsink carries $nP_D$, so it rises $nP_D\\theta_{SA}$ above the air, and each junction sits</p>
$$T_J = T_A + nP_D\\,\\theta_{SA} + P_D\\,(\\theta_{JC} + \\theta_{CS} + \\textstyle\\sum\\theta_{layer})$$
<p>Per device the heatsink counts as $n\\,\\theta_{SA}$. Devices with different powers need a network calculation.</p>
<p><strong>The board path in parallel.</strong> When θJA is known for your board without a heatsink, SPRA953D eq. 6 puts it in parallel with the stack:</p>
$$T_J \\approx T_A + P_D\\,\\frac{\\theta_{JA}\\,(\\theta_{JC} + \\theta_{CS} + \\theta_{SA})}{\\theta_{JA} + \\theta_{JC} + \\theta_{CS} + \\theta_{SA}}$$
<p>(here with the layers and $n\\theta_{SA}$ in the stack). It is an approximation: θJA already contains the heat that left through the package top, which the heatsink now takes, so the package surface is counted twice. With the data-sheet JEDEC θJA and a part whose θJC is tiny, the error is large (LM317 TO-220, 5 W at 50 °C, θCS 0.5, θSA 10: 86.5 °C with eq. 6 against 103.0 °C with eq. 5). The page therefore switches the board path off when you pick data-sheet values, and warns when you combine them. The share of heat through each path is $\\theta_{JA}/(\\theta_{JA} + \\theta_{stack})$ through the heatsink, the rest through the board.</p>`,
    },
    {
      title: 'Measured temperatures: ΨJT and ΨJB',
      html: `<p>On a working board it is easier to measure the package top or the board next to the part than to know θJA. The characterization parameters turn such a reading into the junction temperature (SPRA953D eq. 8 and 9):</p>
$$T_J = T_T + P_D\\,\\Psi_{JT}\\qquad T_J = T_B + P_D\\,\\Psi_{JB}$$
<p>Ψ is <em>not</em> a thermal resistance: only 5–40 % of the heat flows through the top and 60–95 % through the leads and board (SPRA953D §1, §2.2, §5.1), yet Ψ is defined with the total power. It works because the data-sheet test splits the heat much like a real board does. ΨJT is small (SPRA953D quotes 0.5–2 °C/W for plastic packages against 4–15 °C/W for θJC), so the top temperature is close to the junction; ΨJB is close to θJB because the board carries most of the heat.</p>
<p>Two common mistakes: using θJC with a measured top temperature ($T_C + P\\theta_{JC}$ assumes all heat leaves through the top and gives far too hot an answer), and using ΨJT with a heatsink on the top (the heat split then changes; use the heatsink method, SPRA953D §3.2). Measure with a fine thermocouple (36 gauge or thinner) glued to the centre of the top, or an IR camera; a handheld IR thermometer’s spot is too large.</p>`,
    },
    {
      title: 'Do I need a heatsink?',
      html: `<p>A heatsink is not needed when the part alone meets the target: $T_A + P_D\\,\\theta_{JA} \\le T_J$. That one test decides “no heatsink needed” in the heatsink method, with or without the board path. Otherwise the largest heatsink resistance that still meets the target follows from the stack (SLVA118A eq. 10):</p>
$$\\theta_{SA} \\le \\frac{1}{n}\\left(\\frac{T_J - T_A}{P_D} - \\theta_{JC} - \\theta_{CS} - \\textstyle\\sum\\theta_{layer}\\right)$$
<p>With the board path, the needed path $\\theta_{need} = (T_J - T_A)/P_D$ is first converted to the stack that gives it in parallel with θJA: $\\theta_{stack} = 1/(1/\\theta_{need} - 1/\\theta_{JA})$. A negative answer means even an ideal heatsink ($\\theta_{SA} = 0$) is not enough: the junction-to-heatsink part of the path alone is too hot, so the fix is less power, a better interface, a part with lower θJC, or more devices sharing the load. A required θSA below about 0.3 °C/W is beyond natural-convection extrusions and needs forced air, a cold plate or heat pipes.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>All methods are linear in the unknowns, so every solve is a closed-form inverse of the one forward equation, and feeding a solved value back reproduces the target exactly. The junction temperature box becomes the <em>target</em> when you solve for anything else.</p>
<ul>
<li><strong>Max power</strong> (θ methods): $P_D = (T_J - T_A)/\\theta$, per device with several on one heatsink. Not offered with a measured temperature, because the reading itself changes with the power.</li>
<li><strong>Max ambient</strong>: $T_A = T_J - P_D\\,\\theta$.</li>
<li><strong>Required θSA</strong>: as above; “—” with NO HEATSINK NEEDED when the part alone is cool enough, or when the answer is beyond this page’s 10 000 °C/W (practically no heatsink).</li>
<li><strong>Top or board reading limit</strong>: $T_T = T_J - P_D\\,\\Psi_{JT}$ — the highest reading that still means the target junction temperature.</li>
</ul>
<p>The status badge judges the junction (analysed, or the target when solving) against the rating: TOO HOT above it, MARGINAL within 10 °C, else PASS.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Keep margin.</strong> θJA on your board, θSA at your airflow and the interface after assembly all differ from the data sheets. Design to a junction 10–25 °C below the rating.</li>
<li><strong>Interfaces matter.</strong> onsemi’s measurements (AN1040, Table 1) show a TO-220 at 1.0 °C/W metal-to-metal with grease, 1.6 °C/W on greased 2-mil mica and 3.4 °C/W on dry mica: a dry insulator can cost more than the heatsink saves. With an insulator, use grease; better, isolate the whole heatsink and mount the part bare. Values depend on torque and flatness; use your interface maker’s data for other packages.</li>
<li><strong>Heatsink θSA</strong> depends on airflow, orientation, the total power and the fin temperature; read it from the heatsink data sheet at your conditions (see the heatsink-selection page for sizing one).</li>
<li><strong>Pulsed power.</strong> These are steady-state numbers. For pulses shorter than the package and heatsink time constants (seconds to minutes) use the transient thermal impedance curve from the data sheet.</li>
<li>A heatsink above about 70 °C is a burn hazard to touch.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Texas Instruments, “Semiconductor and IC Package Thermal Metrics,” application report SPRA953D, Dec. 2003, rev. March 2024 — eq. 1, 5, 6, 7, 8, 9; §1, §2.2, §3.2, §5.1.</li>
<li>B. Hunter, P. Rowland, “Linear Regulator Design Guide for LDOs,” Texas Instruments SLVA118A, 2003, rev. June 2008 — §5, eq. 8–10; θCS ≈ 0 for a soldered pad.</li>
<li>B. Roehr, “Mounting Considerations for Power Semiconductors,” onsemi application note AN1040/D — Table 1 (interface thermal resistance by package, torque and insulator).</li>
<li>Texas Instruments data sheets, Thermal Information tables: LM317 (SLVS044Z, April 2025, §6.4–6.5), LM358 (SLOS068AB, Oct. 2024, §5.4), TLV755P (SBVS320D, Sept. 2024, §5.4).</li>
<li>JEDEC JESD51-2A (natural-convection θJA, ΨJT), JESD51-3 / JESD51-7 (low- and high-conductivity test boards), JESD51-6 (ΨJB) — as summarised in SPRA953D.</li>
</ul>`,
    },
  ],
};
