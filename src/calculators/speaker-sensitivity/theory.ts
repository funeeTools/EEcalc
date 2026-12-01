import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Loudspeaker sensitivity — how this calculator works',
    lead:
      'A loudspeaker’s sensitivity is the sound pressure level it produces on axis at 1 m for a reference drive. From it, the power fed to the speaker and the listening distance give the level at the listener through the inverse-square law. The page converts between the two ways sensitivity is quoted, adds up several speakers, and sizes the amplifier so the programme’s peaks, not just its average, are reproduced without clipping.',
  },
  sections: [
    {
      title: 'Sensitivity: 1 W or 2.83 V',
      html: `<p>Data sheets quote the SPL at 1 m either for 1 W into the nominal impedance $Z$ ($S_{1W}$) or for 2.83 V rms across the speaker ($S_{2.83V}$). Sound pressure is proportional to the drive voltage, and $P = V^2/Z$, so</p>
$$S_{2.83V} = S_{1W} + 10\\log_{10}\\frac{(2.83\\ \\text{V})^2}{Z \\cdot 1\\ \\text{W}}$$
<p>2.83 V is the rounded $\\sqrt{8}$ V, which is 1 W into 8 Ω (exactly 1.0011 W, +0.005 dB). A 4 Ω speaker takes 2 W at 2.83 V, so its 2.83 V figure is 3 dB higher than its 1 W figure: the reason a 4 Ω speaker can look “more sensitive” on paper.</p>
<p>The rating is a far-field value referred back to 1 m: the maker measures farther out, where the speaker behaves as a point source, and scales the result to what the inverse-square law would give at 1 m.</p>`,
    },
    {
      title: 'Level at the listener',
      html: `<p>In a free field the sound power spreads over a sphere whose area grows with the square of the distance, so the pressure level falls 6.02 dB per doubling of distance. With an average electrical power $P$ per speaker at distance $d$:</p>
$$L = S_{1W} + 10\\log_{10}\\frac{P}{1\\ \\text{W}} - 20\\log_{10}\\frac{d}{1\\ \\text{m}} + G_N + G_b$$
<p>$G_b$ is a placement correction you choose (0 dB when the speaker is used as measured). A small source near a rigid wall radiates into half the space; at low frequencies, where a cone moves a fixed volume of air, this raises the level by up to 6 dB per boundary. Above the bass the cabinet is already directional and the gain fades, so the page leaves this to you instead of guessing.</p>`,
    },
    {
      title: 'Several speakers',
      html: `<p>$N$ identical speakers, each fed $P$ and at about the same distance, add in one of two ways:</p>
<ul>
<li><strong>Uncorrelated</strong> signals (different programme, or one programme at high frequencies where the path differences scramble the phase) add in power: $G_N = 10\\log_{10}N$, so two speakers give +3 dB.</li>
<li><strong>In phase</strong> (the same signal, and path differences much smaller than a wavelength — bass from closely stacked cabinets) the pressures add: $G_N = 20\\log_{10}N$, so two speakers give +6 dB. Half of that is the doubled electrical power, the other half is the coherent addition.</li>
</ul>
<p>Real systems sit in between and vary with frequency and position; comb filtering appears where the paths differ by half a wavelength.</p>`,
    },
    {
      title: 'Peaks, crest factor and amplifier size',
      html: `<p>Music and speech have peaks well above their average. With crest factor $CF$ (peak/rms, in dB) the peak level is $L_{pk} = L + CF$. A programme of average power $P$ peaks at a voltage $10^{CF/20}\\sqrt{PZ}$, which an amplifier only reproduces cleanly if its sine rating is at least</p>
$$P_{amp} = \\frac{P\\cdot 10^{CF/10}}{2}$$
<p>because a sine of power $P_{amp}$ peaks at $\\sqrt{2P_{amp}Z}$. For a sine ($CF$ = 3.01 dB) this is just $P$; pink noise (about 12 dB) needs 4 dB more, dynamic music (15–20 dB) 12–17 dB more than the average power.</p>`,
    },
    {
      title: 'Solving for power or distance',
      html: `<p>Click ◎ beside the power, the distance or the average SPL. The level equation is inverted in closed form: $P = 10^{(L - S_{1W} - G_N - G_b + 20\\log_{10}d)/10}$ and $d = 10^{(S_{1W} + 10\\log_{10}P + G_N + G_b - L)/20}$, so a solved value fed back reproduces the target exactly.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li><strong>Near field.</strong> Closer than about 1 m, or a few times the cabinet size, the speaker is not a point source and the inverse-square law fails; the page warns.</li>
<li><strong>Rooms.</strong> Indoors the reflections build a reverberant field whose level is nearly the same everywhere. Beyond the critical distance it dominates and the level stops falling, so the free-field figure is a lower bound far from the speaker.</li>
<li><strong>Long throws.</strong> Outdoors over tens of metres, air absorbs the treble (ISO 9613-1) and wind and temperature gradients bend the sound; neither is modelled.</li>
<li><strong>Power handling.</strong> Sensitivity says nothing about how much power the driver takes, nor about power compression: at high power the voice coil heats up, its resistance rises and the level falls short of the calculated value by a few dB.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>JBL Professional, <em>Sound System Design Reference Manual</em>, 1999, ch. 2 (inverse-square relationships, adding power levels in dB; worked examples used in the tests).</li>
<li>L. L. Beranek, T. J. Mellow, <em>Acoustics: Sound Fields and Transducers</em>, Academic Press, 2012, ch. 4 (point sources, radiation into half space).</li>
<li>F. A. Everest, K. C. Pohlmann, <em>Master Handbook of Acoustics</em>, 6th ed., McGraw-Hill, 2015 (inverse-square law, reverberant field and critical distance).</li>
<li>R. H. Small, “Direct-radiator loudspeaker system analysis”, <em>J. Audio Eng. Soc.</em> 20(5), 1972, pp. 383–395 (reference efficiency and sensitivity).</li>
<li>IEC 60268-5:2003, <em>Sound system equipment — Part 5: Loudspeakers</em> (rated impedance, characteristic sensitivity).</li>
</ul>`,
    },
  ],
};
