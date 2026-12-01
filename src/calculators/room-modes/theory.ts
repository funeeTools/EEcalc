import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Room modes — how this calculator works',
    lead:
      'A closed room is a three-dimensional resonator. At low frequencies its response is set by a few standing waves, the room modes, whose frequencies follow from the room’s dimensions alone. This page lists them for a rectangular room, sorts them into axial, tangential and oblique modes, checks their spread with the Bonello criterion and the ITU-R BS.1116 proportions, and finds the Schroeder frequency above which the modes merge into a statistical field.',
  },
  sections: [
    {
      title: 'Mode frequencies',
      html: `<p>For a rectangular room with rigid walls, the sound pressure of a mode is a product of cosines, one per dimension, and the mode frequencies are</p>
$$f_{n_x n_y n_z} = \\frac{c}{2}\\sqrt{\\left(\\frac{n_x}{L}\\right)^2 + \\left(\\frac{n_y}{W}\\right)^2 + \\left(\\frac{n_z}{H}\\right)^2}$$
<p>with whole numbers $n_x, n_y, n_z \\ge 0$, not all zero. A mode with one non-zero index is <b>axial</b> (a wave bouncing between two opposite walls), with two it is <b>tangential</b> (four walls), with three <b>oblique</b> (all six). Axial modes are the strongest: following Morse and Bolt, a tangential mode carries about half the energy of an axial one (−3 dB) and an oblique mode a quarter (−6 dB), which is the stem height in the graph.</p>
<p>The lowest mode is the first axial mode of the longest dimension, $c/2L$: half a wavelength fits between the walls, with pressure maxima at both walls and a null in the middle (the drawing). The speed of sound is $c = 343.2\\sqrt{T/293.15\\ \\text{K}}$ m/s, the ISO 9613-1 reference; it rises by about 0.6 m/s per °C, which moves every mode by about 0.17 % per °C.</p>`,
    },
    {
      title: 'How many modes, and how wide',
      html: `<p>The number of modes below $f$ grows with the cube of frequency (Morse and Bolt; Kuttruff ch. 3):</p>
$$N(f) \\approx \\frac{4\\pi V}{3}\\left(\\frac{f}{c}\\right)^3 + \\frac{\\pi S}{4}\\left(\\frac{f}{c}\\right)^2 + \\frac{L_e}{8}\\frac{f}{c}$$
<p>with volume $V$, surface $S$ and total edge length $L_e = 4(L+W+H)$. The page shows it next to the exact count as a check. Each mode is a resonance with a half-power bandwidth set by the room’s damping:</p>
$$B = \\frac{3\\ln 10}{\\pi T_{60}} \\approx \\frac{2.2}{T_{60}}$$
<p>When the spacing between modes is much larger than $B$ the response has separate peaks and dips; when several modes fall within one bandwidth they blend. Schroeder put the crossover where about three modes overlap in a bandwidth:</p>
$$f_S \\approx 2000\\sqrt{T_{60}/V}$$
<p>Below $f_S$ treat individual modes (placement, bass traps, equalisation); above it the room behaves statistically and the RT60 page applies.</p>`,
    },
    {
      title: 'Judging the proportions',
      html: `<p><b>Bonello criterion</b> (Bonello, JAES 1981). Count the modes in each one-third-octave band for the first 48 modes. The count should never fall from one band to the next (equal counts are allowed), and a band may hold coincident modes only if it holds at least five modes. On this page modes within 0.5 % of each other count as coincident: that catches degenerate modes (two dimensions in a simple ratio) and near-degenerate ones, but not pairs that are merely closer than a mode bandwidth, which the page counts separately under Spacing. The 48-mode range and this threshold follow secondary descriptions of Bonello’s paper; the threshold is this page’s choice. A cube fails at once: its three first axial modes are one triple mode.</p>
<p><b>ITU-R BS.1116-3</b> §8.2.2 asks a reference listening room for $1.1\\,w/h \\le l/h \\le 4.5\\,w/h - 4$ with $l/h < 3$ and $w/h < 3$, a floor area of 20–60 m² for two-channel listening (30–70 m² multichannel), and a mean reverberation time $T_m = 0.25\\,(V/100\\ \\text{m}^3)^{1/3}$ s between 200 Hz and 4 kHz.</p>
<p><b>Published ratios</b> (height : width : length): Sepmeyer’s 1 : 1.14 : 1.39, 1 : 1.28 : 1.54 and 1 : 1.60 : 2.33, and Louden’s 1 : 1.4 : 1.9. Picking one keeps the height and scales the other two. No ratio removes modes: it only spreads them more evenly. Dimensions in simple whole-number ratios (2 : 1, 3 : 2) stack axial modes of different directions on one frequency, and the page warns about those.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>Use the inside dimensions. Real walls are not rigid: plasterboard on studs flexes and absorbs below about 100 Hz, which lowers and damps the first modes compared with this model.</li>
<li>A listener or subwoofer at a pressure null of a mode does not hear or excite it; at a wall or corner every mode is at a maximum. The drawing shows where the nulls of one axial mode lie.</li>
<li>Non-rectangular rooms, openings into other rooms and large furniture shift the modes; measure the room to confirm.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>H. Kuttruff, <i>Room Acoustics</i>, 6th ed., CRC Press, 2016, ch. 3 (normal modes of a rectangular room, mode count, bandwidth, Schroeder frequency).</li>
<li>F. A. Everest and K. C. Pohlmann, <i>Master Handbook of Acoustics</i>, 6th ed., McGraw-Hill, 2015 (axial, tangential and oblique modes; room proportions; Bonello criterion).</li>
<li>P. M. Morse and R. H. Bolt, “Sound waves in rooms”, <i>Rev. Mod. Phys.</i> 16, 69 (1944).</li>
<li>M. R. Schroeder and K. H. Kuttruff, “On frequency response curves in rooms”, <i>J. Acoust. Soc. Am.</i> 34, 76 (1962).</li>
<li>O. J. Bonello, “A new criterion for the distribution of normal room modes”, <i>J. Audio Eng. Soc.</i> 29(9), 597–606 (1981).</li>
<li>L. W. Sepmeyer, “Computed frequency and angular distribution of the normal modes of vibration in rectangular rooms”, <i>J. Acoust. Soc. Am.</i> 37, 413 (1965); M. M. Louden, “Dimension ratios of rectangular rooms with good distribution of eigentones”, <i>Acustica</i> 24, 101 (1971).</li>
<li>ITU-R BS.1116-3 (2015), <i>Methods for the subjective assessment of small impairments in audio systems</i>, §8.2.</li>
<li>ISO 9613-1:1993, <i>Acoustics — Attenuation of sound during propagation outdoors — Part 1</i> (speed of sound reference).</li>
</ul>`,
    },
  ],
};
