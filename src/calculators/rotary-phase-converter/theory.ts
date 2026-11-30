import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Rotary phase converter — how this calculator works',
    lead:
      'A rotary phase converter is a three-phase induction motor, the idler, running unloaded from a single-phase supply. Its rotating rotor induces the missing third phase, the generated leg, in its third winding, and capacitors from that leg to the supply lines balance the voltages. The page sizes the idler with a manufacturer’s published guideline and, given the idler’s equivalent circuit, works out the generated-leg voltages and the balancing capacitor at no load.',
  },
  sections: [
    {
      title: 'Sizing the idler',
      html: `<p>Starting a motor draws five to ten times its running current, and the converter must supply this through the idler. A manufacturer’s sizing note (Phase-A-Matic RTN) gives the minimum converter rating by starting duty:</p>
<ul><li><strong>Category 1</strong> (motors that start unloaded: lathes with a clutch, step-pulley mills): up to the converter’s rating, 1×.</li>
<li><strong>Category 2</strong> (lathes without a clutch, saws, blowers, flywheel loads, motors below 1000 rpm): 1.5×.</li>
<li><strong>Category 3</strong> (pumps and compressors starting under load, instant reversing such as rigid tapping, design E motors): 2×.</li>
<li><strong>Category 4</strong> (hoists, elevators, laundry extractors): 3×.</li>
<li><strong>Category 5</strong> (hydraulic pumps, balers, compactors, shears, which are overloaded for a moment at peak pressure): at least the horsepower actually developed, the peak current divided by 2.8.</li></ul>
<p>With several motors the converter should be at least 1.5 × the largest motor, or 1.5 × any combination of motors started at the same moment. Once one motor runs, it helps to generate the third phase. Up to three times the converter rating can then run together, provided the motors are not heavily loaded and are started one at a time. For hydraulic and resistive loads the same note converts amps to horsepower with $P \\approx I/2.8$ hp (the note gives no voltage; 2.8 A/hp fits roughly 230 V three-phase motors, which is our inference). These are one maker’s rules for its own converters, not a standard, so treat them as a minimum.</p>`,
    },
    {
      title: 'The generated leg',
      html: `<p>The supply drives L1–L2 directly. On its own the idler’s third terminal L3 would give a strongly unbalanced voltage. The balancing capacitors C₁₃ (L1–L3) and optionally C₂₃ (L2–L3) push the generated leg towards a balanced set. The page solves the circuit with symmetrical components: the idler offers $Z(s)$ to the positive and $Z(2-s)$ to the negative sequence. The voltage of L3 follows from current balance at that node. The idler runs at the small slip where its net torque covers its own losses:</p>
$$T = \\frac{3}{\\omega_s}\\left(I_{2+}^2\\frac{R_2}{s} - I_{2-}^2\\frac{R_2}{2-s}\\right),\\qquad T\\,\\omega_m = P_{rot}$$
<p>◎ on C₁₃ finds the capacitor with the least voltage unbalance $|V_-|/|V_+|$ at no load. The graph shows both generated-leg voltages against C₁₃. Too little capacitance leaves the generated leg low; too much pushes it above the supply.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Measure under load.</strong> The generated leg sags as load is added, and a running load motor itself helps to generate it, so tune the capacitors with the usual load running. Aim for the three line voltages within a few percent.</li>
<li><strong>Starting the idler.</strong> An idler cannot start by itself on one phase. It needs a start capacitor switched out after run-up, a pony motor, or a pull-cord. The values used for this vary widely between builders and are not given here.</li>
<li><strong>Sensitive loads</strong> (CNC controls) may need a voltage-balanced converter or a VFD; a VFD with single-phase input is often the better choice for a single motor.</li>
<li>For a single small motor with only a capacitor (no idler) see the Steinmetz connection page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Phase-A-Matic, Inc., <em>RTN — Guidelines for Sizing Phase-A-Matic Rotary Phase Converters</em>, 2021 (load categories, several-motor and total-load rules, amps ÷ 2.8 conversion).</li>
<li>A. E. Fitzgerald, C. Kingsley Jr., S. D. Umans, <em>Electric Machinery</em>, 6th ed., McGraw-Hill, 2003, ch. 6 and 9 (induction machine circuit; unbalanced operation by symmetrical components).</li>
<li>S. J. Chapman, <em>Electric Machinery Fundamentals</em>, 4th ed., McGraw-Hill, 2005, ch. 7 and 10 (induction machine; double-revolving-field theory).</li>
<li>P. C. Krause, O. Wasynczuk, S. D. Sudhoff, <em>Analysis of Electric Machinery and Drive Systems</em>, 2nd ed., Wiley-IEEE Press, 2002, ch. 6 (the 3 hp, 220 V example machine used as the default idler).</li>
</ul>`,
    },
  ],
};
