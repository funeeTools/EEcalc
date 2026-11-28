import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Ferrite beads — how this calculator works',
    lead:
      'A ferrite bead is a lossy inductor: below its self-resonance it stores energy like an inductor, around the resonance its core turns the noise into heat, and above it the stray capacitance takes over. This page models a bead with the four-element equivalent circuit of ADI AN-1368, fits it to the numbers on the datasheet, derates the inductance for DC current, and then looks at the bead with the decoupling capacitor that always follows it — including the resonance peak that bead filters are notorious for, and how to damp it.',
  },
  sections: [
    {
      title: 'Equivalent circuit',
      html: `<p>AN-1368 models a bead as its DC resistance in series with a parallel inductance, loss resistance and capacitance:</p>
$$Z(\\omega) = R_{dc} + \\Big(\\frac{1}{R_{ac}} + \\frac{1}{j\\omega L} + j\\omega C_p\\Big)^{-1},\\qquad f_0 = \\frac{1}{2\\pi\\sqrt{L C_p}}$$
<p>Well below $f_0$ the bead is mainly $j\\omega L$; at $f_0$ the parallel part is purely resistive and $|Z| = R_{dc} + R_{ac}$, the peak of the datasheet curve; above it $|Z| \\to 1/(\\omega C_p)$. AN-1368 fits a TE BMB2A1000LN2 this way: $L = 1.208\\,\\mu$H from $X_L = 233\\,\\Omega$ at 30.7 MHz, $C_p = 1.678$ pF from $|X_C| = 118.1\\,\\Omega$ at 803 MHz, $R_{ac} = 1.082$ kΩ from the peak, $R_{dc} = 300$ mΩ. That fit is one of the presets.</p>`,
    },
    {
      title: 'Fitting the datasheet',
      html: `<p>Most datasheets give $|Z|$ at 100 MHz, and Würth also lists the peak $Z_{max}$ and its frequency $f_{max}$. Those three numbers fix the model. At the peak $R_{ac} = Z_{max} - R_{dc}$ and $LC_p = 1/(2\\pi f_{max})^2$. Writing the parallel part at 100 MHz as $G + jB$ with $G = 1/R_{ac}$, the condition $|R_{dc} + 1/(G+jB)| = Z_{100}$ is a quadratic in $v = G^2 + B^2$ whose constant term cancels:</p>
$$G^2 + B^2 = \\frac{1 + 2R_{dc}G}{Z_{100}^2 - R_{dc}^2},\\qquad L = \\frac{|x^2 - 1|}{\\omega |B|},\\quad x = \\frac{100\\ \\text{MHz}}{f_{max}}$$
<p>So the fitted curve passes exactly through the datasheet’s 100 MHz value and its peak. It needs $R_{dc} < Z_{100} < Z_{max}$ and a peak away from 100 MHz (at the peak $|Z|$ says nothing about $L$). Real ferrite permeability varies with frequency, so far from these two points expect the single-resonance curve to differ from the measured one by tens of percent; the datasheet $|Z|$ tolerance is typically ±25 % anyway.</p>`,
    },
    {
      title: 'DC bias',
      html: `<p>DC current magnetises the ferrite and lowers its permeability, so the inductance — and with it most of the impedance below the peak — falls. AN-1368 measured two power beads losing up to 90 % of their inductance at half the rated current (|Z| at 100 MHz fell from 70 Ω to 15 Ω for a Würth 742 792 510, and from 100 Ω to 10 Ω for a TDK MPZ1608S101A) and recommends running beads at no more than about 20 % of their rating. There is no universal curve, so the page takes the derating from the datasheet: either $L(I)/L(0)$, or $|Z(100\\text{ MHz})|$ at the current, from which it finds the lower inductance with $R_{ac}$ and $C_p$ kept:</p>
$$\\frac{1}{\\omega L_{dc}} = \\omega C_p + |B|$$
<p>The rated current itself is a heating limit (Würth: a 20 K rise), not a filtering limit.</p>`,
    },
    {
      title: 'The bead with its capacitor',
      html: `<p>The page computes the voltage across the load with the source $R_s$ driving the bead and the shunt network (decoupling capacitor with ESR and ESL, the load $R_L$, any damping branch), and compares it with the source wired straight to the load. That ratio is the insertion loss in the CISPR 17 sense:</p>
$$IL = 20\\log_{10}\\frac{R_L/(R_s + R_L)}{|V_{load}/V_s|}$$
<p>A negative insertion loss is gain. The bead’s inductance and the capacitor form a series-resonant LC low-pass at $f_{LC} = 1/(2\\pi\\sqrt{L C})$ with characteristic impedance $R_0 = \\sqrt{L/C}$. With a low-impedance source, a ceramic capacitor and a light load, the only damping is $R_{dc}$, the ESR and the source resistance — a few tens of mΩ against an $R_0$ of about an ohm — so the filter rings and amplifies noise near $f_{LC}$ by 10–20 dB (AN-1368 shows about 10 dB at 2.5 MHz with a 100 Ω bead and 10 nF). The page scans 1 kHz up to the bead’s self-resonance and reports the highest gain; a GHz peak between the bead’s $C_p$ and the capacitor’s ESL is mentioned in a note but not counted, because it depends on layout parasitics the lumped model does not hold.</p>`,
    },
    {
      title: 'Damping',
      html: `<p>AN-1368 lists three fixes, all available here:</p>
<ul>
<li><b>$R_d$ in series with $C_d$ across the load</b> (recommended): $C_d$ blocks DC and must be several times $C$, so the resistor is what the resonance sees. Erickson & Maksimović (§10.4.1, after Middlebrook) give the optimum for $n = C_d/C$:
$$R_{d,opt} = R_0\\sqrt{\\frac{(2+n)(4+3n)}{2n^2(4+n)}},\\qquad \\|Z_o\\|_{peak} = R_0\\frac{\\sqrt{2(2+n)}}{n}$$
With $n = 4$, $R_{d,opt} \\approx 0.61R_0$. These minimise the filter’s output-impedance peak; the page then computes the actual gain peak of your circuit.</li>
<li><b>$R_d$ across the bead</b>: lowers $Q$ but also bypasses the bead at high frequency, so the attenuation there drops.</li>
<li><b>$R_d$ in series with the capacitor</b>: adds ESR — a tantalum or polymer capacitor does this by itself — but weakens the bypass at high frequency.</li>
</ul>`,
    },
    {
      title: 'Solving',
      html: `<p><b>Peak gain</b> (analysis) evaluates the transfer on a log grid from 1 kHz to the bead’s self-resonance and polishes the maximum by golden-section search. <b>Damping resistor</b> finds $R_d$ between 1 mΩ and 100 kΩ for which that peak equals the target, with the same peak finder (so the solved $R_d$ fed back gives the target exactly). With an $R_d$–$C_d$ branch there are usually two answers either side of the optimum; the page takes the one nearer the Erickson optimum (nearer $R_0$ for the other two networks). If the target is below the lowest peak the network can reach, it says what that lowest peak is.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>A bead only works against something: a few hundred ohms in series with a 50 Ω or 100 Ω line, or with the capacitor after it. Into a 1 Ω load or from a 0 Ω source with nothing after it, it does little.</li>
<li>Check the bias derating first. A 600 Ω bead at a third of its rated current can be a 100 Ω bead.</li>
<li>Pick the bead so its resistive region covers the noise band, and the LC resonance well below any switching frequency you want filtered.</li>
<li>For power rails, the R–C damping branch costs one resistor and one bulk capacitor; often a capacitor with some ESR (polymer, tantalum) does the job.</li>
<li>For a whole decoupling network see the decoupling-capacitor page; for plane-pair impedance the power-plane-impedance page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>J. Eco, A. Limjoco, <em>Ferrite Bead Demystified</em>, Analog Devices application note AN-1368, 2016 (equivalent circuit, BMB2A1000LN2 fit, DC-bias effect, LC peaking and damping options).</li>
<li>Würth Elektronik, WE-CBF datasheets 742 792 040, 742 792 641, 742 792 510 (|Z| at 100 MHz, maximum impedance and frequency, R_dc, rated currents).</li>
<li>R. W. Erickson, D. Maksimović, <em>Fundamentals of Power Electronics</em>, 2nd ed., Kluwer, 2001, §10.4.1 (optimal R–C_b damping of an LC filter).</li>
<li>CISPR 17:2011, <em>Methods of measurement of the suppression characteristics of passive EMC filtering devices</em> (insertion-loss definition).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, chapters on passive components (ferrite beads) and digital power distribution (decoupling).</li>
</ul>`,
    },
  ],
};
