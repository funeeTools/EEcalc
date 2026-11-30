import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Torque units — how this converter works',
    lead:
      'Type a torque into the row of the unit you have; every other row is computed from it. All the units here are a force times a length, and every force and length used is defined exactly, so every ratio is exact: the oz·in and kg·cm figures on motor and servo data sheets convert without rounding.',
  },
  sections: [
    {
      title: 'Torque is force times lever arm',
      html: `<p>A force $F$ acting at a distance $r$ from an axis, at right angles to the arm, gives a torque</p>
$$T = F\\,r$$
<p>so a torque unit is a force unit times a length unit. The SI unit is the newton metre, N·m. It has the same dimensions as the joule, but the SI Brochure keeps the name N·m for torque so that a moment is not mistaken for energy. Over one full turn a torque does work $2\\pi T$ joules, and at an angular speed $\\omega$ it delivers power $P = T\\omega$, with $\\omega = 2\\pi n/60$ for $n$ in rpm.</p>`,
    },
    {
      title: 'The defined force units',
      html: `<p>The customary and gravitational units are fixed by definition (NIST SP 811, Appendix B, footnotes 22 and 23):</p>
$$1\\ \\text{kgf} = 9.806\\,65\\ \\text{N},\\qquad 1\\ \\text{lbf} = 0.453\\,592\\,37\\ \\text{kg} \\times 9.806\\,65\\ \\text{m/s}^2 = 4.448\\,221\\,615\\,260\\,5\\ \\text{N}$$
<p>The ounce-force is a sixteenth of a pound-force, the gram-force a thousandth of a kilogram-force, and the dyne is $10^{-5}$ N. With 1 in = 0.0254 m and 1 ft = 0.3048 m exactly:</p>
$$1\\ \\text{ozf·in} = 7.061\\,551\\,8\\ \\text{mN·m},\\quad 1\\ \\text{lbf·in} = 0.112\\,984\\,83\\ \\text{N·m},\\quad 1\\ \\text{lbf·ft} = 1.355\\,817\\,9\\ \\text{N·m}$$
$$1\\ \\text{kgf·cm} = 0.098\\,066\\,5\\ \\text{N·m},\\quad 1\\ \\text{gf·cm} = 98.066\\,5\\ \\mu\\text{N·m},\\quad 1\\ \\text{dyn·cm} = 10^{-7}\\ \\text{N·m}$$
<p>(the digits shown are rounded; the page uses the exact products). NIST SP 811 lists these factors rounded to seven digits.</p>`,
    },
    {
      title: 'Motor and servo data sheets',
      html: `<p>Data sheets mix units by tradition. US stepper and small-motor catalogues give oz·in (meaning ozf·in); European and Japanese catalogues give mN·m or N·cm; hobby servos give kg·cm (meaning kgf·cm) at a stated supply voltage. A gravitational unit is a force unit even when written “kg”: 1 kg·cm is the torque of a 1 kg mass hanging on a 1 cm arm under standard gravity.</p>
<p>The two graphs show what a torque does at the shaft: the power $P = T\\omega$ it delivers at a speed (the operating point is marked at 1000 rpm), and the force $F = T/r$ it can apply at a pulley, arm or wheel radius (marked at 1 cm). Both assume the torque is available at that speed; a real motor's torque falls with speed along its torque–speed curve (see the DC motor pages).</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (2.5m, 40, 1e3). The diagram places the torque on a log scale of SI prefixes.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.8 and B.9 (moment of force or torque; footnotes 22–23 on the pound and the pound-force).</li>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 4 (newton, newton metre for moment of force), Table 7 (SI prefixes).</li>
</ol>`,
    },
  ],
};
