import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Doppler shift — how this calculator works',
    lead:
      'A wave from or off a moving object arrives at a different frequency, shifted by the closing speed in wavelengths per second. This page gives the shift of a radar echo (two-way) or of a one-way link, solves the speed, the angle or the carrier frequency from a measured shift, works out the angle for a satellite passing overhead, and checks the special-relativistic correction.',
  },
  sections: [
    {
      title: 'First-order Doppler shift',
      html: `<p>Only the part of the velocity along the line of sight changes the path length: the radial (closing) speed $v_r = v\\cos\\theta$, with $\\theta$ the angle between the velocity and the line from the target to the station. A one-way link sees</p>
$$f_d = \\frac{v_r}{\\lambda} = \\frac{v f \\cos\\theta}{c}$$
<p>A monostatic radar’s echo travels the shrinking range twice, so its shift is doubled (Skolnik, eq. 3.2):</p>
$$f_d = \\frac{2 v_r}{\\lambda} = \\frac{2 v f\\cos\\theta}{c}$$
<p>The sign convention here is the usual one: positive when the distance shrinks (the received frequency is higher), negative when it grows. A K-band traffic radar at 24.125 GHz sees about 44.7 Hz per km/h of closing speed; at 77 GHz each m/s is 514 Hz. The inverse, $\\lambda/2$ m/s per Hz for a radar, sets how finely a Doppler filter bank resolves speed.</p>`,
    },
    {
      title: 'The angle and the cosine error',
      html: `<p>A target moving across the beam ($\\theta = 90°$) gives no shift, and near 90° the shift changes fast with the angle: a speed derived from a shift is too low by the factor $\\cos\\theta$ if the angle is ignored. Traffic radars are therefore mounted at a small angle to the road, which always reads slightly low (10° costs 1.5 %). Solving for the angle uses $\\cos\\theta = f_d c / (K v f)$ with $K = 2$ for a radar and 1 for a link; a shift larger than the head-on value has no angle.</p>`,
    },
    {
      title: 'Satellite passing overhead',
      html: `<p>For a satellite in a circular orbit at height $h$ passing straight over a ground station (earth radius $R = 6371$ km, earth rotation ignored), the sine rule in the triangle earth centre – station – satellite gives the angle between the orbital velocity and the line of sight at elevation $\\varepsilon$:</p>
$$\\cos\\theta = \\frac{R\\cos\\varepsilon}{R + h}, \\qquad v = \\sqrt{\\frac{\\mu}{R + h}}$$
<p>The shift is largest at the horizon (rising +, setting −), passes through zero overhead and changes fastest there, at $K f R v^2/(c\\,h\\,(R + h))$ hertz per second (the range accelerates at $v^2/h$ minus the orbit’s own centripetal $v^2/(R+h)$). A 550 km LEO satellite at 437 MHz moves at 7.59 km/s and shifts by up to ±10.2 kHz one-way. The earth’s rotation adds up to about 0.46 km/s × cos(latitude) and tilts the curve; Ali, Al-Dhahir and Hershey (1998) give the full expression.</p>`,
    },
    {
      title: 'When relativity matters',
      html: `<p>The formulas above are first order in $\\beta = v/c$. Exactly, for a radar at rest and a moving reflector (angles in the radar’s frame), and for a moving transmitter or a moving receiver (the other end at rest, angles in its frame),</p>
$$f_r = f\\,\\frac{1 + \\beta\\cos\\theta}{1 - \\beta\\cos\\theta}, \\qquad f_r = \\frac{f}{\\gamma\\,(1 - \\beta\\cos\\theta)}, \\qquad f_r = \\gamma f\\,(1 + \\beta\\cos\\theta),\\quad \\gamma = \\frac{1}{\\sqrt{1-\\beta^2}}$$
<p>The difference from the first-order shift is of order $\\beta^2 f$: millihertz for cars and aircraft, a fraction of a hertz for a LEO satellite (β ≈ 2.5 × 10⁻⁵), and only at percent-of-light speeds does it reach percent level. Precise satellite tracking (GNSS clocks, deep-space ranging) models it together with the gravitational frequency shift, which is of the same order; this page shows the second-order term so you can judge it.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>Click ◎ beside the shift, the speed, the angle or the frequency to make it the unknown. The first-order formula is linear in each of them, so the answers are exact inverses: $v = f_d c/(K f\\cos\\theta)$, $f = f_d c/(K v\\cos\\theta)$. A shift whose sign disagrees with the angle (a positive shift from a receding target) has no answer, and the page says which to change.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Pulsed radars</strong> sample the Doppler at the pulse repetition frequency: shifts above PRF/2 alias (blind speeds at multiples of $\\lambda\\cdot\\text{PRF}/2$).</li>
<li><strong>Moving radar.</strong> On a car or aircraft, add the platform’s own speed along the line of sight; ground clutter then has a Doppler spread of its own.</li>
<li><strong>Links.</strong> OFDM systems care about the shift relative to the subcarrier spacing: 973 Hz at 300 km/h and 3.5 GHz is 3 % of a 30 kHz spacing.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>M. I. Skolnik, <em>Introduction to Radar Systems</em>, 3rd ed., McGraw-Hill, 2001, §3.1 (Doppler frequency shift).</li>
<li>M. A. Richards, <em>Fundamentals of Radar Signal Processing</em>, 2nd ed., McGraw-Hill, 2014, ch. 2.</li>
<li>I. Ali, N. Al-Dhahir, J. E. Hershey, “Doppler characterization for LEO satellites,” <em>IEEE Transactions on Communications</em> 46(3), 1998, pp. 309–313.</li>
<li>J. D. Jackson, <em>Classical Electrodynamics</em>, 3rd ed., Wiley, 1999, ch. 11 (relativistic Doppler shift).</li>
<li>NIMA TR8350.2, <em>Department of Defense World Geodetic System 1984</em>, 3rd ed. (μ = 3.986 004 418 × 10¹⁴ m³/s²).</li>
</ul>`,
    },
  ],
};
