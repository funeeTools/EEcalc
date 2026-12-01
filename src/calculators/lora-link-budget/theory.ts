import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'LoRa link budget — how this calculator works',
    lead:
      'LoRa trades data rate for sensitivity: each step up in spreading factor doubles the time a symbol takes and lets the receiver decode a signal 2.5 dB further below the noise. This page turns the LoRa settings (spreading factor, bandwidth, coding rate, packet format) into a bit rate, a time on air and a receiver sensitivity, runs the link budget from the node to the gateway, and gives the fade margin, the maximum range and how many packets per hour the regional duty cycle allows. It can solve for the range that keeps a fade margin, or for the smallest spreading factor that reaches a given distance.',
  },
  sections: [
    {
      title: 'Symbols and bit rate',
      html: `<p>A LoRa symbol is a chirp of $2^{SF}$ chips sent at one chip per second per hertz of bandwidth (SX1276 data sheet §4.1.1.5), so</p>
$$T_s = \\frac{2^{SF}}{BW}, \\qquad R_b = SF\\cdot\\frac{BW}{2^{SF}}\\cdot\\frac{4}{4+CR}$$
<p>Each symbol carries SF bits before coding; the coding rate 4/(4+CR), CR = 1…4 for 4/5…4/8, adds the forward error correction. At SF12, 125 kHz and 4/5 this gives 293 bit/s, the figure in the data sheet’s Table 12.</p>`,
    },
    {
      title: 'Sensitivity',
      html: `<p>The receiver needs the signal a fixed SNR above (for LoRa, below) the noise in the channel bandwidth:</p>
$$P_{min} = -174 + 10\\log_{10} BW + NF + SNR_{SF}\\ \\text{dBm}$$
<p>with $-174$ dBm/Hz the thermal noise $kT_0$ at 290 K. The demodulator SNR limits from the SX1276 data sheet (Table 13) are</p>
<table><tr><th>SF</th><td>7</td><td>8</td><td>9</td><td>10</td><td>11</td><td>12</td></tr><tr><th>SNR (dB)</th><td>−7.5</td><td>−10</td><td>−12.5</td><td>−15</td><td>−17.5</td><td>−20</td></tr></table>
<p>With NF = 6 dB the formula lands 1–2.5 dB more optimistic than the data sheet’s typical sensitivities (−123 dBm at SF7 to −136 dBm at SF12 for 125 kHz), which the Tables tab lists beside it. A gateway with a low-noise front end has a lower NF and gains a few dB.</p>`,
    },
    {
      title: 'Time on air',
      html: `<p>A packet is a preamble, an optional header and the payload (SX1276 data sheet §4.1.1.7):</p>
$$T_{pre} = (n_{pre} + 4.25)\\,T_s$$
$$n_{payload} = 8 + \\max\\!\\left(\\left\\lceil\\frac{8PL - 4SF + 28 + 16\\,CRC - 20\\,IH}{4(SF - 2DE)}\\right\\rceil (CR+4),\\ 0\\right)$$
$$T_{packet} = T_{pre} + n_{payload}\\,T_s$$
<p>PL is the payload in bytes, CRC = 1 with the payload CRC, IH = 1 for an implicit header, and DE = 1 with low-data-rate optimisation. The data sheet mandates DE = 1 when a symbol lasts more than 16 ms (SF11 and SF12 at 125 kHz, SF12 at 250 kHz); it then sends two fewer bits per symbol so slow chirps tolerate crystal drift. For LoRaWAN, PL is the PHY payload: the application data plus 13 bytes of headers and MIC.</p>`,
    },
    {
      title: 'Link budget and range',
      html: `<p>In dB every element adds:</p>
$$P_r = P_t - L_{tx} + G_t - L_{path}(d) - L_x + G_r - L_{rx}, \\qquad M = P_r - P_{min}$$
<p>The path loss is free space, $20\\log_{10}(4\\pi d/\\lambda)$ (ITU-R P.525), for a clear line of sight, or log-distance, free space up to $d_0$ and then $10\\,n$ dB per decade (Rappaport §4.9.1), with n about 2.7–3.5 in suburbs and cities and 4–5 in dense or indoor clutter. Both come from the RF link-budget page; the plane-earth model and the extra loss terms are there too.</p>
<p>The fade margin $M$ is what is left for fading and shadowing; the link-margin page turns it into an outage probability. The <em>maximum range</em> is the distance where $M$ falls to the margin you keep.</p>`,
    },
    {
      title: 'Duty cycle',
      html: `<p>In Europe the 863–870 MHz short-range-device bands limit the fraction of time a device may transmit (ETSI EN 300 220-2 Table B.1): 1 % in 865–868 MHz and in 868.0–868.6 MHz (where the three mandatory LoRaWAN channels sit), 0.1 % in 868.7–869.2 MHz, 10 % at up to 500 mW e.r.p. in 869.4–869.65 MHz, and 1 % in 869.7–870 MHz, each at 25 mW e.r.p. unless stated; 869.7–870 MHz also allows 5 mW e.r.p. with no duty-cycle limit. After a packet of length $T_{packet}$ the node must stay silent for</p>
$$T_{off} = T_{packet}\\left(\\frac{1}{\\delta} - 1\\right), \\qquad N_h = \\left\\lfloor\\frac{\\delta \\cdot 3600\\ \\text{s}}{T_{packet}}\\right\\rfloor$$
<p>so an SF12 packet of 1.5 s allows only 24 packets per hour at 1 %. The standard also allows listen-before-talk with adaptive frequency agility instead of the duty cycle, which this page does not model. In the US the FCC limits the dwell time per channel instead.</p>`,
    },
    {
      title: 'How solving works',
      html: `<p><strong>Fade margin</strong> (analysis) evaluates the chain at the entered distance. <strong>Maximum range</strong> finds the distance at which the margin equals the target with Brent’s method on $\\log d$. <strong>Spreading factor</strong> tries SF7 to SF12 and returns the smallest that keeps the target margin at the entered distance; its margin is then at or above the target, not equal to it, because SF moves in 2.5 dB steps.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Higher SF buys range but costs air time, battery and network capacity: an SF12 packet takes about 24 times as long as SF7. LoRaWAN adaptive data rate picks the lowest SF that keeps a margin of about 10 dB.</li>
<li>Different SFs are nearly orthogonal, so a gateway decodes several at once on one channel, but packets at the same SF collide.</li>
<li>Range figures here use the median path loss. Real links fade by 10–20 dB; keep that as fade margin.</li>
<li>Small node antennas often lose 5–10 dB against a dipole, and a node inside a building or a meter pit loses 10–30 dB more: put these in the antenna gain and extra losses.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>Semtech, <em>SX1276/77/78/79 data sheet</em>, Rev. 4, March 2015: §2.5.5 (sensitivity), §4.1.1.2–4.1.1.7 (Tables 12–15, symbol rate, packet structure, low-data-rate optimisation, time on air).</li>
<li>ETSI EN 300 220-2 V3.2.1 (2018-06), <em>Short Range Devices (SRD) operating in the frequency range 25 MHz to 1 000 MHz; Part 2</em>, Annex B, Table B.1.</li>
<li>ITU-R P.525-4 (2019), <em>Calculation of free-space attenuation</em>.</li>
<li>T. S. Rappaport, <em>Wireless Communications: Principles and Practice</em>, 2nd ed., Prentice Hall, 2002, §4.9.1 (log-distance path loss).</li>
<li>H. T. Friis, “Noise figures of radio receivers,” <em>Proc. IRE</em> 32 (1944) 419–422 (noise figure, $kT_0$).</li>
</ol>`,
    },
  ],
};
