import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Audio delay time — how this calculator works',
    lead:
      'Sound in air travels about 343 m/s, so a loudspeaker 34 m away is heard 100 ms late. This page turns distances into delay times for aligning a delayed loudspeaker (delay tower, front fill, under-balcony speaker, or a subwoofer and tops) with the main system, adds a precedence offset so the image stays on the main system, and gives the delay in samples and as a phase shift. It also gives tempo-synced delay times for musical effects.',
  },
  sections: [
    {
      title: 'Speed of sound',
      html: `<p>For dry air the speed of sound depends only on the absolute temperature. This page uses the ISO 9613-1 reference value of 343.2 m/s at 20 °C with the ideal-gas square-root law:</p>
$$c = 343.2\\sqrt{\\frac{T}{293.15\\ \\text{K}}}\\ \\text{m/s}$$
<p>That is 331.3 m/s at 0 °C and about 0.6 m/s more per degree, so a delay set on a cold morning is about 0.17 % too long per °C of warming: 2 ms on a 100 m throw over 10 °C (table “Delay vs air temperature”). Humidity raises $c$ slightly (a few tenths of a per cent in warm, humid air) and is not included.</p>`,
    },
    {
      title: 'Aligning a delayed loudspeaker',
      html: `<p>A listener at $d_{main}$ from the main system and $d_{fill}$ from a delayed loudspeaker hears the delayed speaker first unless it is delayed by the travel-time difference. Adding a small precedence offset $t_H$ makes the main system arrive first:</p>
$$t_d = \\frac{d_{main} - d_{fill}}{c} + t_H$$
<p>With the main system’s sound arriving 5–20 ms earlier, listeners localise on it even when the delayed speaker is several decibels louder: the precedence (Haas) effect. Haas found that a delayed copy within about 30 ms fuses with the first arrival and can be up to about 10 dB louder before it pulls the image or is heard as an echo; beyond about 30–40 ms it is heard as a separate echo, particularly on speech. For drivers in one box, or a subwoofer and tops, the offset is 0: there the goal is the same arrival time.</p>
<p>The alignment is exact only on the line through both sources and the chosen seat; elsewhere the path difference changes. Align for a seat in the middle of the delayed speaker’s coverage.</p>`,
    },
    {
      title: 'Samples and phase',
      html: `<p>A processor at sample rate $f_s$ delays in whole samples: $N = \\mathrm{round}(t_d f_s)$. One sample at 48 kHz is 20.8 µs, about 7 mm of sound travel. At a frequency $f$ the delay is a phase shift</p>
$$\\varphi = 360^\\circ \\cdot f \\cdot t_d$$
<p>shown wrapped to ±180° and unwrapped. When aligning a subwoofer to the tops at the crossover, a delay of a whole period looks right on a phase trace but is still a period late: align the arrival (impulse) first, then trim the phase.</p>`,
    },
    {
      title: 'Tempo-synced delays (solve for tempo)',
      html: `<p>One beat (a quarter note) lasts $60/\\text{BPM}$ seconds. A note value of $k$ beats lasts $60k/\\text{BPM}$; a dotted note lasts $\\tfrac32$ of its value and a triplet note $\\tfrac23$. At 120 BPM a quarter note is 500 ms, a dotted eighth 375 ms and an eighth-note triplet 167 ms. Click ◎ on the tempo to type a delay time (from a tap-tempo or a measured echo) and get the tempo instead.</p>`,
    },
    {
      title: 'Solving for a distance',
      html: `<p>Click ◎ on either distance to find where a given delay aligns: $d_{main} = d_{fill} + (t_d - t_H)c$ or $d_{fill} = d_{main} - (t_d - t_H)c$. A delay shorter than the offset, or longer than the travel time plus the offset, would need a negative distance and is reported as an error.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>ISO 9613-1:1993, <i>Acoustics — Attenuation of sound during propagation outdoors — Part 1</i> (reference speed of sound, 343.2 m/s at 293.15 K).</li>
<li>H. Haas, “Über den Einfluss eines Einfachechos auf die Hörsamkeit von Sprache”, <i>Acustica</i> 1, 49–58 (1951); English translation “The influence of a single echo on the audibility of speech”, <i>J. Audio Eng. Soc.</i> 20(2), 146–159 (1972).</li>
<li>H. Wallach, E. B. Newman and M. R. Rosenzweig, “The precedence effect in sound localization”, <i>Am. J. Psychol.</i> 62, 315–336 (1949).</li>
<li>F. A. Everest and K. C. Pohlmann, <i>Master Handbook of Acoustics</i>, 6th ed., McGraw-Hill, 2015 (speed of sound, Haas effect).</li>
<li>L. L. Beranek and T. J. Mellow, <i>Acoustics: Sound Fields and Transducers</i>, Academic Press, 2012 (speed of sound in air).</li>
</ul>`,
    },
  ],
};
