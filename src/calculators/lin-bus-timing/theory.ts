import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'LIN bus timing — how this calculator works',
    lead:
      'LIN is a single-wire, master-scheduled UART bus for car body electronics. This page applies the timing and physical-layer rules of the LIN 2.2A specification (carried into ISO 17987): how long a frame takes, how long it may take, how long its schedule slot must be, whether the node clocks are good enough, and whether the bus wiring keeps its RC time constant inside the limits.',
  },
  sections: [
    {
      title: 'Frame time',
      html: `<p>A frame is a header sent by the master and a response sent by one node. The header is a break of at least 13 dominant bits, a delimiter of at least 1 recessive bit, the sync byte 0x55 and the protected identifier; the response is $N$ data bytes and a checksum. Each byte field is a UART character of 10 bits (start, 8 data, stop). With no space between bytes (LIN 2.2A eq. 3–5):</p>
$$T_{Header,Nom} = 34\\,T_{bit}, \\qquad T_{Response,Nom} = 10\\,(N+1)\\,T_{bit}, \\qquad T_{Frame,Nom} = T_{Header,Nom} + T_{Response,Nom}$$
<p>Nodes may leave gaps between bytes and before the response. The specification allows 40 % on top of each part (eq. 6–8). The maxima are based on the nominal bit time, so the nodes’ bit-rate tolerances are included in them (§2.3.2: a master 0.5 % slower than nominal must still finish its header within $1.4\\,T_{Header,Nom}$):</p>
$$T_{Frame,Max} = 1.4\\,T_{Header,Nom} + 1.4\\,T_{Response,Nom}$$
<p>At 19.2 kbit/s with 8 data bytes: $T_{bit} = 52.08$ µs, $T_{Frame,Nom} = 124$ bits $= 6.458$ ms and $T_{Frame,Max} = 9.042$ ms.</p>`,
    },
    {
      title: 'Schedule slot',
      html: `<p>The master sends headers from a schedule table. Each entry gets a slot that is a whole number of time-base ticks (usually 5 or 10 ms), and the slot must hold the master’s jitter and the longest allowed frame (eq. 9–10):</p>
$$T_{Frame\\_Slot} = n\\,T_{base} > \\text{jitter} + T_{Frame,Max}$$
<p>The page solves this equation, at equality, for any of its three quantities: the shortest slot for a bit rate, the lowest bit rate for a slot (never below LIN’s 1 kbit/s: when even that fits, the page says so and shows 1 kbit/s), or the jitter a slot allows. It also reports the shortest whole number of ticks. A slave must accept a frame up to the next break even if it is longer than $T_{Frame,Max}$; only tools check the maximum.</p>`,
    },
    {
      title: 'Clock tolerance',
      html: `<table class="kv" style="max-width:600px"><tr><th>Parameter</th><th>Limit</th><th>Meaning</th></tr>
<tr><td>$F_{TOL\\_RES\\_MASTER}$</td><td>&lt; ±0.5 %</td><td>master bit rate vs nominal</td></tr>
<tr><td>$F_{TOL\\_RES\\_SLAVE}$</td><td>&lt; ±1.5 %</td><td>slave that does not synchronise</td></tr>
<tr><td>$F_{TOL\\_UNSYNC}$</td><td>&lt; ±14 %</td><td>synchronising slave before the sync byte</td></tr>
<tr><td>$F_{TOL\\_SYNC}$</td><td>&lt; ±2 %</td><td>synchronising slave vs master, after the sync byte</td></tr>
<tr><td>$F_{TOL\\_SL\\_to\\_SL}$</td><td>&lt; 2 %</td><td>between two slaves, for data one slave sends to another</td></tr></table>
<p>A slave detects the break after 11 of its own bit times of dominant level (§2.3.1.1). The master’s break lasts at least 13 bits and the longest dominant run inside a byte is 9 bits (start bit plus eight zeros), so, with the deviations taken as frequency ratios $F/F_{nom} - 1$ as in Table 6.1, a slave clock deviation $x$ with $\\tfrac{11}{13}(1+m) - 1 \\le x < \\tfrac{11}{9}(1-m) - 1$, about −15.0 % … +21.6 % for a master deviation $m$ of 0.5 %, still finds the break and nothing else (exact, not linearised). The ±14 % limit keeps a margin inside that window.</p>
<p>Within a byte the receiver samples each bit between $7/16$ and $10/16 - t_{BFS}$ of a bit after the start edge (Table 6.4); with a 16× UART that is the majority vote of samples 8–10. The page uses the same receiver model as the UART baud-rate calculator to show the window (−4.6 … +4.6 % for a byte field), which the 2 % rules leave well inside.</p>`,
    },
    {
      title: 'Bus wiring',
      html: `<p>The bus is pulled up by the master’s 1 kΩ and each slave’s 30 kΩ (each in series with a diode) and loaded by the node capacitances and the wire. Its rising edge follows the RC time constant (eq. 13–15):</p>
$$C_{BUS} = C_{MASTER} + n\\,C_{SLAVE} + C'_{LINE}\\,LEN_{BUS}, \\qquad R_{BUS} = R_{master} \\parallel R_{slave,1} \\parallel \\dots \\parallel R_{slave,n}, \\qquad \\tau = C_{BUS}\\,R_{BUS}$$
<p>Table 6.11 limits: $LEN_{BUS} \\le 40$ m, $C_{BUS}$ 1…10 nF, $\\tau$ 1…5 µs, $C_{MASTER}$ 220 pF, $C_{SLAVE}$ 220 pF (250 max), $C'_{LINE}$ 100 pF/m (150 max); at most 16 nodes. The page reports the longest bus and the most slaves that keep $\\tau \\le 5$ µs and $C_{BUS} \\le 10$ nF. A τ below 1 µs is also flagged: the transceivers’ slope control is specified with at least 1 nF on the bus, which is why masters often add a 1–2.2 nF capacitor.</p>`,
    },
    {
      title: 'Identifier and checksum',
      html: `<p>The protected identifier adds two parity bits to the 6-bit identifier: $P_0 = ID_0 \\oplus ID_1 \\oplus ID_2 \\oplus ID_4$ and $P_1 = \\lnot(ID_1 \\oplus ID_3 \\oplus ID_4 \\oplus ID_5)$. The checksum is the inverted 8-bit sum with carry wrap-around over the data bytes (classic) or over the PID and the data (enhanced, LIN 2.x). Identifiers 60 and 61 always use the classic checksum. The specification’s example, data 4A 55 93 E5, gives 0xE6.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>Plan the schedule with $T_{Frame,Max}$, not the nominal time: a slave that responds late but within 1.4× is still compliant.</li>
<li>At 20 kbit/s the transceivers’ duty-cycle limits (D1/D2) are specified for bus loads of 1 nF/1 kΩ to 10 nF/500 Ω; 10.4 kbit/s (96 µs bits) relaxes them for lower emissions.</li>
<li>An RC-clocked slave must synchronise on the sync byte. Its bit-time measurement resolution, plus drift until the end of the frame, must stay inside ±2 % of the master.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>LIN Consortium, <i>LIN Specification Package Revision 2.2A</i>, 31 Dec 2010: Protocol §2.3.1 (frame fields, PID, checksum and Table 2.5), §2.3.2 (frame length, eq. 3–8), §2.4.2 (frame slot, eq. 9–10); Physical layer §6.3 (Tables 6.1–6.3), §6.4.3 (Table 6.4), §6.5 (Tables 6.7–6.11, eq. 13–15).</li>
<li>ISO 17987-2/-4:2016, <i>Road vehicles — Local Interconnect Network (LIN)</i>, the standardised form of LIN 2.2A.</li></ul>`,
    },
  ],
};
