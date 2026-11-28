import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Conducted emissions filter — how this calculator works',
    lead:
      'A switching converter pushes noise back into its supply in two ways: the pulsed input current (differential mode, line to line) and the switch-node voltage driving current through stray capacitance to earth (common mode, both lines together). This page estimates both spectra from the converter’s waveforms, measures them as a LISN would, compares them with the CISPR 32, CISPR 11, FCC 15.107 or CISPR 25 limit, and shows the attenuation and the filter parts — a common-mode choke with Y capacitors and an X capacitor with DM inductance — that bring them under the limit with your margin.',
  },
  sections: [
    {
      title: 'Noise spectra',
      html: `<p>A trapezoid of amplitude $X$, period $T = 1/f_{sw}$, duty cycle $D$ and edge time $t_r$ has harmonics at $nf_{sw}$ with one-sided amplitudes</p>
$$c_n = 2XD\\,\\left|\\frac{\\sin n\\pi D}{n\\pi D}\\right|\\left|\\frac{\\sin n\\pi f_{sw}t_r}{n\\pi f_{sw}t_r}\\right|\;\\le\;2XD_e\\min\\!\\Big(1,\\frac{1}{n\\pi D_e}\\Big)\\min\\!\\Big(1,\\frac{1}{n\\pi f_{sw}t_r}\\Big)$$
<p>with $D_e = \\min(D, 1-D)$ (Paul §3.2). The envelope on the right is the default: duty cycle and edges change with line and load, so the exact nulls cannot be relied on. The switch-node voltage ($X = V_{sw}$) drives the common-mode noise. The input current is the same trapezoid ($X = I_{pk}$) for converters that draw current only while the switch is on (buck, flyback, forward). A boost or CCM PFC stage draws a continuous inductor current whose ripple $\\Delta I$ is a triangle, with harmonics</p>
$$c_n = \\frac{\\Delta I\\,|\\sin n\\pi D|}{\\pi^2 n^2 D(1-D)}$$
<p>The EMI receiver reads the rms value of each harmonic, $c_n/\\sqrt2$. For harmonics spaced more than the receiver bandwidth apart (9 kHz below 30 MHz, 120 kHz above), peak, quasi-peak and average detectors read the same. The standards require every detector’s limit to be met, so the lowest one — the average limit — governs, and the page judges and sizes against it. Where the 120 kHz bandwidth holds several harmonics (CISPR 25 above 30 MHz with a slow switcher) they add in one reading; the page warns but does not model it.</p>`,
    },
    {
      title: 'Coupling paths and the LISN',
      html: `<p>The LISN presents 50 Ω (the receiver) in parallel with 50 µH + 5 Ω (CISPR 16 network, used by CISPR 11/32 and FCC) or 5 µH (CISPR 25 artificial network) on each line:</p>
$$Z_{LISN} = 50\\,\\Omega \\parallel (R_N + j\\omega L_N)$$
<p>The coupling capacitor to the receiver is left out: its voltage division is calibrated out with the network’s voltage-division factor, and it changes $|Z|$ by less than 0.1 dB above 150 kHz.</p>
<p><b>Differential mode.</b> The harmonic current $I_n$ is a current source across the input capacitor ($Z_C = ESR + j\\omega ESL + 1/j\\omega C_{in}$). What it does not shunt flows round the loop through both LISNs in series, and each LISN measures half the line-to-line voltage. Without a filter</p>
$$V_{DM} = I_n\\,\\frac{Z_C\\,Z_{LISN}}{Z_C + 2Z_{LISN}} \\approx \\frac{I_n Z_C}{2}$$
<p>so the DM noise is half the input capacitor’s ripple voltage, usually set by its ESR. <b>Common mode.</b> The switch-node harmonic $V_n$ drives current through the parasitic capacitance $C_p$ to earth, returning through both LISNs in parallel:</p>
$$V_{CM} = V_n\\,\\frac{Z_{LISN}/2}{1/(j\\omega C_p) + Z_{LISN}/2}$$
<p>$C_p$ is the capacitance of the switch tab to an earthed heatsink, of a transformer winding to the core or chassis, and so on: $C = \\varepsilon_0\\varepsilon_r A/d$ gives about 20 pF for a TO-220 tab on a 0.25 mm silicone pad.</p>`,
    },
    {
      title: 'The filter',
      html: `<p>From the LISN the filter is: X capacitor $C_X$ across the lines, inductance $L_{DM}$ in each line, the common-mode choke $L_{CM}$, Y capacitors $C_Y$ from each line to earth, then the converter. Each element faces the impedance it works best against: series inductors face the low-impedance input capacitor (DM) or LISN (CM), shunt capacitors face the 100 Ω LISN loop (DM) or the high-impedance $C_p$ source (CM).</p>
<ul>
<li>DM sees $2L_{DM}$ in the loop, $C_X$ on the LISN side and $C_Y/2$ (the two Y capacitors in series) beside $C_{in}$. $L_{DM}$ is usually the CM choke’s leakage inductance, 0.5–2 % of $L_{CM}$, or separate inductors.</li>
<li>CM sees $L_{CM}$ in series and $2C_Y$ to earth. The choke is modelled as $L_{CM} \\parallel C_w \\parallel R_p$: winding capacitance and core loss, so its impedance peaks at about $R_p$ at its self-resonance and falls above. Separate DM inductors would add $L_{DM}/2$ in series; that is left out (conservative).</li>
<li>X and Y capacitors have a series ESL, which sets their impedance above self-resonance.</li>
</ul>
<p>Each network is solved exactly at every harmonic as a two-node ladder; the filtered level is compared with the limit. The Y capacitors pass mains current to earth, which safety standards limit. With both Y capacitors from the live line to earth (open neutral, the worst case)</p>
$$I_{leak} = 2\\pi f_{line}\\,V_{ac}\\,(2C_Y)$$
<p>IEC 60950-1 allows 3.5 mA for Class I equipment, 0.75 mA for hand-held Class I and 0.25 mA for Class II; medical equipment (IEC 60601-1) much less.</p>`,
    },
    {
      title: 'Required attenuation and the corner-frequency rule',
      html: `<p>Without a filter, the attenuation needed at harmonic $n$ is</p>
$$A_n = V_n - (L_n - M)\\quad\\text{dB}$$
<p>with $L_n$ the limit and $M$ the design margin. A two-element LC filter rolls off at 40 dB/decade above its corner, so the corner must sit at or below</p>
$$f_c = \\min_n\; f_n\\,10^{-A_n/40}$$
<p>and $L\\,C = 1/(2\\pi f_c)^2$ (for DM, $2L_{DM}C_X$; for CM, $L_{CM}\\cdot 2C_Y$). The page shows this rule as a starting point; the parts it solves come from the full network, which includes the source and LISN impedances, the filter resonance and the parasitics.</p>`,
    },
    {
      title: 'Solving',
      html: `<p>DM and CM are designed separately, as is usual practice: solving for $L_{DM}$ or $C_X$ targets the DM margin, solving for $L_{CM}$ or $C_Y$ the CM margin. The page scans the part over its whole range and finds the smallest value that meets the margin, refined with Brent’s method, so the margin of the solved filter equals the target. A part of 0 means none is needed. If no value works, the page says what limits it: a choke cannot exceed its core-loss impedance, and capacitors stop helping above their self-resonance. The solved part is also rounded up to the chosen E-series; if rounding moves a resonance onto a harmonic the page warns. With the design margin as the unknown, the page shows the worse of the DM and CM margins of the entered filter.</p>`,
    },
    {
      title: 'Validity and practical notes',
      html: `<ul>
<li>This is a design estimate. The diode bridge of an offline supply conducts only near the mains peak, so real DM noise is pulsed at twice the mains frequency; the page assumes it always conducts (worst case for the average detector).</li>
<li>DM and CM add on each line with unknown phase. The page designs each separately and shows their in-phase sum as a worst case; keep a few dB in hand where both are close to the limit.</li>
<li>Above a few MHz layout dominates: the filter’s input and output wiring couple around it, and the choke’s and capacitors’ real impedance curves differ from any L–C–R model. Use the manufacturers’ curves for the final choice.</li>
<li>Cheap cures at the source: slower switch-node edges (lower $f_2 = 1/\\pi t_r$), a lower-ESR input capacitor, a smaller $C_p$ (thicker insulator, heatsink tied to the primary return instead of earth, shielded transformer), spread-spectrum switching.</li>
<li>For CISPR 25 this page checks only the broadcast bands (LW, MW, SW, TV band I, FM). The standard also limits mobile-service bands (CB 26–28 MHz, VHF 30–54 and 68–87 MHz and others), which are not included: the page lists the harmonics that fall there so you can check them against the table.</li>
<li>A Class II product has no protective earth: its Y capacitor goes from primary to secondary, which this page does not model.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>C. R. Paul, <em>Introduction to Electromagnetic Compatibility</em>, 2nd ed., Wiley, 2006: §3.2 (spectra of trapezoidal waveforms), ch. 6 (conducted emissions, LISN, power-supply filters).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 14 (switching power supplies: DM and CM noise, input filters, heatsink capacitance).</li>
<li>Texas Instruments, AN-2162, <em>Simple success with conducted EMI from DC-DC converters</em> (DM noise from the input capacitor, 40 dB/decade corner rule).</li>
<li>T. Hegarty, <em>A review of EMI standards, part 1 — conducted emissions</em>, Texas Instruments SSZT673.</li>
<li>CISPR 32:2015 Tables A.10/A.11; CISPR 11 Group 1; 47 CFR §15.107; CISPR 25:2016 Table 5 (as reproduced in Rohde &amp; Schwarz application note 1EE29); CISPR 16-1-2 (artificial mains network).</li>
<li>IEC 60950-1:2005 Table 5A (touch current); IEC 60601-1 (medical leakage).</li>
</ul>`,
    },
  ],
};
