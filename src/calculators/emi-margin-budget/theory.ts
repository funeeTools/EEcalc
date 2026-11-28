import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'EMI margin budget — how this calculator works',
    lead:
      'An emission scan gives receiver readings; a standard gives limits in field strength or terminal voltage at a set distance and detector. This page turns each reading into the limit’s quantity with the chain’s corrections, refers it to the limit distance, compares it with the CISPR 32, CISPR 11, CISPR 25 or FCC Part 15 limit at that frequency, and subtracts the measurement uncertainty and your allowances to show how much design margin is really left.',
  },
  sections: [
    {
      title: 'From reading to field strength',
      html: `<p>The receiver measures the voltage at its input in dBµV (dBm + 107 in a 50 Ω system). For a radiated test the antenna factor converts that to the field at the antenna, and the cable loss and any preamplifier gain between antenna and receiver are taken back out:</p>
$$E\\,[\\text{dBµV/m}] = V_r + AF + CL - G$$
<p>For a conducted test the LISN (artificial mains network) delivers the terminal voltage through its voltage-division factor, usually with a transient limiter or pad in front of the receiver:</p>
$$V\\,[\\text{dBµV}] = V_r + VDF + a + CL - G$$
<p>All terms come from calibration tables at the frequency of the row. When the levels are predictions (a simulation or an estimate), they are already in the limit’s unit and the chain terms are left out.</p>`,
    },
    {
      title: 'Distance',
      html: `<p>In the far field the field strength falls as $1/r$, so a level measured at distance $d$ is referred to the limit’s distance $d_{lim}$ by</p>
$$E(d_{lim}) = E(d) + 20\\log_{10}\\frac{d}{d_{lim}}$$
<p>which is the 20 dB/decade extrapolation FCC §15.31(f)(1) allows. Measuring at 3 m for a 10 m limit therefore costs 10.5 dB. CISPR 32 tables both distances directly (the 3 m column is exactly 10 dB above the 10 m one), so at exactly 3 m or 10 m the page uses CISPR 32’s own column; above 1 GHz CISPR 32 gives only 3 m. FCC gives Class B at 3 m and Class A at 10 m. Closer than about $\\lambda/2\\pi$ (1.6 m at 30 MHz, 0.5 m at 100 MHz) the antenna is in the near field, where the field does not yet fall as $1/r$; the page warns at those rows, because scaling from there can be off by several dB.</p>`,
    },
    {
      title: 'Detectors',
      html: `<p>Limits are written for a detector: quasi-peak (QP) and average (AV) for conducted and below 1 GHz radiated, average and peak above 1 GHz. For any signal the readings are ordered</p>
$$\\text{peak} \\ge \\text{QP} \\ge \\text{average}$$
<p>For steady narrowband signals, such as the harmonics of a clock or a switching converter, the three are equal. For pulsed or broadband noise the QP and average readings can be far below peak. A peak scan compared with a QP or average limit is therefore safe: a peak reading under the limit passes, one above it needs re-measuring with the right detector. Comparing an average reading with a QP limit is not safe, and the page warns. The detector correction lets you apply a peak-to-QP difference you have measured for the signal; leave it at 0 otherwise.</p>`,
    },
    {
      title: 'Margin, uncertainty and allowances',
      html: `<p>The margin at each frequency is</p>
$$M = L_{lim} - (\\text{level} + \\Delta_{det} + \\Delta_{dist})$$
<p>CISPR 16-4-2 says how a test lab uses its measurement uncertainty: if the lab’s expanded uncertainty is no larger than the standard’s $U_{cispr}$, compliance is judged on the measured value. A pre-compliance setup is not that lab, and the product you test is not every product you will build, so a design budget subtracts guard bands:</p>
$$M_{left} = M - U - \\sum A_i \;\\ge\; M_t$$
<p>where $U$ is the uncertainty of your setup, $A_i$ are allowances (unit-to-unit spread, cable layout, correlation between your site and the lab, temperature and ageing) and $M_t$ is the design target. The highest reading that still meets the target is $V_r + M_{left} - M_t$. Rows over the limit are red, rows under the limit but short of the target yellow.</p>`,
    },
    {
      title: 'Limits used',
      html: `<ul>
<li><b>Conducted, mains port</b> (50 µH LISN): CISPR 32 Class B = CISPR 11 Group 1 Class B = FCC 15.107 Class B: QP 66→56 dBµV (falling with log f) from 150 to 500 kHz, 56 dBµV to 5 MHz, 60 dBµV to 30 MHz; average 10 dB lower. Class A (CISPR 11 rated ≤ 20 kVA): QP 79 / 73 dBµV, average 66 / 60 dBµV, step at 500 kHz.</li>
<li><b>Conducted, CISPR 25 voltage method</b> (5 µH artificial network, AN): broadcast bands LW 0.15–0.30, MW 0.53–1.8, SW 5.9–6.2, TV band I 41–88 and FM 76–108 MHz, classes 1–5, peak/QP/average. Outside these bands there is no limit. The mobile-service bands of the same table (CB 26–28 MHz, VHF 30–54 and 68–87 MHz and others) are not included: rows there are flagged so you can check them against the standard.</li>
<li><b>Radiated</b>: CISPR 32 Class B 30 / 37 dBµV/m at 10 m (step at 230 MHz), 40 / 47 at 3 m; Class A 10 dB higher; above 1 GHz at 3 m, average 50 / 54 (Class B) and 56 / 60 (Class A) dBµV/m with a step at 3 GHz, peak 20 dB higher. These are the OATS/semi-anechoic-chamber limits; CISPR 32’s fully-anechoic-room (FAR) rows are not included. FCC 15.109 Class B at 3 m: 100, 150, 200, 500 µV/m (steps at 88, 216, 960 MHz); Class A at 10 m: 90, 150, 210, 300 µV/m; above 1 GHz the same values as average limits with a peak limit 20 dB higher (§15.35).</li>
<li>At a step between two ranges the lower limit applies.</li>
</ul>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>A pre-compliance scan with a peak detector, a 3–6 dB guard band and a few dB of target margin catches most problems before the lab visit; the lab’s QP and average measurements are usually lower than the peak scan for noise, equal for clean harmonics.</li>
<li>Radiated readings depend on antenna height and polarisation and on how the cables are dressed: record the worst of each and keep a cable-layout allowance.</li>
<li>When the budget fails at one harmonic, the conducted emissions filter and radiated emission estimate pages show what to change at the source.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>CISPR 16-2-1 (conducted) and 16-2-3 (radiated) measurement methods; CISPR 16-4-2, <em>Measurement instrumentation uncertainty</em>.</li>
<li>CISPR 32:2015, Tables A.4, A.5 (radiated) and A.10, A.11 (AC mains conducted); CISPR 11, Group 1 mains limits; CISPR 25:2016, Table 5 (voltage method), as reproduced in Rohde &amp; Schwarz application note 1EE29.</li>
<li>47 CFR §15.107, §15.109, §15.35 and §15.31(f).</li>
<li>H. W. Ott, <em>Electromagnetic Compatibility Engineering</em>, Wiley, 2009, ch. 18 (pre-compliance EMC measurements).</li>
<li>T. Hegarty, <em>A review of EMI standards</em>, parts 1 and 2, Texas Instruments SSZT673 / SSZT671.</li>
</ul>`,
    },
  ],
};
