import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Charge pump voltage — how this calculator works',
    lead:
      'A charge pump moves charge with capacitors and switches instead of an inductor: in one clock phase the flying capacitors charge from the input, in the other they are stacked on the input or flipped across the output. This page models an inverter, a series-parallel multiplier (doubler, tripler, …) and an N-stage Dickson pump as an ideal voltage multiplier behind an output resistance, using the Seeman–Sanders slow- and fast-switching limits, and gives the loaded output, ripple, efficiency and part ratings, or solves for the capacitor, frequency or load current that meets a target.',
  },
  sections: [
    {
      title: 'Ideal ratio and output resistance',
      html: `<p>Without load the output is the input times the conversion ratio $M$: $-1$ for the inverter, $n+1$ for a series-parallel pump with $n$ flying capacitors, $N+1$ for an $N$-stage Dickson pump. Under load it behaves like that open-circuit voltage behind a resistance:</p>
$$V_{out} = V_{oc} - I_{out}\\,R_{out}$$
<p>Seeman and Sanders showed that $R_{out}$ has two asymptotes. At low frequency the capacitors fully charge and discharge each phase and the loss is in the charge sharing (slow-switching limit, SSL); at high frequency the capacitor voltages barely change and the loss is in the switch and ESR resistance (fast-switching limit, FSL):</p>
$$R_{SSL} = \\sum_i \\frac{a_{c,i}^2}{C_i\\,f_{sw}},\\qquad R_{FSL} = 2\\sum_k R_k\\,a_{r,k}^2,\\qquad R_{out} \\approx \\sqrt{R_{SSL}^2 + R_{FSL}^2}$$
<p>$a_{c,i}$ and $a_{r,k}$ are the charge each capacitor and each switch carries per unit of output charge. In all three topologies here every flying capacitor and every conducting switch carries exactly the output charge, and a flying capacitor’s ESR is in the loop in both phases, so</p>
$$R_{SSL} = \\frac{n_C}{C_{fly}\\,f_{sw}},\\qquad R_{FSL} = 2\\,n_S\\,R_{on} + 4\\,n_C\\,\\mathrm{ESR}$$
<table><tr><th>Topology</th><th>M</th><th>$n_C$</th><th>$n_S$</th></tr>
<tr><td>Inverter</td><td>−1</td><td>1</td><td>4</td></tr>
<tr><td>Series-parallel (n = 1 doubler, n = 2 tripler)</td><td>n + 1</td><td>n</td><td>3n + 1</td></tr>
<tr><td>Dickson, N stages</td><td>N + 1</td><td>N</td><td>N + 1</td></tr></table>
<p>For the inverter this gives the familiar datasheet terms $1/(f C_1) + 8R_{SW} + 4\\,\\mathrm{ESR}_{C1}$, which datasheets add rather than combine: the sum (shown under “datasheet sum”) is a safe upper bound. For a single flying capacitor the exact result is $R_{out} = \\coth\\!\\big(1/(4 f R C)\\big)/(fC)$ with $R$ the loop resistance per phase; the root-sum-square form is exact at both ends and about 8 % high at the corner $R_{SSL} = R_{FSL}$. Raising the frequency or the capacitance far above the corner buys almost nothing.</p>`,
    },
    {
      title: 'Dickson pump: diodes and strays',
      html: `<p>In Dickson’s analysis each stage lifts the voltage by the clock amplitude, reduced by the stray capacitance $C_s$ of the node, less one diode drop; the input diode costs one more:</p>
$$V_{out} = V_{in} - V_d + N\\left(\\frac{C}{C + C_s}V_{in} - V_d\\right) - \\frac{N\\,I_{out}}{(C + C_s)\\,f}$$
<p>The last term is $R_{SSL}$ with $C \\to C + C_s$. The clock drivers also charge every stray capacitor from 0 to $V_{in}$ each cycle, which costs $N C_s V_{in}^2 f$ from the input. With MOSFET switches $V_d = 0$ and the switch resistance enters $R_{FSL}$.</p>`,
    },
    {
      title: 'Ripple, efficiency and ratings',
      html: `<p>The output capacitor alone feeds the load during the half period when no flying capacitor is connected, and its ESR sees a current step of about $2I_{out}$, so</p>
$$\\Delta V_{pp} \\approx \\frac{I_{out}}{2\\,f_{sw}\\,C_{out}} + 2\\,I_{out}\\,\\mathrm{ESR}_{out}$$
<p>Charge conservation sets the input current, $I_{in} = |M|\\,I_{out} + I_q$, so the efficiency is $\\eta = |V_{out}|\\,I_{out} / (V_{in}\\,I_{in})$: a charge pump is efficient only when the output is close to $M V_{in}$, and cannot regulate efficiently to an arbitrary voltage. The output capacitor’s ESR carries no DC current, so it adds to the ripple but not to $R_{out}$ (the ICL7660 datasheet lists it in its $R_O$ sum; the difference is that ESR, usually milliohms). Flying capacitors in the inverter, doubler and tripler see $V_{in}$; Dickson stage $k$ sees about $k\\,V_{in}$. Each switch carries about $2I_{out}$ for half the period, about $\\sqrt2\\,I_{out}$ rms.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>◎ on the output voltage makes it a target; then ◎ on $C_{fly}$, $f_{sw}$ or $I_{out}$ chooses what is solved. The required $R_{out} = (|V_{oc}| - |V_{target}|)/I_{out}$ fixes $R_{SSL} = \\sqrt{R_{out}^2 - R_{FSL}^2}$, which gives $f_{sw}$ in closed form and $C_{fly}$ by Brent’s method (the Dickson strays make the open-circuit voltage depend on $C$ too). If the target needs $R_{out}$ below $R_{FSL}$, no capacitor or frequency can reach it and the page says so. The maximum load current is closed form, and ◎ on the ripple solves $C_{out} = I_{out}/(2 f (\\Delta V - 2 I_{out}\\mathrm{ESR}))$.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Ceramic X5R/X7R capacitors lose much of their capacitance under DC bias: enter the capacitance at the working voltage.</li>
<li>Pump ICs often specify their output resistance directly; set $R_{on}$ so that $R_{FSL}$ matches the datasheet value at high frequency.</li>
<li>Gate-drive and switching losses grow with frequency and are not modelled; that is why pumps are run near, not far above, the corner frequency.</li>
<li>For a regulated output follow the pump with an LDO, or use a regulated pump IC (which skips pulses or modulates $R_{out}$).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>M. D. Seeman, S. R. Sanders, “Analysis and Optimization of Switched-Capacitor DC–DC Converters”, <em>IEEE Trans. Power Electronics</em> 23(2), 841–851, 2008.</li>
<li>J. F. Dickson, “On-chip high-voltage generation in MNOS integrated circuits using an improved voltage multiplier technique”, <em>IEEE J. Solid-State Circuits</em> SC-11(3), 374–378, 1976.</li>
<li>Renesas (Intersil), <em>ICL7660S Super Voltage Converter</em>, datasheet FN3179: output impedance and ripple expressions for the inverter.</li>
<li>T. Tanzawa, <em>On-chip High-Voltage Generator Design</em>, Springer, 2013: Dickson pump parasitics and bottom-plate loss.</li>
</ul>`,
    },
  ],
};
