import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Cable voltage drop — how this calculator works',
    lead:
      'The current in a cable run drops voltage across the resistance and reactance of its conductors, so the load sees less than the supply. This page uses the voltage-drop formula of IEC 60364-5-52 Annex G (the same form the NEC uses) for DC, single-phase and three-phase circuits, with the conductor resistance at its operating temperature, an optional skin-effect correction and the cable reactance, compares the drop with the usual 3 % / 5 % recommendations, and solves for the longest run, the smallest standard conductor or the largest load that stays within the limit.',
  },
  sections: [
    {
      title: 'The voltage-drop formula',
      html: `<p>For a load current $I_B$ at power factor $\\cos\\varphi$ over a one-way route length $L$:</p>
$$u = b\\,\\big(R'\\cos\\varphi + X'\\sin\\varphi\\big)\\,L\\,I_B,\\qquad \\Delta u = 100\\,\\frac{u}{U}\\ \\%$$
<p>$R'$ and $X'$ are the resistance and reactance per metre of one conductor (divided by $n$ for $n$ conductors in parallel). $b = 2$ for DC and single-phase circuits, where the current flows out and back; $b = \\sqrt3$ for the line-to-line drop of a balanced three-phase circuit, compared with the line-to-line voltage $U$ (IEC writes $b = 1$ and divides the phase drop by the phase voltage, which gives the same percentage). For DC, $\\cos\\varphi = 1$ and $X'$ plays no part. When the cable reactance is not known, Annex G takes $X' = 0.08$ mΩ/m.</p>
<p>The formula is the part of the series-impedance drop that is in phase with the voltage. The exact receiving-end voltage per phase, with loop resistance $R$ and reactance $X$, is</p>
$$U_r = -I\\,(R\\cos\\varphi + X\\sin\\varphi) + \\sqrt{U_s^2 - I^2(X\\cos\\varphi - R\\sin\\varphi)^2}$$
<p>which the page shows as a check; for drops of a few percent the two agree to a small fraction of a percent of $U$.</p>`,
    },
    {
      title: 'Conductor resistance',
      html: `<p>The DC resistance at the conductor temperature $\\theta$ is</p>
$$R'_{dc}(\\theta) = R'_{20}\\,\\big(1 + \\alpha_{20}(\\theta - 20\\,^\\circ\\mathrm{C})\\big)$$
<p>with $R'_{20}$ either the IEC 60228 maximum for a standard stranded (class 2) copper conductor, or $\\rho_{20}/S$ from the resistivity (annealed copper 1/58 Ω·mm²/m, $\\alpha$ = 0.00393 /K, IEC 60028; aluminium 0.028264 Ω·mm²/m, $\\alpha$ = 0.00403 /K). The IEC 60228 values are a few percent higher than $\\rho/S$ of the nominal area, because stranding and the nominal sizes are allowances, not exact areas. Use the insulation’s maximum operating temperature (70 °C PVC, 90 °C XLPE) for a fully loaded cable: a cold-resistance calculation underestimates the drop by about 20 %.</p>
<p>At 50/60 Hz large conductors also carry less current in their centre. IEC 60287-1-1 corrects for this skin effect with</p>
$$R'_{ac} = R'_{dc}(1 + y_s),\\quad x_s^2 = \\frac{8\\pi f}{R'_{dc}}\\,10^{-7},\\quad y_s = \\frac{x_s^4}{192 + 0.8\\,x_s^4}$$
<p>(R′ in Ω/m), valid up to $x_s = 2.8$. It is negligible below about 50 mm² and reaches a few percent at 240–300 mm². The proximity effect of neighbouring conductors is not included.</p>`,
    },
    {
      title: 'Limits',
      html: `<p>IEC 60364-5-52 (Table G.52.1) recommends, from the origin of the installation to the equipment: 3 % for lighting and 5 % for other uses when the installation is supplied directly from the public low-voltage network (type A), and 6 % / 8 % when it has its own transformer (type B). The NEC informational notes recommend 3 % for a branch circuit or a feeder and 5 % for feeder and branch together. These are recommendations for performance, not safety rules; motor starting, long runs to sensitive loads and low-voltage DC systems often need tighter limits.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>The drop is linear in the length and the current, so ◎ on the length or the current solves them in closed form, $L_{max} = \\Delta u_{max} U / (b\\,I\\,Z')$ and $I_{max} = \\Delta u_{max} U/(b\\,L\\,Z')$ with $Z' = R'\\cos\\varphi + X'\\sin\\varphi$. With the load given as a power, the current is $P/(U\\cos\\varphi)$ ($P/(\\sqrt3 U\\cos\\varphi)$ for three-phase) at the nominal voltage, and ◎ gives the maximum power. ◎ on the cross-section searches the standard sizes (IEC 60228 or AWG/kcmil) for the smallest one within the limit; when even the largest is not enough, the page suggests the number of parallel conductors. The table lists the drop for every size.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The voltage drop is only one sizing criterion: the conductor must also carry the current without overheating (IEC 60364-5-52 tables, NEC 310.16) and clear a short circuit (IEC 60364-4-43); size for all three.</li>
<li>A motor draws several times its running current while starting, so the starting drop can be 3–6× the running drop.</li>
<li>Reactance dominates for large conductors at low power factor: going up in size then helps little, parallel cables or a higher voltage help more.</li>
<li>The load is taken as a constant current. A constant-power load (a switch-mode supply, a motor) draws more current as its voltage falls, so a large drop grows further.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 60364-5-52:2009, <em>Low-voltage electrical installations — Part 5-52: Selection and erection of electrical equipment — Wiring systems</em>: Annex G (voltage drop, Table G.52.1).</li>
<li>IEC 60228:2004, <em>Conductors of insulated cables</em>: Table 2, class 2 maximum resistance at 20 °C.</li>
<li>IEC 60287-1-1:2006, <em>Electric cables — Calculation of the current rating — Part 1-1</em>: §2.1.2 skin-effect factor.</li>
<li>IEC 60028 (copper) and IEC 60889 (aluminium): resistivity standards.</li>
<li>NFPA 70, <em>National Electrical Code</em>: 210.19(A) and 215.2(A) informational notes; Chapter 9 Table 9 note 2 (effective impedance $R\\cos\\theta + X\\sin\\theta$).</li>
</ul>`,
    },
  ],
};
