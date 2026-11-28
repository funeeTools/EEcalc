import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Radiated emission estimate — how this calculator works',
    lead:
      'A product radiates in two ways: signal current flowing round a loop on the board (differential mode) and unwanted current flowing along an attached cable (common mode). This page models the loop as a small magnetic dipole and the cable as a short electric dipole, drives both with the harmonics of a trapezoidal clock, and compares the field at 3 m or 10 m with the CISPR 32 or FCC Part 15 limit. It then finds the largest loop area, loop current, cable current or cable length that keeps the margin you ask for.',
  },
  sections: [
    {
      title: 'Differential mode: the current loop',
      html: `<p>A loop of area $A$ much smaller than the wavelength, carrying a sinusoidal current $I$ at frequency $f$, radiates like a magnetic dipole. In the far field the electric field is largest in the plane of the loop (it is zero along the loop’s axis):</p>
$$E_{DM} = \\frac{\\eta_0\\,\\pi}{c^2}\\,\\frac{I\\,A\\,f^2}{r} = 1.316\\times10^{-14}\\,\\frac{I\\,A\\,f^2}{r}\\quad\\text{V/m}$$
<p>with $I$ in A, $A$ in m², $f$ in Hz and $r$ in m (Paul ch. 10; Ott ch. 12). The field grows with the square of frequency, which is why fast edges and their high harmonics dominate the radiated scan. The loop is the area between a signal trace and its return current: over a solid plane, roughly the trace length times its height above the plane.</p>`,
    },
    {
      title: 'Common mode: the cable',
      html: `<p>A cable that carries a net current $I_{CM}$ (the same direction on all its conductors, returning through stray capacitance) is a short wire antenna. For a length $L$ much shorter than the wavelength, the far field broadside to the cable is that of a Hertzian dipole:</p>
$$E_{CM} = \\frac{\\eta_0}{2c}\\,\\frac{I_{CM}\\,f\\,L}{r} = \\frac{\\mu_0}{2}\\,\\frac{I_{CM}\\,f\\,L}{r} = 6.28\\times10^{-7}\\,\\frac{I_{CM}\\,f\\,L}{r}$$
<p>Paul writes $1.257\\times10^{-6}\\,I_C f L/r$ with $I_C$ the current on each of two wires, i.e. half the net current; Ott’s $4\\pi\\times10^{-7}\\,f L I_{cm}/r$ is the net current over a ground plane. They are the same physics: the page asks for the net current a current probe reads, uses $6.28\\times10^{-7}$ in free space, and doubles it with the ground plane. The field rises only in proportion to $f$, but a few microamps on a metre of cable already reach the Class B limit, so the common-mode path is usually the harder one.</p>`,
    },
    {
      title: 'Ground reflection',
      html: `<p>Radiated tests are made over a metal floor (open-area test site or semi-anechoic chamber) while the antenna height is scanned from 1 to 4 m. At some height the direct and floor-reflected waves arrive in phase, so the measured field can be up to twice the free-space value (+6 dB). Ott writes the loop formula with this factor included ($2.63\\times10^{-14}$). The toggle applies it to both the loop and the cable.</p>`,
    },
    {
      title: 'Clock spectrum',
      html: `<p>A trapezoidal clock of amplitude $X$, period $T = 1/f_0$, pulse width $\\tau = DT$ and equal rise and fall times $t_r$ has harmonics at $nf_0$ with one-sided amplitudes</p>
$$c_n = 2X D\\,\\left|\\frac{\\sin(n\\pi D)}{n\\pi D}\\right|\\,\\left|\\frac{\\sin(n\\pi f_0 t_r)}{n\\pi f_0 t_r}\\right|$$
<p>Bounding each $|\\sin x/x|$ by $\\min(1, 1/x)$ gives the envelope: flat at $2XD$ up to $f_1 = 1/(\\pi\\tau)$, falling at 20 dB/decade up to $f_2 = 1/(\\pi t_r)$, and at 40 dB/decade above. The page uses the envelope by default (with $D$ replaced by $\\min(D, 1-D)$, which gives the same spectrum and a tighter bound) because real duty cycles and edges drift and the exact nulls cannot be relied on. The EMI receiver is calibrated in rms for a sine wave, so each harmonic is entered as $c_n/\\sqrt2$.</p>
<p>Multiplying the spectra shows where trouble comes from: the loop field ($\\propto f^2 c_n$) rises at 40 dB/decade below $f_1$, at 20 dB/decade between the corners and is flat above $f_2$; the cable field ($\\propto f c_n$) is flat between the corners and falls above $f_2$. Slower edges move $f_2$ down and cut both.</p>`,
    },
    {
      title: 'Limits and margin',
      html: `<p>CISPR 32 (Tables A.4/A.5) gives quasi-peak limits from 30 MHz to 1 GHz at 10 m (Class B 30 / 37 dBµV/m, Class A 40 / 47 dBµV/m, step at 230 MHz) and at 3 m (10 dB higher), and average limits above 1 GHz at 3 m. FCC §15.109 gives Class B at 3 m (100, 150, 200, 500 µV/m with steps at 88, 216 and 960 MHz) and Class A at 10 m (90, 150, 210, 300 µV/m); a limit at the other distance is scaled at 20 dB/decade (§15.31(f)). At a step the lower limit applies. A steady harmonic reads the same on the peak, quasi-peak and average detectors, so it is compared directly.</p>
<p>The loop and cable fields are added in phase at every harmonic (the worst case) and the margin is $M = E_{lim} - 20\\log_{10}(E/1\\,\\mu\\text{V/m})$ at the worst harmonic.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Both fields are linear in what you can change: $E_{DM}\\propto I\\,A$ and $E_{CM}\\propto I_{CM}L$. So the largest value of any one of them is found in closed form at every harmonic,</p>
$$A_{max} = \\min_n \\frac{E_{lim,n}\\,10^{-M/20} - E_{CM,n}}{E_{DM,n}/A}$$
<p>and likewise for the loop current, the cable current and the cable length. Feeding the answer back gives exactly the target margin at the governing harmonic. If the other source alone already exceeds the limit less the margin, there is no answer and the page says which source to fix first. With the design margin as the unknown, the page shows the margin the entered design has.</p>`,
    },
    {
      title: 'Validity and practical notes',
      html: `<ul>
<li>Both formulas assume electrically small sources: loop perimeter and cable length well under a quarter wavelength. Above that the current is no longer uniform and the real field levels off and shows nulls, so the estimate becomes pessimistic; the page warns from that frequency.</li>
<li>The fields are the maximum values: in the plane of the loop and broadside to the cable. A real product’s orientation and cable layout change the reading by several dB, so treat the result as an order-of-magnitude design guide with about ±6 dB uncertainty, not a prediction of a test.</li>
<li>Common-mode current is best measured with a current probe round the cable; a few µA at the harmonic is the warning level for Class B.</li>
<li>Cures, cheapest first: a solid return plane right under fast traces (small $A$), slower edges or series damping resistors (lower $f_2$), filtering and ferrites at the cable entry and a low-impedance chassis bond (lower $I_{CM}$), and spread-spectrum clocking (not modelled).</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. R. Paul, <em>Introduction to Electromagnetic Compatibility</em>, 2nd ed., Wiley, 2006: ch. 3 (spectra of trapezoidal waveforms, bounds), ch. 10 (differential- and common-mode emission models).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 12 (radiation from digital circuits: differential- and common-mode models, harmonic envelope).</li>
<li>C. A. Balanis, <em>Antenna Theory</em>, 4th ed., Wiley, 2016, §4.2 (Hertzian dipole) and §5.2 (small loop).</li>
<li>CISPR 32:2015, <em>Electromagnetic compatibility of multimedia equipment — Emission requirements</em>, Tables A.4, A.5.</li>
<li>47 CFR §15.109 (radiated limits), §15.35 (detectors), §15.31(f) (distance extrapolation).</li>
<li>T. Hegarty, <em>A review of EMI standards, part 2 — radiated emissions</em>, Texas Instruments SSZT671, 2018 (limit plots).</li>
</ul>`,
    },
  ],
};
