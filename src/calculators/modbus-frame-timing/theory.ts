import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Modbus frame timing — how this calculator works',
    lead:
      'On a Modbus serial line a master sends a request, one slave replies, and the line falls silent before the next request. In RTU mode the silence itself marks where frames begin and end. This page works out the character time and silent intervals of the Modbus over Serial Line specification V1.02, the length of a request and its reply for the common function codes, and how long it takes to poll every slave.',
  },
  sections: [
    {
      title: 'Characters and silent intervals',
      html: `<p>RTU sends each byte as an 11-bit character: start, 8 data bits, parity and 1 stop bit, or 2 stop bits when there is no parity. ASCII sends each byte as two hex characters of 10 bits (7 data bits). The character time is</p>
$$T_{char} = \\frac{N_{bits}}{B}$$
<p>In RTU a frame ends after at least 3.5 character times of silence, and a silence of more than 1.5 character times inside a frame makes the receiver discard it:</p>
$$t_{3.5} = 3.5\\,T_{char}, \\qquad t_{1.5} = 1.5\\,T_{char} \\qquad (B \\le 19\\,200\\ \\text{Bd})$$
<p>Above 19 200 Bd the specification recommends fixed values, $t_{1.5} = 750$ µs and $t_{3.5} = 1.750$ ms, to spare the receiver CPU (§2.5.1.1). At 19 200 Bd 8E1, $T_{char} = 572.9$ µs and $t_{3.5} = 2.005$ ms; at 9600 Bd they double. ASCII frames start with a colon and end with CR LF, so they need no silent interval; up to 1 s may pass between characters.</p>`,
    },
    {
      title: 'Frame lengths',
      html: `<p>A request or reply is the slave address, the PDU (function code and data) and the check: 2 CRC bytes in RTU, 1 LRC byte in ASCII. In ASCII every byte becomes two characters, plus the colon and CR LF.</p>
<table class="kv" style="max-width:600px"><tr><th>Function</th><th>Request PDU</th><th>Reply PDU</th><th>Max $N$</th></tr>
<tr><td>01/02 read coils / inputs</td><td>5</td><td>$2 + \\lceil N/8 \\rceil$</td><td>2000</td></tr>
<tr><td>03/04 read registers</td><td>5</td><td>$2 + 2N$</td><td>125</td></tr>
<tr><td>05/06 write single</td><td>5</td><td>5</td><td>1</td></tr>
<tr><td>15 write multiple coils</td><td>$6 + \\lceil N/8 \\rceil$</td><td>5</td><td>1968</td></tr>
<tr><td>16 write multiple registers</td><td>$6 + 2N$</td><td>5</td><td>123</td></tr></table>
$$n_{RTU} = PDU + 3, \\qquad n_{ASCII} = 2\\,(PDU + 2) + 3, \\qquad T_{frame} = n\\,T_{char} + (n - 1)\\,t_{pause}$$
<p>Reading 10 holding registers is an 8-byte request and a 25-byte reply in RTU.</p>`,
    },
    {
      title: 'Transaction and polling cycle',
      html: `<p>One transaction is the request, the slave’s response delay, the reply and the gap before the master’s next request:</p>
$$T_{tx} = T_{request} + t_{resp} + T_{reply} + t_{gap}, \\qquad T_{cycle} = n\\,T_{tx}$$
<p>In RTU both $t_{resp}$ and $t_{gap}$ are at least $t_{3.5}$: the slave only knows the request is complete after 3.5 characters of silence, and a shorter gap before the next request would merge two frames. The page raises shorter values to $t_{3.5}$ and says so. Throughput is the data carried (2 bytes per register, one bit per coil) divided by the transaction time.</p>
<p>Solving for the baud rate finds the lowest rate that meets a polling cycle. Only the frames shrink with the baud rate; the slave’s processing time and the fixed 1.75 ms gaps above 19 200 Bd do not, so beyond some rate a faster line hardly helps (the dashed “frames only” curve on the graph). Because $t_{3.5}$ drops from 2.005 ms to 1.75 ms just above 19 200 Bd, the cycle has a small step there; a target inside the step is met just above 19 200 Bd.</p>`,
    },
    {
      title: 'CRC and LRC',
      html: `<p>RTU frames end with a CRC-16: preset the register to 0xFFFF, XOR each byte into the low byte, and shift right eight times, XOR-ing 0xA001 whenever a 1 falls out (§6.2.2). The CRC is sent low byte first, so a frame with a correct CRC gives a CRC of zero over all its bytes. ASCII frames end with an LRC: the two’s complement of the 8-bit sum of the bytes (§6.2.1), so all bytes including the LRC sum to zero. Type a frame to get the check to append, or a complete frame to verify it. The request 01 03 00 00 00 0A gets CRC bytes C5 CD, or LRC F2 in ASCII.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>USB-to-serial adapters and some firmware leave gaps between characters. At 115 200 Bd anything over 750 µs splits the frame; send each frame from one buffer, or lower the adapter’s latency timer.</li>
<li>Set the master’s response time-out well above the worst-case transaction; the specification mentions 1 s or more at 9600 Bd, and a turnaround delay of 100–200 ms after broadcasts.</li>
<li>Every device must support 9600 and 19 200 Bd and even parity; no parity with 1 stop bit is common but outside the specification.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>Modbus-IDA, <i>MODBUS over Serial Line Specification and Implementation Guide V1.02</i>, 20 Dec 2006: §2.4 (master/slave states, time-outs), §2.5.1 (RTU), §2.5.2 (ASCII), §6.2 (LRC and CRC generation).</li>
<li>Modbus-IDA, <i>MODBUS Application Protocol Specification V1.1b</i> (unchanged in V1.1b3), §4.1 (PDU ≤ 253 bytes) and §6.1–6.6, 6.11, 6.12 (function codes).</li>
<li>CRC-16/MODBUS catalogue entry (width 16, poly 0x8005 reflected, init 0xFFFF): check value 0x4B37 for the ASCII string “123456789”.</li></ul>`,
    },
  ],
};
