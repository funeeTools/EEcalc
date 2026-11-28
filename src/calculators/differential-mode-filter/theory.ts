import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Differential mode filter — how this calculator works',
    lead:
      'A switching converter draws its input current in pulses, and the switching harmonics of that current reach the supply lines as differential-mode noise. This page computes every harmonic exactly, follows it through the converter’s input capacitor, the DM inductance and the X capacitor to the LISN, and compares the result with a CISPR 32 or CISPR 25 conducted limit. It sizes L_DM or C_x for a target margin and checks the Middlebrook stability condition between the filter and the converter’s negative input resistance.',
  },
  sections: [
    {
      title: 'The noise source',
      html: `<p>A buck converter takes current from its input only during the on-time $DT$: pulses of height about $I_{out}$, with the inductor ripple on top and edges of finite rise time. A boost converter takes its inductor current all the time, so only the triangular ripple is noise. Both waveforms are piecewise linear, and the page integrates each straight piece in closed form:</p>
$$c_n = \\frac{2}{T}\\left|\\int_0^T i(t)\\,e^{-jn\\omega t}\\,dt\\right|$$
<p>For an ideal rectangular pulse of height $I$ this gives $c_1 = (2I/\\pi)\\sin(\\pi D)$, the first-harmonic formula of TI AN-2162. Finite edges multiply the high harmonics by $\\operatorname{sinc}(n\\pi t_r/T)$, the trapezoid envelope of Paul’s <em>Introduction to EMC</em>.</p>`,
    },
    {
      title: 'From source to LISN',
      html: `<p>Each harmonic is a current source $I_n$ across the converter’s input capacitor $C_{in}$ (with ESR, and the damping leg if fitted). The filter is a series DM inductance $L_t = L_{DM} + L_{lk}$ (plus the leakage of a common-mode choke) and an X capacitor $C_x$ across the lines on the supply side. The two LISNs are in series round the DM loop. With $Z_B = C_{in}\\|$damping, $Z_f$ the inductance and $Z_A = C_x \\,\\|\\, 2Z_{LISN}$,</p>
$$V_{A} = I_n\\,\\frac{Z_B\\,Z_A}{Z_B + Z_f + Z_A},\\qquad V_{rx} = \\frac{V_A}{2}$$
<p>since the receiver on one line sees half the DM voltage. The level is $20\\log_{10}(V_{rx}/\\sqrt2/1\\,\\mu\\text{V})$ dBµV: receivers are calibrated to the rms value of a sine. A steady harmonic reads the same on the peak, quasi-peak and average detectors, so the average limit is the one that binds.</p>
<p>LISN impedance: the CISPR 16-1-2 network used for CISPR 32 is $50\\,\\Omega \\,\\|\\, (50\\,\\mu\\text{H} + 5\\,\\Omega)$, about 33 Ω at 150 kHz and 50 Ω above 1 MHz. The CISPR 25 network is $50\\,\\Omega \\,\\|\\, 5\\,\\mu\\text{H}$, only about 5 Ω at 150 kHz. “Unfiltered” means the converter with only its own $C_{in}$. The required attenuation is the largest excess of that level over the limit.</p>`,
    },
    {
      title: 'Limits',
      html: `<p>CISPR 32 (the same as CISPR 22) mains port, 150 kHz–30 MHz. Class B: QP 66→56 dBµV and AV 56→46 dBµV falling linearly with log f from 0.15 to 0.5 MHz, then 56/46 to 5 MHz and 60/50 to 30 MHz. Class A: QP 79/73 and AV 66/60 dBµV, changing at 0.5 MHz. CISPR 25 voltage method, Class 5 (PK/QP/AV): LW 0.15–0.30 MHz 70/57/50, MW 0.53–1.8 MHz 54/41/34, SW 5.9–6.2 MHz 53/40/33, CB 26–28 MHz 44/31/24 dBµV. Each lower class adds 10 dB in LW, 8 dB in MW and 6 dB in SW and CB. CISPR 25 limits only these bands, so harmonics between them are not judged. Bands above 30 MHz are not checked here.</p>`,
    },
    {
      title: 'Stability (Middlebrook)',
      html: `<p>A regulated converter draws constant power, so at low frequency its input behaves like a negative resistance</p>
$$R_N = -\\frac{V_{in}^2}{P_{in}}$$
<p>Middlebrook’s condition: the filter’s output impedance seen by the converter, $Z_o = Z_f \\,\\|\\, Z_B$ with the supply side shorted (the worst case), must stay well below $|R_N|$ at all frequencies. The page reports $20\\log_{10}(|R_N|/\\|Z_o\\|_{max})$ and asks for at least 6 dB. An undamped $L_t$–$C_{in}$ pair peaks at about $Q\\cdot R_0$ with $R_0 = \\sqrt{L_t/C_{in}}$, which is easily above $|R_N|$ at high power and low input voltage. A damping leg $R_d + C_d$ across $C_{in}$ (Erickson & Maksimović §10.4.1) brings the peak down to</p>
$$\\|Z_o\\|_{mm} = R_0\\frac{\\sqrt{2(2+n)}}{n},\\quad n = C_d/C_{in},\\qquad R_{d,opt} = R_0\\sqrt{\\frac{(2+n)(4+3n)}{2n^2(4+n)}}$$
<p>Inverting the first expression gives the $C_d$ needed for $\\|Z_o\\| \\le |R_N|/2$, shown when the margin is short. TI AN-2162 suggests $C_d \\ge 4C_{in}$ with ESR near $R_0$, which is close to this optimum.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>Click ◎ on $L_{DM}$ or $C_x$. The page evaluates the margin at every in-band harmonic, takes the worst, and finds the smallest value for which that worst margin equals the target, on the branch where more inductance or capacitance helps. The harmonic currents do not depend on the filter, so they are computed once. If the filter already meets the target without the part, or cannot reach it at any value (ESL, winding capacitance), the page says so and gives the best margin it found.</p>
<p>The TI AN-2162 hand estimate is shown for comparison. It takes the first-harmonic ripple across $C_{in}$ as a peak value against the limit, with no LISN division and no rms conversion, so it reads about 9 dB above the exact receiver level. Its $C_x$ rule (filter resonance a decade below $f_{sw}$) is shown too.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Use the lowest input voltage and the highest load: the input current, and $|R_N|$, are worst there. For a buck the noise is largest near $D = 0.5$.</li>
<li>Ceramic $C_{in}$ and $C_x$ lose capacitance at DC bias. Enter the derated values.</li>
<li>Above about 5 MHz, layout, the X capacitor’s ESL and common-mode noise dominate. This page models only the DM path.</li>
<li>The inductor must not saturate at the peak input current. A CMC’s leakage inductance carries the full DM current through a core meant for common mode, so check its rating.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Texas Instruments, AN-2162 “Simple Success With Conducted EMI From DC-DC Converters,” SNVA489C, 2013 (eq. 3 first harmonic, eq. 4–6 filter and damping, examples 1–2).</li>
<li>R. W. Erickson, D. Maksimović, <em>Fundamentals of Power Electronics</em>, 2nd ed., Kluwer, 2001, ch. 10 (negative input resistance, Middlebrook criterion, R–C damping §10.4.1).</li>
<li>R. D. Middlebrook, “Input filter considerations in design and application of switching regulators,” IEEE IAS Annual Meeting, 1976.</li>
<li>C. R. Paul, <em>Introduction to Electromagnetic Compatibility</em>, 2nd ed., Wiley, 2006, ch. 3 (trapezoid spectra) and ch. 6 (conducted emissions, power-supply filters).</li>
<li>CISPR 32:2015 (and CISPR 22) mains-port conducted limits, Class A and B; CISPR 25:2016/2021 voltage-method limits (Class 5 values cross-checked against a published reproduction); CISPR 16-1-2 artificial mains network.</li>
</ul>`,
    },
  ],
};
