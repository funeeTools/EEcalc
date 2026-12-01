import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Bluetooth LE link budget — how this calculator works',
    lead:
      'Bluetooth Low Energy offers four ways to send the same packet: LE 1M and LE 2M send each bit once, at 1 or 2 Mb/s, and LE Coded repeats it 2 or 8 times so the receiver can decode it at a lower power. This page adds up the link from one device to the other, compares the received power with the receiver’s sensitivity on each PHY and gives the fade margin, the maximum range for a margin you want to keep, or the transmit power you need. It also works out how long a packet is on the air.',
  },
  sections: [
    {
      title: 'The four PHYs and their sensitivity',
      html: `<p>All PHYs use GFSK in 2 MHz channels between 2402 and 2480 MHz. LE 1M and LE Coded run at 1 Msym/s, LE 2M at 2 Msym/s. The coded PHY adds a convolutional code and a pattern mapper, so each data bit becomes S symbols: S = 2 gives 500 kb/s and S = 8 gives 125 kb/s (Core Specification v5.4, Vol 6 Part A §1).</p>
<p>The specification sets the <em>minimum</em> sensitivity a qualified receiver must reach (Vol 6 Part A §4.1, Table 4.2), at a bit error ratio of 0.1 % for payloads up to 37 bytes (lower BER for longer payloads, Table 4.1):</p>
<table><tr><th>Receiver</th><th>LE 1M</th><th>LE 2M</th><th>Coded S=2</th><th>Coded S=8</th></tr>
<tr><td>Core Spec minimum</td><td>−70</td><td>−70</td><td>−75</td><td>−82</td></tr>
<tr><td>Nordic nRF52840 (typ.)</td><td>−96</td><td>−92</td><td>−99</td><td>−103</td></tr>
<tr><td>TI CC2652R (typ., BER 10⁻³)</td><td>−97</td><td>−91</td><td>−100</td><td>−105</td></tr></table>
<p>(dBm.) Real chips beat the minimum by 21–27 dB. On these chips the coded PHY gains 3 dB (S=2) and 7–8 dB (S=8) over LE 1M; 7 dB is 2.2 times the range in free space, or 1.7 times indoors with $n = 3$. LE 2M loses 4–6 dB.</p>`,
    },
    {
      title: 'Transmit power',
      html: `<p>At its maximum setting a Bluetooth LE transmitter must deliver between 0.01 mW (−20 dBm) and 100 mW (+20 dBm) (Vol 6 Part A §3). Lower settings are allowed for power control. The power class follows from the power at the maximum setting (Table 3.1): Class 1 more than 10 mW up to 100 mW, Class 1.5 more than 2.5 mW up to 10 mW, Class 2 more than 1 mW up to 2.5 mW, and Class 3 from 0.01 mW to 1 mW (2.5 mW is +3.98 dBm, so a +4 dBm radio is Class 1.5). Most chips stop at +4 to +10 dBm (nRF52840 +8 dBm, CC2652R +5 dBm); +20 dBm needs a power amplifier, and local regulations may allow less.</p>`,
    },
    {
      title: 'Link budget and range',
      html: `<p>In dB every element adds:</p>
$$P_r = P_t + G_t - L_{body} - L_{path}(d) - L_x + G_r, \\qquad M = P_r - P_{min}$$
<p>The path loss is free space, $20\\log_{10}(4\\pi d/\\lambda)$ (ITU-R P.525), for a clear line of sight, or log-distance: free space up to $d_0$ and then $10\\,n$ dB per decade. For indoor links on one floor ITU-R P.1238-9 (Table 2) gives distance power loss coefficients at 2.4 GHz of $N = 28$ in homes and $N = 30$ in offices, i.e. $n = 2.8$ and $3.0$ from $d_0 = 1$ m; walls on the same floor are included on average. Its floor penetration loss at 2.4 GHz (Table 3) is 14 dB in offices and 5–10 dB in houses and apartments: enter it in <em>Walls / floors / other</em>. P.1238 starts from $20\\log_{10} f_{MHz} - 28$ dB at 1 m, 0.45 dB below the exact free-space value this page uses.</p>
<p>Bodies matter at 2.4 GHz: a phone in a hand or a pocket, or a wearable on a wrist, can lose many dB, and the product’s housing adds its own loss. They depend so much on the product that the page asks for them rather than guessing.</p>
<p>The fade margin $M$ is what is left for fading and shadowing; the link-margin page turns it into an outage probability. The <em>maximum range</em> is the distance at which $M$ falls to the margin you keep.</p>`,
    },
    {
      title: 'Packet air time',
      html: `<p>An uncoded packet is a preamble (1 octet on LE 1M, 2 on LE 2M), a 4-octet access address, the PDU and a 3-octet CRC, all at the PHY bit rate (Vol 6 Part B §2.1):</p>
$$T_{1M} = 8\\,(8 + N_{PDU})\\ \\mu s, \\qquad T_{2M} = 4\\,(9 + N_{PDU})\\ \\mu s$$
<p>A coded packet is an 80 µs preamble, then FEC block 1 (access address, coding indicator and TERM1, 37 bits, always at S = 8: 296 µs), then FEC block 2 (PDU, CRC and the 3-bit TERM2) at S µs per bit (Part B §2.2, Table 2.1):</p>
$$T_{coded} = 376 + S\\,(8 N_{PDU} + 27)\\ \\mu s$$
<p>The data PDU is a 2-octet header, the payload (0–251 octets) and, on an encrypted link, a 4-octet MIC (Part B §2.4). These give the specification’s own ranges: 44–2128 µs uncoded and 462–17 040 µs coded.</p>
<p>The <em>throughput ceiling</em> assumes packets back to back: a data packet, the 150 µs inter frame space $T_{IFS}$ (Part B §4.1.1), an empty acknowledgement and another $T_{IFS}$. Real links reach less, because the number of packets per connection event depends on the stacks at both ends and on the connection interval.</p>`,
    },
    {
      title: 'How solving works',
      html: `<p><strong>Fade margin</strong> (analysis) evaluates the chain at the entered distance. <strong>Maximum range</strong> finds the distance at which the margin equals the target with Brent’s method on $\\log d$. <strong>Transmit power</strong> is direct: the margin rises 1 dB per dB of power, so $P_t$ is the target minus the margin at 0 dBm. The Tables tab repeats the budget for every PHY.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The coded PHY buys range with air time: a 27-byte payload takes 0.30 ms on LE 1M and 2.4 ms on S=8, which costs battery and makes collisions with Wi-Fi and other devices more likely.</li>
<li>Indoors the received power swings by 10–20 dB as people move and doors close; keep that as fade margin.</li>
<li>Small chip and PCB antennas often have negative gain, and a nearby body or metal housing detunes them. Measure the total radiated power of the finished product if the range matters.</li>
<li>Advertising packets use the same air-time formulas with their own PDU length.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>Bluetooth SIG, <em>Bluetooth Core Specification</em> v5.4 (2023), Vol 6 Part A §1, §2, §3 (Table 3.1), §4.1 (Tables 4.1, 4.2); Vol 6 Part B §2.1, §2.2 (Table 2.1), §2.4, §4.1.1.</li>
<li>Nordic Semiconductor, <em>nRF52840 Product Brief</em>, version 2.0.</li>
<li>Texas Instruments, <em>CC2652R SimpleLink Multiprotocol 2.4 GHz Wireless MCU</em>, SWRS207J (rev. November 2023), §8.10–8.11.</li>
<li>ITU-R P.1238-9 (2017), <em>Propagation data and prediction methods for the planning of indoor radiocommunication systems</em>, §3.1, Tables 2 and 3.</li>
<li>ITU-R P.525-4 (2019), <em>Calculation of free-space attenuation</em>.</li>
</ol>`,
    },
  ],
};
