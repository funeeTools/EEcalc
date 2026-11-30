import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Monopole antennas — how this calculator works',
    lead:
      'A monopole is one half of a dipole standing on a ground plane. The ground acts as a mirror, so the element and its image radiate like a dipole of twice the height, but only into the half-space above the ground. This page computes the impedance and pattern of that image dipole with the sinusoidal-current model (radiation resistance from Si/Ci integrals, reactance by the induced-EMF method), halves the impedance and doubles the directivity, finds the resonant height from where the reactance crosses zero, and adds a base-loading coil, conductor loss and ground loss for the efficiency.',
  },
  sections: [
    {
      title: 'Image theory',
      html: `<p>Over an infinite, perfectly conducting plane, a vertical element of height $h$ carries the same current as one arm of a centre-fed dipole of length $L = 2h$. The fields above the plane are exactly the dipole’s, so the monopole radiates half the power for the same base current:</p>
$$Z_{in,mono} = \\tfrac12 Z_{in,dipole}(L = 2h),\\qquad D_{mono} = 2D_{dipole}$$
<p>With $I(z) = I_m\\sin[k(h - z)]$ the dipole formulas (see the Dipole Antenna page) give, for $h = \\lambda/4$, $Z_{in} = 36.5 + j21.3\\ \\Omega$ and $D = 3.28$ (5.16 dBi). The base resistance is the dipole’s current-maximum value moved to the feed:</p>
$$R_{in} = \\frac{R_r}{\\sin^2(kh)},\\qquad R_r = \\frac{\\eta}{4\\pi}Q(2kh)$$
<p>For a short element ($h \\ll \\lambda$) the current is nearly triangular and $R_{in} \\to 40\\pi^2(h/\\lambda)^2 \\approx 395\\,(h/\\lambda)^2\\ \\Omega$: a 0.05 λ whip has about 1 Ω.</p>`,
    },
    {
      title: 'Resonant height and thickness',
      html: `<p>An exact quarter-wave element is inductive (+j21 Ω). Shortening it makes the induced-EMF reactance pass through zero; the amount depends on the slenderness $2h/d$ through the term $\\mathrm{Ci}(2ka^2/L)$, so a thick tube resonates shorter than a thin wire. With this model: 94.6 % of λ/4 for $2h/d = 100$, 96.5 % for 1 000 and 97.4 % for 10 000, with a resonant resistance of 31–34 Ω. The page finds the height (or the frequency) where $X_{in}$ equals the target by scanning 0.1–0.375 λ and refining with Brent’s method.</p>`,
    },
    {
      title: 'Base loading and efficiency',
      html: `<p>A short monopole is strongly capacitive. A coil at the base with $X_L = -X_{in}$ resonates it; a base coil does not change the current shape on the element, so the radiation resistance stays that of the short element. The coil’s loss resistance $X_L/Q_L$, the element’s skin-effect resistance and the ground-system loss $R_g$ all appear in series at the base:</p>
$$\\eta = \\frac{R_{in}}{R_{in} + R_{cond} + R_g + X_L/Q_L},\\qquad G = \\eta D$$
<p>Because $R_{in}$ falls with the square of the height while the coil reactance grows, short base-loaded verticals lose efficiency quickly; the efficiency graph shows how fast. Longer elements are handled the same way: between about λ/4 and λ/2 the base is inductive and takes a series capacitor, while a 5/8 λ whip (past the half-wave antiresonance) is capacitive again and takes a base coil, as in practice. The page gives whichever series part cancels the reactance at $f$.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Real ground.</strong> This model assumes an infinite perfect ground. A ground-plane antenna with a few horizontal radials, or a vertical over earth, has a higher feed resistance and a pattern that lifts off the horizon. Drooping the radials also raises the feed resistance; no simple closed-form relation for that exists, so it is not modelled.</li>
<li><strong>Ground loss</strong> dominates short ground-mounted verticals. Enter it as $R_g$; measuring the base resistance at resonance and subtracting the radiation resistance is the usual way to estimate it.</li>
<li><strong>Matching.</strong> A resonant thin λ/4 monopole is 31–34 Ω (SWR ≈ 1.5 on 50 Ω); a short loaded one needs a matching network as well as the loading coil.</li>
<li><strong>Cut long, then trim.</strong> Insulation, nearby objects and the mounting change the resonance by a few percent.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. A. Balanis, <em>Antenna Theory: Analysis and Design</em>, 3rd/4th ed., Wiley: §4.7 (ground effects, image theory, quarter-wave monopole), §4.5–4.6 (finite dipole), §4.3 (short dipole), §8.5 (induced-EMF self-impedance).</li>
<li>P. S. Carter, “Circuit relations in radiating systems and applications to antenna problems,” <em>Proc. IRE</em>, 20(6), pp. 1004–1041, 1932.</li>
</ul>`,
    },
  ],
};
