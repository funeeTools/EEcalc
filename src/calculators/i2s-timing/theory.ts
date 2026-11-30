import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'I²S timing — how this calculator works',
    lead:
      'I²S carries two audio channels on one data line, with a bit clock (SCK) and a word-select line (WS) that says which channel is being sent. This page works out the clocks for a sample rate and slot layout, the master-clock divider and the sample-rate error it causes, and the setup and hold margins at the receiver from the device data sheets and the board delays. It checks the timing ratios of the NXP I²S bus specification, and can solve for the highest sample rate the parts allow.',
  },
  sections: [
    {
      title: 'Clocks and frame',
      html: `<p>Each channel gets a slot of $N_{slot}$ SCK cycles, and a frame holds one sample of every channel:</p>
$$f_{SCK} = f_s \\cdot N_{slot} \\cdot N_{ch}, \\qquad f_{WS} = f_s$$
<p>Stereo with 32-bit slots gives SCK = 64 f_s, 3.072 MHz at 48 kHz. SCK is normally divided from a master clock by a whole number $n = \\mathrm{round}(f_{MCLK}/f_{SCK})$; when MCLK is not a multiple of SCK the real sample rate is $f_{MCLK}/(n\\,N_{slot}N_{ch})$, and the page shows the error and a table of the standard rates for your MCLK.</p>
<p>Data is two’s complement, MSB first. In the I²S format WS changes one SCK period before the MSB, WS = 0 is the left channel, and a word shorter than the slot is padded with zeros after the LSB. Left-justified places the MSB at the WS edge, right-justified ends the LSB at the next WS edge (the MSB comes $N_{slot} - N_{word}$ cycles after it). TDM puts more slots in one frame behind a frame-sync edge; layouts differ between devices.</p>`,
    },
    {
      title: 'Specification timing',
      html: `<p>The receiver latches SD and WS on the rising (leading) edge of SCK. The transmitter may change data on either edge, so the specification measures its delay $t_{dtr}$ and hold $t_{htr}$ from the rising edge. All limits are fractions of the clock period $T$ (UM11732 Table 3):</p>
<table class="kv" style="max-width:520px"><tr><th>Quantity</th><th>Limit</th></tr>
<tr><td>Clock HIGH and LOW</td><td>≥ 0.35 T</td></tr>
<tr><td>Transmitter delay $t_{dtr}$</td><td>≤ 0.8 T</td></tr>
<tr><td>Transmitter hold $t_{htr}$</td><td>≥ 0</td></tr>
<tr><td>Receiver set-up $t_{sr}$ (what it may need)</td><td>≤ 0.2 T</td></tr>
<tr><td>Receiver hold $t_{hr}$ (what it may need)</td><td>≤ 0</td></tr>
<tr><td>SCK rise time into a target transmitter</td><td>≤ 0.15 T</td></tr></table>
<p>The ratios add up to exactly one period ($0.8T + 0.2T$), so a transmitter and a receiver that just meet the specification work together only when the wiring adds no skew. The specification’s own example (Tables 1–2) runs at 2.5 MHz: T = 400 ns, a transmitter with at most 300 ns delay and at least 100 ns hold, and a receiver needing 60 ns set-up — 300 < 320 ns and 60 < 72 ns.</p>`,
    },
    {
      title: 'Margins with real parts and traces',
      html: `<p>The controller drives SCK to both devices. Let $t_{CK,TX}$ and $t_{CK,RX}$ be the SCK trace delays to the transmitter and receiver and $t_{SD}$ the SD trace. A data sheet that gives the delay from the falling edge is converted with the high time: $t_{dtr} = D\\,T + t_{d,max}$ and $t_{htr} = D\\,T + t_{d,min}$. Then at the receiver</p>
$$M_{su} = T - (t_{CK,TX} - t_{CK,RX} + t_{dtr} + t_{SD}) - t_{su}, \\qquad M_h = t_{CK,TX} - t_{CK,RX} + t_{htr} + t_{SD} - t_h$$
<p>When the transmitter is the controller, $t_{CK,TX} = 0$ and SCK and SD travel together; when the receiver is the controller, $t_{CK,RX} = 0$ and the SCK trace adds to the loop, as in SPI. WS from a separate controller is assumed to follow the same timing as SD (its own output delay is not entered); check the controller’s WS delay against the receiver’s setup and hold. The page also checks the SCK high and low times against what each target device needs and the receiver’s maximum SCK.</p>`,
    },
    {
      title: 'Solving for the sample rate',
      html: `<p>Every check is a straight line in $T$, so each gives a shortest SCK period directly: setup $T(1 - D) \\ge \\ldots$ for falling-edge transmitters, hold $D\\,T \\ge \\ldots$, pulse widths $\\min(D, 1-D)\\,T \\ge t_{pw}$, and the receiver’s maximum SCK. SCK must also be MCLK divided by a whole number, so the page takes the fastest divider the timing allows (1 or an even number, which keeps a 50 % duty cycle): $f_{s,max} = f_{MCLK}/(n\\,N_{slot}N_{ch})$ with $n \\ge f_{MCLK}T_{min}$. When the timing would allow SCK above MCLK, MCLK itself is the limit. The Results tab lists each check’s own limit.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Choose MCLK as a multiple of 48 kHz or 44.1 kHz (12.288 / 24.576 MHz or 11.2896 / 22.5792 MHz). A single MCLK cannot serve both families exactly.</li>
<li>Many codecs need SCK = 64 f_s or another fixed ratio in target mode, and MCLK itself for their converters; check both against the data sheet.</li>
<li>At audio rates the margins are usually large; they shrink with TDM (SCK 12–25 MHz), long SCK runs to a target transmitter, and isolators.</li>
<li>Keep SCK edges clean: the receiver counts edges, so ringing on SCK corrupts every channel at once.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>NXP Semiconductors, UM11732 <em>I²S bus specification</em>, Rev. 3.0, 17 February 2022 (from the Philips specification of February 1986, revised 5 June 1996): §3 serial data and word select, §4 Figures 2–3 and Tables 1–3 timing.</li>
<li>Texas Instruments, PCM1808 data sheet SLES177B: audio data interface timing (slave and master mode), system clock ratios.</li>
<li>Texas Instruments, PCM5242 data sheet SLASE12A, §7.8 Timing Requirements: PCM Audio Data.</li>
<li>Texas Instruments, PCM510xA data sheet SLAS859C, §9.3.2.2 PCM audio data formats (Figures 13–14).</li>
</ul>`,
    },
  ],
};
