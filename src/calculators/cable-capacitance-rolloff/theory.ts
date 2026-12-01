import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Cable capacitance roll-off — how this calculator works',
    lead:
      'A shielded cable is a capacitor spread along its length. With the resistance of the source in front of it, it forms a low-pass filter; with the inductance of a guitar pickup it forms a resonance. This page adds up the capacitance from the cable’s data sheet, finds the exact −3 dB frequency (and the pickup’s resonant peak), and solves for the longest cable or the highest capacitance per metre that still gives the bandwidth you need.',
  },
  sections: [
    {
      title: 'Why a lumped capacitance is enough',
      html: `<p>At audio frequencies a wavelength in a polyethylene-insulated cable is about 10 km at 20 kHz, so even a 100 m run is electrically short. Its series resistance and inductance are negligible next to its shunt capacitance, and the whole cable acts as one capacitor</p>
$$C_\\text{cable} = c\\,\\ell,$$
<p>with $c$ the capacitance per metre from the data sheet: core to shield for an unbalanced instrument cable, and between the two conductors of a balanced pair. For a balanced pair the page uses the data sheet’s conductor-to-conductor value, assuming it was measured with the shield in place (as cable makers usually do), so it already contains the path through the shield. The page warns when the run passes a tenth of a wavelength at the frequency of interest (velocity factor 0.67 assumed), where the lumped model stops being valid.</p>`,
    },
    {
      title: 'Line source: first-order roll-off',
      html: `<p>A resistive source $R_s$ drives the total capacitance $C = c\\ell + C_\\text{in}$ in parallel with the load $R_L$:</p>
$$H(j\\omega) = \\frac{R_L}{R_s + R_L}\\,\\frac{1}{1 + j\\omega (R_s \\| R_L) C},\\qquad f_{-3\\,\\text{dB}} = \\frac{1}{2\\pi (R_s\\|R_L)\\,C}.$$
<p>The response falls at 6 dB/octave above $f_{-3\\,\\text{dB}}$. A modern line driver ($R_s$ = 50–100 Ω) can drive hundreds of metres without audible loss; a 50 kΩ valve or passive output loses treble after a few metres.</p>`,
    },
    {
      title: 'Magnetic pickup: second-order resonance',
      html: `<p>A passive pickup is a coil: an inductance $L$ in series with its winding resistance $R_s$, with its self-capacitance across the output. With the cable and input capacitance $C$ and the load $R_L$ (amplifier input in parallel with the volume and tone pots),</p>
$$H(j\\omega) = \\frac{1}{A + j\\omega B - \\omega^2 D},\\quad A = 1 + \\frac{R_s}{R_L},\\ B = \\frac{L}{R_L} + R_s C,\\ D = LC.$$
<p>This is a second-order low-pass with undamped resonance $\\omega_n = \\sqrt{A/D}$ and $Q = \\sqrt{AD}/B$. When $2AD > B^2$ the response peaks at $\\omega_p^2 = (2AD - B^2)/(2D^2)$ before falling at 12 dB/octave. The cable capacitance therefore tunes the pickup: more cable moves the peak down, which is the audible “darker” sound of a long lead. The −3 dB frequency is above the peak.</p>`,
    },
    {
      title: 'Exact −3 dB frequency and solving for length',
      html: `<p>Setting $|H|^2$ to half its DC value gives a quadratic in $x = \\omega^2$:</p>
$$D^2 x^2 + (B^2 - 2AD)\\,x - A^2 = 0,$$
<p>with exactly one positive root, which the page evaluates in a cancellation-free form. For $L = 0$ it reduces to the RC formula above. To find the longest cable (or the highest capacitance per metre) for a target bandwidth, the page solves this same forward equation for the cable capacitance with Brent’s method; for a line source the −3 dB frequency falls steadily as capacitance is added, so the answer is unique. For a pickup a little capacitance can first raise it (the resonance lifts the response before the roll-off), so the page first finds the capacitance that gives the highest bandwidth and then takes the longest cable on the falling side. If no length can reach the target, the page says what limits it.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Data-sheet capacitance is nominal at 1 kHz; connectors, patch cords and the amplifier’s input wiring add tens of pF. Enter those as input capacitance.</li>
<li>Pickup inductance and resistance vary widely between models; measure them, or take them from the maker. The tuning effect is strongest with high-inductance pickups and high-impedance loads.</li>
<li>A buffer (active pickup, buffered pedal, DI box) at the source end drives the cable from a low impedance and removes it from the pickup’s tuning.</li>
<li>For balanced microphone and line runs, the source impedance is the differential output impedance of the driver; the capacitance is that of the pair.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>C. K. Alexander, M. N. O. Sadiku, <em>Fundamentals of Electric Circuits</em>, 5th ed., McGraw-Hill, 2013, ch. 14 (frequency response, second-order filters).</li>
<li>G. Ballou (ed.), <em>Handbook for Sound Engineers</em>, 4th ed., Focal Press, 2008 (wire and cable chapter).</li>
<li>D. Self, <em>Small Signal Audio Design</em>, 3rd ed., Focal Press, 2020 (line drivers and cable capacitance).</li>
<li>Canare, GS-6 data (160 pF/m, conductor to shield); Mogami, W2524 and W2319 data (130 and 155 pF/m at 1 kHz); Belden, 8451 technical data (34 pF/ft conductor to conductor, 67 pF/ft conductor to other conductor and shield).</li>
</ol>`,
    },
  ],
};
