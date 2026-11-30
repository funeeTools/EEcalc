import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Capacitive proximity sensing — how this calculator works',
    lead:
      'A capacitive proximity sensor measures the capacitance between an electrode and a grounded target; as the target comes closer the capacitance rises. This page computes that capacitance for a guarded, unguarded or ideal electrode through cover and target layers, its slope with distance, and the distance resolution a capacitance-to-digital converter or an oscillator readout gives.',
  },
  sections: [
    {
      title: 'Parallel plate through layers',
      html: `<p>Between an electrode of area $A$ and a grounded target the field is nearly uniform when the distance is small compared with the electrode. Layers in between act as capacitors in series, so each adds its thickness divided by its relative permittivity:</p>
$$C = \\frac{\\varepsilon_0 A}{d_{eq}}, \\qquad d_{eq} = \\frac{t_c}{\\varepsilon_c} + \\frac{d}{\\varepsilon_m} + \\frac{t_t}{\\varepsilon_t}$$
<p>($t_c$: cover over the electrode, $d$: the gap filled with a medium of $\\varepsilon_m$, $t_t$: a dielectric layer on the target). The slope is $dC/dd = -C/(\\varepsilon_m d_{eq})$: the capacitance changes by the same fraction per millimetre as the distance, which is why near targets are easy and far ones hard. A dielectric cover adds little distance ($t/\\varepsilon_r$) but stays in the reading.</p>`,
    },
    {
      title: 'Guard ring',
      html: `<p>A guard is a conductor around (and usually behind) the electrode, driven by a unity-gain buffer at the electrode’s own voltage. No field runs between them, so the field over the electrode stays uniform out to its edge, and the capacitance of the lead and of anything behind the electrode carries no charge: the converter sees only the sensor. With a narrow gap $g$ between the electrode and the guard, the effective electrode reaches the middle of the gap:</p>
$$A_{eff} = \\frac{\\pi}{4}(D + g)^2 \\quad\\text{or}\\quad (W + g)(\\ell + g)$$
<p>This half-gap rule holds for $g \\ll d$; a two-dimensional finite-difference check gives its error on the edge extension as under 1 % at $g/d = 0.1$ and under 4 % at $g/d = 0.3$. The page warns above $g/d = 0.2$ and then gives the bare-area value as the lower bound. The guard itself should be at least about twice the distance wide, so the fringing at its own outer edge stays clear of the electrode.</p>`,
    },
    {
      title: 'Unguarded disc: fringing',
      html: `<p>Without a guard the field bulges out at the edges and the capacitance is larger than the ideal plate value. For a thin disc of radius $R$ above an infinite grounded plane, the method of images gives twice the capacitance of two coaxial discs at separation $2d$. For two discs the classic result of Kirchhoff (1877),</p>
$$\\frac{C}{4\\pi\\varepsilon_0 R} = \\frac{1}{4\\kappa} + \\frac{1}{4\\pi}\\left(\\ln\\frac{16\\pi}{\\kappa} - 1\\right) + \\dots, \\qquad \\kappa = \\frac{s}{R},$$
<p>is the start of an asymptotic series that Reichert and Ristivojevic (2020) extended by four more terms; they also give a series in $1/\\kappa$ for large separations. The page uses the small-$\\kappa$ series below $\\kappa = 2.6$ and the large-$\\kappa$ series above; against a numerical solution of Love’s integral equation the capacitance is within 0.03 % everywhere and its slope within 1.1 % (0.1 % away from $d \\approx R$) (Kirchhoff’s two terms alone are 2 % low at $\\kappa = 0.2$). As the target moves away the capacitance does not fall to zero but levels off at the disc’s self-capacitance $8\\varepsilon_0 R$: the field lines then end on the surroundings, which is why unguarded sensors are sensitive to everything around them. A rectangular plate has no comparable closed form, so without a guard it is computed as an ideal plate, with a warning.</p>`,
    },
    {
      title: 'Readout and resolution',
      html: `<p>A capacitance-to-digital converter (FDC1004, AD7745) reports $C$ with an rms noise $\\sigma_C$; the distance resolution is $\\sigma_d = \\sigma_C/|dC/dd|$, growing roughly as $d^2$. Without a guard the parasitic capacitance $C_p$ of the trace or cable adds to the reading and uses up the converter’s offset range (100 pF + ±15 pF for the FDC1004).</p>
<p>An oscillator turns the capacitance into a frequency, counted over a gate time $t_g$ with ±1 count, so $\\Delta f = 1/t_g$. An RC relaxation oscillator runs at $f = 1/(kRC)$ ($k = 2\\ln 2$ for a CMOS 555 charging through its output), so $df/dC = -f/C$; an LC tank (FDC2214) at $f = 1/(2\\pi\\sqrt{L(C_{tank} + C)})$, so $df/dC = -f/(2(C_{tank} + C))$. In both, $C_p$ (and the tank capacitor) in parallel dilute the relative change. The distance resolution is $\\Delta f / |df/dd|$.</p>`,
    },
    {
      title: 'Solve for',
      html: `<p>The capacitance is computed from the distance; the distance from a measured capacitance and the electrode size for a target capacitance are found with Brent’s method on the same forward model, so the answers round-trip exactly. A reading above what the electrode can reach with the gap closed, or (unguarded) below its self-capacitance, has no solution.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The target must be grounded (a person is, through their own capacitance of 100–200 pF to the surroundings) and wider than the electrode plus a few distances.</li>
<li>Humidity and condensation on the cover change the reading; a guard helps, and a reference electrode cancels slow drift.</li>
<li>The relative permittivities are data-sheet values at about 1 MHz (FR-4 is a typical value: 4.2–4.8 depending on the laminate and resin content); check the material data sheet (plastics vary by grade and frequency, water with temperature).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>L. K. Baxter, <em>Capacitive Sensors: Design and Applications</em>, IEEE Press, 1997 (guarded electrodes, readout circuits).</li>
<li>B. Reichert, Z. Ristivojevic, “Analytical results for the capacitance of a circular plate capacitor”, <em>Physical Review Research</em> 2, 013289 (2020), eqs. (2), (36), (41).</li>
<li>G. Kirchhoff, “Zur Theorie des Condensators”, <em>Monatsberichte der Akademie der Wissenschaften zu Berlin</em>, 1877.</li>
<li>Texas Instruments, <em>FDC1004 4-Channel Capacitance-to-Digital Converter</em>, data sheet (input range, offset, noise, shield drive).</li>
<li>Covestro, <em>Makrolon</em> polycarbonate data sheets (ε<sub>r</sub> 3.0 at 1 MHz); SCHOTT, <em>BOROFLOAT 33</em> data sheet (ε<sub>r</sub> 4.6 at 1 MHz); C. G. Malmberg, A. A. Maryott, “Dielectric constant of water from 0 to 100 °C”, <em>J. Res. NBS</em> 56, 1–8 (1956) (80.1 at 20 °C); PTFE 2.1 from manufacturer property data.</li>
<li>Texas Instruments, <em>FDC2x1x Multi-Channel 28-Bit/12-Bit Capacitance-to-Digital Converter</em>, data sheet (LC tank sensing).</li>
</ul>`,
    },
  ],
};
