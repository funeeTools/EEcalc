import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Coax cable loss — how this calculator works',
    lead:
      'This page gives the loss of a coaxial cable run and the power that reaches the load, from the manufacturer’s attenuation data, from your own coefficients, or from the cable’s dimensions. It adds the extra loss a mismatched load causes on a lossy line, and solves for the longest cable or the highest frequency that keeps the loss within a limit.',
  },
  sections: [
    {
      title: 'Attenuation of a matched cable',
      html: `<p>At radio frequencies the current flows in a skin on the conductors, so the series resistance per metre, and the conductor loss $\\alpha_c = R'/2Z_0$, grow as $\\sqrt f$. The dielectric loss $\\alpha_d = \\tfrac12 k\\tan\\delta$ grows as $f$. Cable attenuation therefore follows</p>
$$\\alpha(f) = k_1\\sqrt{f} + k_2 f\\qquad [\\text{dB/100 m},\\ f\\text{ in MHz}].$$
<p>For each listed cable the page fits $k_1$ and $k_2$ to the data sheet’s attenuation table by least squares on the relative error. The fit error over the fitted points is shown with the result: 0.1 % for the ½″ HELIAX, 0.5–3 % for the LMR types, 2–6 % for the Belden RG types (whose tables are printed to 0.1 dB/100 ft, so part of that is rounding). Two cables need the fit to start higher: the RG-174 centre conductor is copper-covered steel, so below about 50 MHz the current reaches the steel and the loss rises well above the $\\sqrt f$ law; RG-6 has a similar excess below 50 MHz. Below the fitted range the page warns and quotes the data sheet.</p>
<p>From the geometry the page uses the coaxial-line model of the coax-impedance page: the exact propagation constant with the Bessel-function resistance of the centre wire, a thick-wall shield and $G' = \\omega C'\\tan\\delta$. Real cables lose 10–50 % more than smooth solid conductors because of the braid, stranding and plating, so this is a lower bound.</p>`,
    },
    {
      title: 'A mismatched load on a lossy cable',
      html: `<p>With a load reflection $|\\Gamma_L| = (\\mathrm{VSWR} - 1)/(\\mathrm{VSWR} + 1)$ the forward wave is attenuated on the way out and the reflected wave on the way back. Taking the net power entering the cable and the power absorbed by the load (Pozar §2.7),</p>
$$P_{in} \\propto e^{2\\alpha\\ell} - |\\Gamma_L|^2 e^{-2\\alpha\\ell},\\qquad P_L \\propto 1 - |\\Gamma_L|^2,$$
$$L = 10\\log_{10}\\frac{e^{2\\alpha\\ell} - |\\Gamma_L|^2 e^{-2\\alpha\\ell}}{1 - |\\Gamma_L|^2}\\ \\text{dB},$$
<p>with $\\alpha$ in Np/m. A cable of zero length loses nothing: the power the mismatched load reflects goes back to the source, so it is not counted as entering the cable. For a matched load this is the matched loss $A = 8.686\\,\\alpha\\ell$ dB. The difference is the extra loss caused by the mismatch: 30 m of RG-58 at 146 MHz loses about 4.6 dB matched and about 0.45 dB more into a VSWR 2 antenna. The source sees a better match than the load has, $|\\Gamma_{in}| = |\\Gamma_L| e^{-2\\alpha\\ell}$, so a long lossy cable hides a bad antenna from a VSWR meter at the transmitter.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Click ◎ beside the length or the frequency; the total loss becomes the limit. The matched loss that gives the limit follows exactly from the equation above (a quadratic in $e^{2\\alpha\\ell}$). For the length the answer is then that loss over $\\alpha(f)$. For the frequency the fit is a quadratic in $\\sqrt f$, solved in closed form; from the geometry the page uses Brent’s method on the same loss model.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Temperature.</strong> Data-sheet attenuation is at about 20–25 °C. The conductor part of the loss rises with the square root of the copper resistance, roughly 0.2 % per °C; a cable in the sun or carrying high power loses a few per cent more.</li>
<li><strong>Connectors and ageing</strong> are not included: allow about 0.1 dB per good connector pair below a few GHz, and more for water ingress in outdoor runs.</li>
<li><strong>Power rating</strong> falls with frequency because the loss (and the heat in the centre conductor) rises; where the data sheet gives it, the page checks the input power against the maximum CW rating.</li>
<li>For the impedance, capacitance and TE₁₁ cutoff of a coax from its dimensions, use the coax-impedance page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>D. M. Pozar, <em>Microwave Engineering</em>, 4th ed., Wiley, 2012, §2.7 (lossy lines, the terminated lossy line and its power loss).</li>
<li>Belden technical data sheets 8240 (RG-58/U), 8216 (RG-174/U), 8267 (RG-213/U), 83284 (RG-316/U) and 1694A (RG-6/U), 2026.</li>
<li>Times Microwave Systems LMR-195, LMR-240, LMR-400 and LMR-600 data sheets (as published by Fairview Microwave, rev. 1.3, 2020).</li>
<li>ANDREW (CommScope) LDF4-50A HELIAX ½″ low-density foam cable data sheet, 2026.</li>
</ul>`,
    },
  ],
};
