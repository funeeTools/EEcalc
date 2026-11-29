import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Q factor — how this calculator works',
    lead:
      'Q compares the energy a part or a resonator stores with the energy it loses in each cycle. This page gives the Q of an inductor or capacitor from its reactance and series resistance (or its dissipation factor), converts the series model into the equivalent parallel one, and relates the unloaded, external and loaded Q of a resonator to its bandwidth and insertion loss. Every quantity can be solved for from the others with an exact inverse.',
  },
  sections: [
    {
      title: 'Q of an inductor or capacitor',
      html: `<p>Model the part as its reactance in series with an equivalent series resistance (ESR). Its quality factor is</p>
$$Q = \\frac{|X|}{R_s},\\qquad X_L = 2\\pi f L,\\qquad X_C = \\frac{1}{2\\pi f C}.$$
<p>For a capacitor the loss is often given as the dissipation factor, the tangent of the loss angle $\\delta$ by which the current falls short of leading the voltage by 90°:</p>
$$\\mathrm{DF} = \\tan\\delta = \\frac{R_s}{X_C} = \\frac{1}{Q}.$$
<p>The ESR is not a constant. A coil’s resistance rises roughly with $\\sqrt f$ once the skin depth is smaller than the wire, and more where proximity effect and core loss come in; a ceramic capacitor’s ESR has a minimum near its series resonance. So a Q is meaningful only together with the frequency it was measured at, and solving for the frequency on this page assumes the ESR (or the tan δ) stays the same.</p>`,
    },
    {
      title: 'Series ↔ parallel equivalent',
      html: `<p>At one frequency a series $R_s + jX_s$ has exactly the same impedance as a parallel $R_p \\,\\|\\, jX_p$ with the same Q:</p>
$$R_p = R_s\\,(1 + Q^2),\\qquad X_p = X_s\\left(1 + \\frac{1}{Q^2}\\right),\\qquad Q = \\frac{X_s}{R_s} = \\frac{R_p}{X_p}.$$
<p>For $Q \\gtrsim 10$ the reactance hardly changes ($L_p \\approx L$, $C_p \\approx C$) and $R_p \\approx Q^2 R_s$. The parallel form is the natural one for a tank: a 100 nH coil with Q = 63 at 100 MHz looks like about 4 kΩ across the tank, which is the resistance a source or load is compared with. The equivalence holds only at the frequency it was computed for.</p>`,
    },
    {
      title: 'Bandwidth of a resonance',
      html: `<p>Resonated with a lossless partner, the part forms a series RLC whose impedance $|Z| = \\sqrt{R^2 + X_0^2 (f/f_0 - f_0/f)^2}$ is smallest, $R$, at $f_0$. The −3 dB (half-power) points are where the reactance equals the resistance:</p>
$$f_{1,2} = f_0\\left(\\sqrt{1 + \\frac{1}{4Q^2}} \\mp \\frac{1}{2Q}\\right),\\qquad f_2 - f_1 = \\frac{f_0}{Q},\\qquad f_1 f_2 = f_0^2.$$
<p>These are exact for a lumped resonator: the bandwidth is exactly $f_0/Q$, and $f_0$ is the geometric (not arithmetic) mean of the two points, which matters when Q is low. At resonance the voltage across the reactance is Q times the drive voltage.</p>`,
    },
    {
      title: 'Loaded, unloaded and external Q',
      html: `<p>A resonator used in a circuit loses energy in itself (conductor, dielectric and radiation loss) and into the source and load it is coupled to. Each loss has its own Q, and the losses add:</p>
$$\\frac{1}{Q_L} = \\frac{1}{Q_U} + \\frac{1}{Q_E},\\qquad Q_L = \\frac{f_0}{BW}.$$
<p>$Q_U$ is the unloaded Q (the resonator alone), $Q_E$ the external Q (the ports alone, both together here) and $Q_L$ the loaded Q you see in the bandwidth. Coupling can only add loss, so $Q_L &lt; Q_U$ and the loaded bandwidth is always wider than $f_0/Q_U$.</p>
<p>For a two-port resonator coupled equally to both ports (each port has external Q $2Q_E$), the transmission and reflection at resonance follow from the same conductances that set the Q values:</p>
$$|S_{21}(f_0)| = 1 - \\frac{Q_L}{Q_U} = \\frac{Q_L}{Q_E},\\qquad |S_{11}(f_0)| = \\frac{Q_L}{Q_U},\\qquad IL = -20\\log_{10}\\left(1 - \\frac{Q_L}{Q_U}\\right).$$
<p>Away from resonance the response is single-pole, $S_{21}(f) = S_{21}(f_0)/\\left[1 + jQ_L(f/f_0 - f_0/f)\\right]$, exact for a lumped resonator and a good approximation near $f_0$ for line and cavity resonators. The coupling coefficient of one port is $\\beta = Q_U / (2Q_E)$.</p>
<p>The insertion loss shows the trade-off of every narrow-band filter: a bandwidth close to $f_0/Q_U$ (Q_L near Q_U) costs a lot of loss. A 10 % share, $Q_L = 0.1\\,Q_U$, costs 0.92 dB; a 50 % share costs 6 dB.</p>`,
    },
    {
      title: 'Measuring the unloaded Q',
      html: `<p>Measure the peak frequency, the −3 dB bandwidth and the insertion loss at the peak of a two-port resonator (after taking out the cable and fixture loss). Then</p>
$$Q_L = \\frac{f_0}{BW},\\qquad Q_U = \\frac{Q_L}{1 - 10^{-IL/20}},\\qquad Q_E = \\frac{Q_L}{10^{-IL/20}}.$$
<p>The method needs equal coupling at the two ports, and it is most accurate when the ports are weakly coupled (IL of 10–20 dB), because then $Q_L$ is already close to $Q_U$ and the correction is small.</p>`,
    },
    {
      title: 'How solve-for works on this page',
      html: `<p>Click ◎ beside a value to make it the unknown. In the component mode you can solve for Q, for the largest ESR or dissipation factor that still meets a Q, for the part value, or for the frequency at which the part reaches a Q (constant ESR). With the loss given as tan δ, Q = 1/tan δ is independent of the frequency and the capacitance, so only Q or tan δ can be solved. In the resonator mode two of $Q_U$, $Q_E$, the bandwidth and the insertion loss are given and the other two are computed: bandwidth and loss from $Q_U$ and $Q_E$; the external Q for a bandwidth; or the unloaded and external Q from a measured bandwidth and loss. All inverses are exact closed forms.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Datasheet Q</strong> is given at one test frequency (often 25–250 MHz for chip coils). Use the vendor’s Q(f) curve or the ESR at your frequency.</li>
<li><strong>Self-resonance.</strong> A coil’s Q peaks and then falls to zero at its self-resonant frequency; a capacitor’s ESR and Q change near its series resonance. Neither is modelled here.</li>
<li><strong>Capacitor Q is usually the larger.</strong> A C0G capacitor (tan δ ≈ 0.0001–0.001, Q 1000–10 000) is rarely what limits a tank; the coil (Q 30–100 for chip parts) is. The tank’s Q follows $1/Q = 1/Q_L + 1/Q_C$.</li>
<li><strong>Loading.</strong> Anything across a tank (an amplifier input, a probe) lowers its Q; compare its resistance with $R_p$.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §6.1 (series and parallel resonant circuits, loaded and unloaded Q, eq. 6.22 for external Q) and §6.2 (transmission-line resonators).</li>
<li>G. L. Matthaei, L. Young, E. M. T. Jones, <em>Microwave Filters, Impedance-Matching Networks, and Coupling Structures</em>, McGraw-Hill, 1964 (Artech reprint 1980), ch. 11 (Q of resonators, external Q and coupling).</li>
<li>J.-S. Hong, M. J. Lancaster, <em>Microstrip Filters for RF/Microwave Applications</em>, Wiley, 2001 (external Q and unloaded-Q extraction from |S₂₁|).</li>
<li>C. Bowick, <em>RF Circuit Design</em>, 2nd ed., Newnes, 2008, ch. 1 (component Q) and ch. 4 (series–parallel transformation).</li>
</ul>`,
    },
  ],
};
