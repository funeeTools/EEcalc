import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Wavelength and frequency — how this calculator works',
    lead:
      'A wave travels one wavelength in one period. In vacuum it moves at the speed of light; in a dielectric or magnetic material it is slower by the factor 1/√(εr µr), so the wavelength shrinks by the same factor. The page converts between frequency, period and wavelength, gives the half- and quarter-wave lengths and the wavenumber, and turns a physical line length into an electrical length and a delay (or back).',
  },
  sections: [
    {
      title: 'The equations',
      html: `<p>For a plane wave in a lossless, uniform medium (Pozar §1.4):</p>
$$v = \\frac{c}{\\sqrt{\\varepsilon_r\\mu_r}},\\qquad \\lambda = \\frac{v}{f},\\qquad \\lambda_0 = \\frac{c}{f},\\qquad T = \\frac1f$$
$$k = \\beta = \\frac{2\\pi}{\\lambda} = \\omega\\sqrt{\\mu\\varepsilon}$$
<p>with $c = 299\\,792\\,458$ m/s exactly. The <strong>velocity factor</strong> $\\text{VF} = v/c = 1/\\sqrt{\\varepsilon_r\\mu_r}$ is what cable data sheets quote: 0.66 for solid polyethylene, about 0.69 for PTFE, 0.80–0.88 for foamed dielectrics. Entering a velocity factor is the same as entering $\\varepsilon_r\\mu_r = 1/\\text{VF}^2$. A quick rule in vacuum: $\\lambda_0\\,[\\text{mm}] \\approx 300 / f\\,[\\text{GHz}]$.</p>`,
    },
    {
      title: 'Electrical length and delay',
      html: `<p>A line of physical length $\\ell$ shifts the phase of the wave by</p>
$$\\theta = \\beta\\ell = 360^\\circ\\,\\frac{\\ell}{\\lambda} = 360^\\circ\\, f\\,\\tau,\\qquad \\tau = \\frac{\\ell}{v}$$
<p>so a quarter-wave line is 90° and a half-wave line 180° (Pozar §2.1). The delay $\\tau$ does not depend on frequency in a non-dispersive medium, which is why the electrical length grows linearly with frequency (second graph). The page also gives the phase modulo 360°, which is what a network analyser shows.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>Each section has one white row (the value you typed); the green rows are calculated. Click ◎ on a green row to type that form instead: type a wavelength to get the frequency, or type 90° to get the length of a quarter-wave line. The medium preset fills εr; typing your own εr, µr or a velocity factor switches it to Custom. The diagram draws one and a quarter wavelengths with the λ/4, λ/2 and λ dimensions, and the line to the same scale when it is shorter than 1¼ λ.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Transmission lines on a PCB</strong> are not in a uniform medium: a microstrip’s field is partly in air, so use its effective permittivity (between 1 and εr), from the <a href="#/pcb/effective-dielectric-constant">effective dielectric constant</a> page. Stripline is fully embedded and uses εr directly.</li>
<li><strong>Waveguides</strong> have a guide wavelength longer than λ: $\\lambda_g = \\lambda/\\sqrt{1-(f_c/f)^2}$, see the <a href="#/rf/waveguide-cutoff">waveguide cutoff</a> page.</li>
<li><strong>Antennas</strong> are a little shorter than the free-space half wave, because of the end effect (a thin half-wave dipole resonates at about 0.47–0.48 λ₀).</li>
<li><strong>Cable velocity factors</strong> vary by a few percent between makers and batches; for a phase-matched pair, measure the electrical length rather than trusting the data sheet.</li>
<li>Laminate εr values change with frequency and between data-sheet test methods; at millimetre-wave frequencies use the value measured at your frequency.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012: §1.4 (plane waves in a lossless medium), §2.1 (lumped-element model, phase constant), Appendix (dielectric constants of common materials).</li>
<li>BIPM, <em>The International System of Units (SI Brochure)</em>, 9th ed., 2019 (c = 299 792 458 m/s exactly).</li>
</ul>`,
    },
  ],
};
