import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Transformer turns ratio — how this calculator works',
    lead:
      'Two windings on one magnetic core see the same flux, so their voltages are in the ratio of their turns and their currents in the inverse ratio. This page solves the turns ratio relations for any one of N₁, N₂, V₁ and V₂, reflects a load impedance to the primary, and — with winding resistance, leakage reactance and a magnetising inductance — gives the loaded secondary voltage, the regulation, the losses and the input current from the standard approximate equivalent circuit. A Faraday’s-law check tells whether the core flux stays below its limit.',
  },
  sections: [
    {
      title: 'The ideal transformer',
      html: `<p>With turns ratio $a = N_1/N_2$:</p>
$$\\frac{V_1}{V_2} = \\frac{N_1}{N_2} = a,\\qquad \\frac{I_1}{I_2} = \\frac{1}{a},\\qquad Z_1 = a^2 Z_L$$
<p>The last relation is impedance reflection: a load $Z_L$ on the secondary looks like $a^2 Z_L$ from the primary. To match a source that wants to see $Z_1$ to a load $Z_L$, use $a = \\sqrt{Z_1/Z_L}$ (for example 5 kΩ to 8 Ω needs 25 : 1).</p>`,
    },
    {
      title: 'Real windings: the approximate equivalent circuit',
      html: `<p>Each winding has a resistance $R$ and a leakage reactance $X$ (flux that links only that winding). Referred to the primary and lumped in series with an ideal $a:1$ transformer:</p>
$$Z_{eq} = (R_1 + a^2 R_2) + j\\,(X_1 + a^2 X_2)$$
<p>The magnetising inductance $L_m$ and the core-loss resistance $R_c = V_1^2/P_{core}$ are moved to the primary terminals (the “cantilever” approximation), where they draw the no-load current $V_1/(\\omega L_m)$ and $P_{core}/V_1$ without affecting the secondary. For a load current $I_2$ at power factor $\\cos\\varphi$ (φ &gt; 0 lagging), with $I' = I_2/a$ and $V_2' = aV_2$, the phasor triangle gives exactly</p>
$$V_1^2 = \\left(V_2' + I'(R\\cos\\varphi + X\\sin\\varphi)\\right)^2 + \\left(I'(X\\cos\\varphi - R\\sin\\varphi)\\right)^2$$
<p>and for a load impedance the series circuit is a complex divider, $V_2' = V_1\\,a^2 Z_L/(Z_{eq} + a^2 Z_L)$. The regulation is $\\mathrm{VR} = (V_{2,nl} - V_{2,fl})/V_{2,fl}$ with $V_{2,nl} = V_1/a$. It is largest for a lagging load whose angle matches that of $Z_{eq}$ and can be negative for a leading load. Copper loss is $I_1'^2R_1 + I_2^2R_2$; efficiency adds the core loss if it is given.</p>`,
    },
    {
      title: 'Core flux: volts per turn',
      html: `<p>Faraday’s law, $v = N\\,A_e\\,dB/dt$, ties the voltage per turn to the flux swing. For a sinusoid of rms value $V$:</p>
$$V = \\frac{2\\pi}{\\sqrt2}\\,f\\,N\\,B_{pk}\\,A_e \\approx 4.44\\,f\\,N\\,B_{pk}\\,A_e$$
<p>and for a square wave of amplitude $V$ (flux ramps linearly in each half period) $V = 4\\,f\\,N\\,B_{pk}\\,A_e$. So for a given core area the primary needs at least $N_{1,min} = V_1/(4.44\\,f\\,A_e\\,B_{max})$ turns; fewer turns, a lower frequency or a higher voltage drive the core into saturation. The limit $B_{max}$ is a design value below saturation: about 1.2–1.6 T for silicon steel at 50/60 Hz, 0.1–0.3 T for power ferrite, where core loss usually limits it first at high frequency.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>◎ on N₁, N₂ or V₁ makes it the unknown for the V₂ in the box; ◎ on the green V₂ makes V₂ a target and solves N₂. Without a load or winding impedance the plain ratio is used. With both, choose whether V₂ is the open-circuit or the full-load voltage: for “full load” the page finds the turns ratio numerically (Brent’s method) so the loaded voltage hits the target. The loaded $V_2(a)$ rises, peaks and falls, so two ratios can give the same voltage; the page takes the one nearest the ideal ratio $V_1/V_2$, and reports the maximum possible voltage when the target is out of reach. V₁ for a loaded target is closed form. With an impedance load, ◎ on the reflected impedance $Z_1$ solves N₂ for an impedance match. Solved turns are exact; the card shows the voltage after rounding to whole turns.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Measure $R_1$ and $R_2$ with an ohmmeter. A short-circuit test (secondary shorted, primary at reduced voltage until rated current flows) gives $R_{eq}$ and $X_{eq}$; split $X_{eq}$ equally when only the total is known. An open-circuit test gives $L_m$ and the core loss.</li>
<li>Small mains transformers have regulation of 10–25 %: their rated secondary voltage is at full load, and the open-circuit voltage is noticeably higher.</li>
<li>Winding resistance rises about 0.39 %/K for copper, so a warm transformer regulates worse than a cold one.</li>
<li>The model has no winding capacitance, no saturation and no core-loss dependence on voltage; at high frequency, interwinding capacitance and leakage resonances matter.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>A. E. Fitzgerald, C. Kingsley Jr., S. D. Umans, <em>Electric Machinery</em>, 6th ed., McGraw-Hill, 2003: §1.3 (Faraday’s law), §2.2–2.4 (ideal transformer, equivalent circuits, approximate circuit), Example 2.6 (regulation through a feeder).</li>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 5th ed., McGraw-Hill, 2012: §2.5–2.7 (equivalent circuit, per-unit, voltage regulation and phasor diagrams).</li>
<li>C. W. T. McLyman, <em>Transformer and Inductor Design Handbook</em>, 4th ed., CRC Press, 2011, ch. 1 and 7: Faraday’s law, $4.44\\,f\\,N\\,B\\,A$ and $4\\,f\\,N\\,B\\,A$, flux-density limits.</li>
</ul>`,
    },
  ],
};
