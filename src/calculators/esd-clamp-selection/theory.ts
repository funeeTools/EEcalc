import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Choosing an ESD protection approach — how this calculator works',
    lead:
      'This page compares up to four ways of protecting one interface against IEC 61000-4-2 discharges — a TVS diode, a polymer or varistor suppressor, or a steering-diode array to the supply rail with a supply clamp — on what each lets through to the IC, what capacitance it adds against the signal’s budget, its standoff, leakage and rating. It also works out how a series resistor between the clamp and the IC shares the ESD current with the IC’s own pin protection. For one TVS analysed in depth (waveform, stub inductance, 8/20 µs surge) use the ESD TVS diode page.',
  },
  sections: [
    {
      title: 'Three approaches',
      html: `<ul>
<li><b>TVS diode</b> (silicon avalanche or snapback) from line to ground: conducts above $V_{BR}$ and clamps along its TLP slope, $V = V_{BR} + R_{dyn}I$. Low clamp voltages (10–20 V at 8 kV), capacitance from 0.3 pF (low-cap arrays) to tens of pF.</li>
<li><b>Polymer or varistor</b> (voltage-variable material): polymers have almost no capacitance (≈ 0.05 pF) and no leakage worth mentioning, but trigger at hundreds of volts and clamp high (the Littelfuse PGB1010603 quotes 150 V typical). The page judges a polymer at that clamp voltage and flags that its first-nanosecond overshoot sends several times more current into the IC; multilayer varistors are cheap and robust but have large capacitance (hundreds of pF at low voltages). The page uses the clamp voltage the datasheet gives; with one point it is taken as constant ($R = 0$).</li>
<li><b>Steering array</b>: two small diodes per line steer the strike to ground or up to the supply rail, where one central clamp absorbs it. Capacitance is low (TI TPD2E001: 1.5 pF), but the clamp voltage is the rail plus the diode and supply-clamp drops; the TPD2E001 quotes at most $V_{CC}$ + 60 V at 24 A (8 kV contact). The page draws a straight line from the diode’s turn-on into the rail ($V_{CC}$ + 0.95 V, its maximum $V_F$) through that contact point, $R \\approx 2.46$ Ω; the datasheet’s 45 A point belongs to the 15 kV air test and is not mixed in. The signal must stay within the rails ($V_{DD}$ + 0.3 V).</li>
</ul>`,
    },
    {
      title: 'Sharing the current with the IC',
      html: `<p>The ESD gun drives its current through 330 Ω, far more than any clamp, so the line behaves as a current source $I$. The external clamp and the IC’s pin protection, behind a series resistor $R_s$, are in parallel:</p>
$$I = \\underbrace{\\frac{V - V_0}{R_{dyn}}}_{\\text{clamp},\\ V > V_0} + \\underbrace{\\frac{V - V_{int}}{R_s + R_{int}}}_{\\text{IC},\\ V > V_{int}}$$
<p>solved piecewise for the line voltage $V$. Because the IC’s own clamp usually turns on first (a few volts above its rail), it takes the whole current until the line reaches $V_0$; after that the current divides in inverse proportion to the resistances. This is the “system-efficient ESD design” view: the series resistor is what makes the external clamp take the strike. The page evaluates it at the first peak (3.75 A/kV) and at 30 ns (2 A/kV) of the IEC waveform.</p>
<p>How much the IC can take is rarely published. As an indicative guide the page uses its HBM rating: the HBM network is 100 pF and 1500 Ω, so a 2 kV pin has seen about $2000/1500 = 1.33$ A. HBM robustness does not predict IEC robustness (Industry Council on ESD Target Levels, White Paper 3) — the IEC pulse has a much faster first peak and a 30–60 ns hump carrying 2 A/kV — so the IC current is checked at both instants and flagged as a warning, never as a hard fail. IEC or TLP failure data from the IC maker is better. The IC clamp onset and resistance are rarely published: about $V_{DD}$ + 0.7 V and an ohm or two is a common order of magnitude.</p>`,
    },
    {
      title: 'Capacitance budget',
      html: `<p>A clamp is a shunt capacitance on the line. In the middle of a matched line it sees $Z_0/2$, so</p>
$$|S_{21}| = \\frac{1}{|1 + j\\omega CZ_0/2|},\\qquad t_{r,C} = 2.2\\,\\frac{Z_0}{2}\\,C$$
<p>The page turns either an allowed insertion loss at the Nyquist frequency $f_N$ (half the bit rate) or an allowed rise-time increase into a capacitance limit:</p>
$$C_{max} = \\frac{2\\sqrt{10^{IL/10} - 1}}{2\\pi f_N Z_0}\\qquad\\text{or}\\qquad C_{max} = \\frac{t_r\\sqrt{(1+p)^2 - 1}}{1.1\\,Z_0}$$
<p>(the rise times add in quadrature). For a pair use the impedance of each line to ground, half the differential value: 45 Ω for USB, 50 Ω for HDMI, 60 Ω for CAN. With 0.5 dB at Nyquist the budget is about 10 pF for USB 2.0 High Speed and 1 pF for 5 Gb/s.</p>`,
    },
    {
      title: 'Other checks',
      html: `<ul>
<li><b>Standoff:</b> the clamp must not conduct at the line’s highest working voltage (including faults it must ride through, such as a 24 V short on a CAN bus).</li>
<li><b>Leakage:</b> matters on high-impedance inputs and battery-powered lines; leave the budget blank to skip it.</li>
<li><b>IEC rating:</b> the part’s own contact or air rating (whichever the test is) must cover the test level.</li>
</ul>
<p>Rows in the table are green when every check passes, yellow when the IC current exceeds the HBM guide (or for a polymer, whose first-nanosecond trigger peak is not modelled), red when a hard check fails (capacitance, standoff, leakage, rating).</p>`,
    },
    {
      title: 'Solving',
      html: `<p>The current into the IC falls steadily as $R_s$ grows, so the <b>series resistor</b> for a target IC current is found with Brent’s method for the analysed candidate, and the next E24 value up is shown. If the clamp already keeps the IC below the target, no resistor is needed and $R_s = 0$. <b>Current into the IC</b> is the analysis.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>A series resistor costs edge rate: with a few pF of IC input capacitance, 20 Ω adds tens of picoseconds — fine for GPIO, not for multi-gigabit lines, which need a clamp that protects on its own (low $V_{BR}$, low $R_{dyn}$, under a picofarad).</li>
<li>Place the clamp at the connector and the resistor next to it, so the strike never reaches the board’s interior; keep the clamp’s ground via short (see the ESD TVS page for the stub-inductance spike).</li>
<li>Polymer suppressors suit RF and very fast lines that tolerate a high clamp voltage (the IC’s own protection takes the rest); varistors suit power and low-speed lines.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEC 61000-4-2:2008 (Ed. 2.0), Table 3 and Figure 2 (contact-discharge current).</li>
<li>ANSI/ESDA/JEDEC JS-001, <em>Human Body Model (HBM) — component level</em> (100 pF / 1500 Ω network).</li>
<li>Industry Council on ESD Target Levels, White Paper 3: <em>System Level ESD</em> (component HBM levels do not predict system-level robustness).</li>
<li>Texas Instruments: TPD4E05U06, TPD1E10B06, ESD2CANFD24-Q1 and TPD2E001 datasheets; SLVA680, <em>ESD protection layout guide</em> (series resistor and placement).</li>
<li>Littelfuse PGB1010603 PulseGuard suppressor (24 V DC, 150 V clamp typical, 0.06 pF, via distributor parametric data).</li>
<li>H. Johnson, M. Graham, <em>High-Speed Digital Design</em>, Prentice Hall, 1993, ch. 4 (capacitive loading of a line).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, chapter on electrostatic discharge.</li>
</ul>`,
    },
  ],
};
