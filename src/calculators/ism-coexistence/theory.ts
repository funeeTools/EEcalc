import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: '2.4 GHz coexistence — how this calculator works',
    lead:
      'Wi-Fi, Bluetooth Classic, Bluetooth LE and IEEE 802.15.4 (Zigbee, Thread) share the 2400–2483.5 MHz band. This page lays the channel plans of the standards over each other, finds which channels overlap, how wide the gaps are and how far each transmitter’s spectral mask is down inside the others’ channels, and from that lists the 802.15.4 and BLE channels that sit clear of the Wi-Fi networks you choose.',
  },
  sections: [
    {
      title: 'The channel plans',
      html: `<table>
<tr><th>System</th><th>Channels</th><th>Centre frequency</th><th>Width used here</th></tr>
<tr><td>Wi-Fi (802.11b/g/n/ax)</td><td>1–13 (14)</td><td>$2407 + 5n$ MHz (channel 14: 2484 MHz)</td><td>22 MHz DSSS; 18 or 38 MHz OFDM (the 0 dBr part of a 20 or 40 MHz channel’s mask)</td></tr>
<tr><td>Bluetooth Classic (BR/EDR)</td><td>0–78</td><td>$2402 + k$ MHz</td><td>1 MHz</td></tr>
<tr><td>Bluetooth LE</td><td>40 RF channels, index 0–39</td><td>2402–2480 MHz, 2 MHz apart; 37 = 2402, 38 = 2426, 39 = 2480 MHz</td><td>2 MHz</td></tr>
<tr><td>IEEE 802.15.4 (O-QPSK)</td><td>11–26</td><td>$2405 + 5(k - 11)$ MHz</td><td>2 MHz</td></tr>
</table>
<p>Wi-Fi channels are only 5 MHz apart but each network is 20–22 MHz wide, so only three (1, 6, 11, or 1, 7, 13 where 13 is allowed) fit side by side. A 40 MHz network uses its primary channel plus a second 20 MHz four channels above or below it, centred 10 MHz from the primary. The BLE channel indices are not in frequency order: the three advertising channels are placed at the two band edges and at 2426 MHz, in the gap between Wi-Fi channels 1 and 6 of the common plan.</p>`,
    },
    {
      title: 'Overlap, gap and mask level',
      html: `<p>Each transmission is treated as occupying a band of width $w$ around its centre. Two transmissions overlap when their bands touch,</p>
$$g = |f_A - f_B| - \\frac{w_A + w_B}{2} < 0,$$
<p>and $g$ is the gap between them otherwise. Outside its occupied band a transmitter is limited by its standard’s spectral mask. The page reads the mask of each transmitter at the point of the other channel nearest to it, which is the worst level that leaks into that channel, relative to the transmitter’s own in-band level (dBr). A channel counts as <em>clear</em> when every other chosen transmitter’s mask is at least $A_{min}$ down there, <em>near</em> when nothing overlaps but some mask is higher, and <em>overlap</em> otherwise.</p>
<p>The masks used are the limits of the standards: 802.11b DSSS −30 dBr from 11 to 22 MHz and −50 dBr beyond; OFDM 20 MHz 0 dBr to ±9 MHz, −20 dBr at ±11, −28 dBr at ±20 and, at ±30 MHz, −40 dBr for 802.11g or −45 dBr for 802.11n/ax (40 MHz: ±19, ±21, ±40, ±60 MHz down to −45 dBr); 802.15.4 −20 dB beyond ±3.5 MHz; Bluetooth −20 dBm two channels away and −30 dBm (LE) or −40 dBm (Classic) further out, shown here relative to a 0 dBm transmitter. Real radios are usually 10–20 dB better than their mask far from the carrier, so these are worst cases.</p>`,
    },
    {
      title: 'Choosing channels',
      html: `<ul>
<li><strong>Wi-Fi:</strong> keep to 1, 6 and 11. Partly overlapping networks (1 and 3) are worse than two networks on the same channel: on the same channel the networks hear each other and take turns; partly overlapped they only see each other as noise.</li>
<li><strong>802.15.4 (Zigbee, Thread):</strong> with Wi-Fi on 1/6/11, channels 15, 20, 25 and 26 fall in the gaps (2425, 2450, 2475, 2480 MHz). Channel 26 is the furthest from Wi-Fi 11 but close to the band edge, where radios often reduce power. Channel 15 (2425 MHz) sits on BLE advertising channel 38 (2426 MHz), so with BLE nearby prefer 20 or 25.</li>
<li><strong>BLE:</strong> advertising on 37 and 39 is at the band edges; 38 (2426 MHz) is in the 1–6 gap and is covered by any Wi-Fi network on channels 2–5 or by a 40 MHz network that spans it (40− on channels 5–8). Data channels hop over 37 channels and use a channel map to leave out the busy ones.</li>
<li><strong>Bluetooth Classic:</strong> 79 channels of 1 MHz; three 20 MHz Wi-Fi networks cover 57 of them. Adaptive frequency hopping (AFH) removes the busy channels from the hop set.</li>
</ul>`,
    },
    {
      title: 'Hop-collision estimate',
      html: `<p>For a hopping system that has not (yet) excluded the busy channels, the chance that a hop lands on a channel where a Wi-Fi network is transmitting is estimated as</p>
$$P_{hit} = \\frac{1}{N}\\sum_{k=1}^{N}\\left[1 - (1 - a)^{m_k}\\right],$$
<p>with $N$ the hop channels (37 BLE data, 79 Classic), $m_k$ the number of Wi-Fi networks covering channel $k$, and $a$ the airtime of each network, taken as independent. It ignores packet lengths and timing, listen-before-talk, power levels and capture, so it is a first look at how often a hop starts inside busy Wi-Fi, not a packet error rate.</p>`,
    },
    {
      title: 'What the page does not cover',
      html: `<p>Power levels, distance and receiver selectivity decide whether an overlap actually causes errors; IEEE 802.15.2 gives the analytical models for that. The 5 GHz Wi-Fi bands, where BLE and 802.15.4 do not operate, and the sub-GHz 868/915 MHz plans are not included.</p>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>IEEE Std 802.15.4-2006, <em>Wireless MAC and PHY Specifications for Low-Rate WPANs</em>: §6.1.2 (channel assignments), §6.5.3.1 (2450 MHz transmit PSD mask), Annex E (coexistence: Figure E.1 channel selection, Tables E.1–E.4 transmit masks of 802.11b, 802.15.1, 802.15.3 and 802.15.4).</li>
<li>Bluetooth SIG, <em>Bluetooth Core Specification</em> 5.4: Vol 2 Part A §2 and §3.1.2 (BR/EDR channels and transmit spectrum mask); Vol 6 Part A §2 and §3.2.2 (LE channels and in-band emission); Vol 6 Part B §1.4.1 (LE channel indices).</li>
<li>IEEE Std 802.11-2020, <em>Wireless LAN MAC and PHY Specifications</em>: 2.4 GHz channel numbering, OFDM (clause 17) and HT (clause 19) transmit spectrum masks.</li>
<li>IEEE Std 802.15.2-2003, <em>Coexistence of Wireless Personal Area Networks with Other Wireless Devices Operating in Unlicensed Frequency Bands</em>.</li>
</ul>`,
    },
  ],
};
