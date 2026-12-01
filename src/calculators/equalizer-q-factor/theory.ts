import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Equalizer Q factor — how this calculator works',
    lead:
      'A parametric or graphic equalizer band is set by its centre frequency and its width, given either as Q or as a bandwidth in octaves. This page converts exactly between Q, octaves and hertz, finds the band edges, draws the peaking (bell) filter of Robert Bristow-Johnson’s Audio EQ Cookbook for your gain, and lists the ISO 266 centres and matching Q of 1, 2/3 and 1/3-octave graphic equalizers.',
  },
  sections: [
    {
      title: 'Q, octaves and band edges',
      html: `<p>A band from $f_1$ to $f_2$ is centred geometrically (equal octaves either side), and its width is</p>
$$f_0 = \\sqrt{f_1 f_2},\\qquad Q = \\frac{f_0}{f_2 - f_1},\\qquad N = \\log_2\\frac{f_2}{f_1}\\ \\text{octaves}.$$
<p>So $f_{1,2} = f_0\\,2^{\\mp N/2}$, and eliminating the edges gives the exact relation</p>
$$\\frac{1}{Q} = 2\\sinh\\!\\left(\\frac{\\ln 2}{2}\\,N\\right) \\quad\\Leftrightarrow\\quad Q = \\frac{\\sqrt{2^N}}{2^N - 1},\\qquad N = \\frac{2}{\\ln 2}\\,\\operatorname{asinh}\\frac{1}{2Q}.$$
<p>One octave is $Q = \\sqrt2 = 1.414$, 2/3 octave $Q = 2.145$ and 1/3 octave $Q = 4.318$. For narrow bands $N \\approx 1.4427/Q$ (within 0.5 % for $Q > 3$). The bandwidth in hertz is simply $f_0/Q$.</p>`,
    },
    {
      title: 'The peaking (bell) filter and what Q means for it',
      html: `<p>The cookbook’s peaking EQ is the analog prototype, with $s$ normalised to $\\omega_0$ and $A = 10^{G/40}$ ($G$ = boost or cut in dB):</p>
$$H(s) = \\frac{s^2 + s\\,A/Q + 1}{s^2 + s/(AQ) + 1}.$$
<p>Its gain is $A^2$ ($G$ dB) at $f_0$ and 0 dB far away. Setting $|H|^2 = A^2$ (half the gain in dB) reduces to $|1-\\omega^2| = \\omega/Q$, the same equation as the −3 dB points of a band-pass filter, so with this definition $f_1$ and $f_2$ above are exactly the frequencies where the bell has half its dB gain, for boost and for cut alike. This is the cookbook’s bandwidth definition for peaking EQs.</p>
<p>Some analog equalizers instead quote the width 3 dB below the peak (or above the dip). From the same $H(s)$ those edges satisfy $|1-\\omega^2| = \\omega k/Q$ with $k = A/\\sqrt{A^4-2}$ for a boost (only above 3.01 dB) or $k = A/\\sqrt{1-2A^4}$ for a cut. The page lists them with the Q they imply, so a setting can be carried between the two conventions. Neither is wrong: compare equalizers only with the same definition.</p>`,
    },
    {
      title: 'Digital biquad',
      html: `<p>The cookbook turns the prototype into a biquad by the bilinear transform with $\\omega_0 = 2\\pi f_0/F_s$ and $\\alpha = \\sin\\omega_0/(2Q)$:</p>
$$b_0 = 1+\\alpha A,\\ b_1 = -2\\cos\\omega_0,\\ b_2 = 1-\\alpha A,\\quad a_0 = 1+\\alpha/A,\\ a_1 = -2\\cos\\omega_0,\\ a_2 = 1-\\alpha/A.$$
<p>The peak stays exactly at $f_0$ with gain $G$, but the frequency warping of the bilinear transform squeezes the bell as $f_0$ approaches $F_s/2$. The page finds the half-gain edges on the exact digital response, and gives the cookbook’s digital form $1/Q = 2\\sinh(\\tfrac{\\ln2}{2} N\\,\\omega_0/\\sin\\omega_0)$, an approximate Q for a width in octaves specified for the digital filter: it corrects most of the warping, but close to $F_s/2$ the resulting bell can still be several per cent off the intended width (about 9 % for a 3.5-octave band at 7.5 kHz and 44.1 kHz), so check the digital edges listed. Below about $F_s/20$ the analog and digital Q values agree within 2 %.</p>`,
    },
    {
      title: 'Graphic equalizers',
      html: `<p>Graphic equalizers place their bands on the ISO 266 preferred frequencies: the base-10 series $f = 1000\\cdot10^{k/10}$ Hz, rounded to the nominal values 20, 25, 31.5, 40 … 16 k, 20 kHz. One third-octave is the ratio $10^{0.1} = 1.2589$, very close to $2^{1/3} = 1.2599$. A 31-band (1/3-octave) equalizer uses every centre, a 15-band (2/3-octave) one every second centre from 25 Hz, and a 10-band (octave) one every third from 31.5 Hz. Bands that meet at their edges need the Q of their spacing (4.318, 2.145 or 1.414). The third graph shows five neighbouring bands boosted together: with the matching Q the summed response is not flat: neighbouring bells overlap, so the total boost exceeds the setting of each band and ripples between centres.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>Type Q, the width in octaves or the width in hertz; the other two are computed (green). Click ◎ on a computed row to type into it instead. The bell graph and the sketch use the gain you enter; at 0 dB the filter is flat but the band still has its edges.</p>
<p>Practical notes: equalizers from different makers label the same knob position with different Q values because of the edge definitions above, and many analog designs are “proportional-Q”, getting narrower as the boost grows. The figures here describe the cookbook filter exactly; for a specific product check its manual’s definition.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>R. Bristow-Johnson, <em>Cookbook formulae for audio EQ biquad filter coefficients</em> (Audio EQ Cookbook), published as a W3C note (w3.org/TR/audio-eq-cookbook).</li>
<li>D. Bohn, <em>Bandwidth in Octaves Versus Q in Bandpass Filters</em>, RaneNote 170, Rane Corporation, 2008.</li>
<li>ISO 266:1997, <em>Acoustics — Preferred frequencies</em>; IEC 61260-1:2014, <em>Electroacoustics — Octave-band and fractional-octave-band filters</em>.</li>
<li>G. Ballou (ed.), <em>Handbook for Sound Engineers</em>, 4th ed., Focal Press, 2008 (equalizer chapters).</li>
</ol>`,
    },
  ],
};
