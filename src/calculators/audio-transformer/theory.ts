import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Audio transformer — how this calculator works',
    lead:
      'An audio transformer changes voltage by its turns ratio and impedance by the square of it. This page sizes the ratio for a source and load, then follows a real transformer through its equivalent circuit to find the level change, the insertion loss of its windings and the −3 dB band set by the primary inductance (bass) and the leakage inductance and capacitance (treble). A second mode handles 70 V and 100 V constant-voltage speaker lines: tap power and impedance, and the total load on the amplifier.',
  },
  sections: [
    {
      title: 'Ratio, impedance and level',
      html: `<p>With $n = N_1/N_2$ the ideal transformer gives</p>
$$\\frac{V_2}{V_1} = \\frac1n,\\qquad \\frac{I_2}{I_1} = n,\\qquad Z_1 = n^2 Z_2\\ \\Leftrightarrow\\ n = \\sqrt{Z_1/Z_2}.$$
<p>A 5 kΩ : 8 Ω valve output transformer is therefore 25 : 1, and a 1 : 10 microphone transformer shows a 15 kΩ preamp input to the microphone as 150 Ω. The level change is $20\\log_{10}(1/n)$: −28 dB for 25 : 1, +20 dB for 1 : 10. Power is conserved, so a step-up in voltage is a step-down in current. The source sees the load through the transformer, and the load sees the source impedance divided by $n^2$.</p>`,
    },
    {
      title: 'The real transformer: windings and insertion loss',
      html: `<p>Referred to the primary, the windings add $R_1$ and $n^2R_2$ in series with the reflected load $n^2Z_2$. At mid-band</p>
$$\\frac{V_2}{V_1} = \\frac{n Z_2}{R_1 + n^2(R_2 + Z_2)},\\qquad IL = 20\\log_{10}\\frac{R_s + n^2 Z_2}{R_s + R_1 + n^2(R_2 + Z_2)}.$$
<p>The insertion loss compares the output with that of an ideal transformer of the same ratio between the same source and load, so it counts only what the windings lose. It is small (a fraction of a dB) when the winding resistances are small next to the circuit impedances.</p>`,
    },
    {
      title: 'Bandwidth: primary inductance, leakage and capacitance',
      html: `<p>The page evaluates the full equivalent circuit — $R_s$, $R_1$, the primary inductance $L_p$ in shunt, the leakage inductance $L_{lk}$ in series, $n^2R_2$, the secondary capacitance referred as $C_2/n^2$ and the load $n^2Z_2$ — at every frequency, and finds the −3 dB points on that exact response. The two corners are easy to reason about:</p>
$$f_L \\approx \\frac{(R_s + R_1)\\,\\|\\,n^2(R_2 + Z_2)}{2\\pi L_p},\\qquad f_H \\approx \\frac{R_s + R_1 + n^2(R_2 + Z_2)}{2\\pi L_{lk}}\\ \\ (\\text{no } C_2).$$
<p>At low frequencies $L_p$ shunts the primary and sees the source and the reflected load in parallel, so driving a transformer from a low source impedance extends its bass for the same inductance. At high frequencies the leakage inductance and the capacitance across the secondary form a resonant low-pass at $1/(2\\pi\\sqrt{L_{lk} C_2/n^2})$; a lightly loaded secondary rings, which is why input transformers are terminated or given a damping RC network. The page warns when the response rises more than 1 dB.</p>`,
    },
    {
      title: '70 V and 100 V speaker lines',
      html: `<p>A constant-voltage line runs every loudspeaker in parallel from an amplifier whose full-power output is the rated line voltage (70.7 V or 100 V rms). Each speaker has a transformer whose tap sets the power it draws:</p>
$$Z_\\text{tap} = \\frac{V^2}{P_\\text{tap}},\\qquad Z_\\text{tot} = \\frac{V^2}{\\sum P},\\qquad V_\\text{spk} = \\sqrt{P_\\text{tap} Z_\\text{spk}}.$$
<p>A 5 W tap on a 70.7 V line is 1 kΩ; eight of them load the amplifier with 125 Ω and 40 W. The amplifier is not overloaded while the sum of the tap powers stays within its rating (the load stays above $V^2/P_\\text{amp}$). The high line voltage keeps the current, and so the cable loss, low on long runs.</p>`,
    },
    {
      title: 'Using the page and practical notes',
      html: `<ul>
<li>Click ◎ on the turns ratio, the primary impedance or the secondary load to solve it from the other two; the speaker-line mode solves tap impedance from tap power or the reverse.</li>
<li>Primary inductance is the inductance at the operating level: it is lower at very small signals and collapses near saturation, which sets the maximum level at the lowest frequency. Core loss and distortion are not modelled.</li>
<li>Leakage inductance is measured at the primary with the secondary shorted; winding capacitance referred to the secondary adds to the cable and load capacitance in $C_2$.</li>
<li>For a power transformer, regulation and core flux, see the transformer turns ratio page.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>B. Whitlock, “Audio Transformers”, ch. 11 in G. Ballou (ed.), <em>Handbook for Sound Engineers</em>, 4th ed., Focal Press, 2008.</li>
<li>Jensen Transformers, application notes and data sheets on input and output transformers (jensen-transformers.com).</li>
<li>A. E. Fitzgerald, C. Kingsley, S. D. Umans, <em>Electric Machinery</em>, 6th ed., McGraw-Hill, 2003, §2.2–2.4.</li>
<li>D. Self, <em>Small Signal Audio Design</em>, 3rd ed., Focal Press, 2020 (transformer-coupled inputs and outputs).</li>
</ol>`,
    },
  ],
};
