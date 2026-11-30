import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'SPI timing — how this calculator works',
    lead:
      'SPI has no bus specification of its own: its speed limit comes from the data sheets of the two parts and the board between them. The hard part is the read direction. The master sends SCLK out, the slave answers on MISO, and the answer must be back and stable before the master samples it. This page adds up that loop, checks setup and hold in both directions for the chosen CPOL/CPHA mode, and solves for the highest SCLK or the longest trace. It also gives the frame time and throughput, including daisy chains.',
  },
  sections: [
    {
      title: 'Modes and edges',
      html: `<p>CPOL sets the level SCLK idles at; CPHA chooses which edge samples. With CPHA = 0, data is sampled on the first (leading) edge of each clock and changed on the trailing edge, so the first bit must already be on the line when CS goes active. With CPHA = 1, data changes on the leading edge and is sampled on the trailing edge.</p>
<table class="kv" style="max-width:520px"><tr><th>Mode</th><th>CPOL</th><th>CPHA</th><th>Launch</th><th>Sample</th><th>Launch → sample</th></tr>
<tr><td>0</td><td>0</td><td>0</td><td>falling</td><td>rising</td><td>low phase</td></tr>
<tr><td>1</td><td>0</td><td>1</td><td>rising</td><td>falling</td><td>high phase</td></tr>
<tr><td>2</td><td>1</td><td>0</td><td>rising</td><td>falling</td><td>high phase</td></tr>
<tr><td>3</td><td>1</td><td>1</td><td>falling</td><td>rising</td><td>low phase</td></tr></table>
<p>With a 50 % clock the time from launch to sample is $T/2$ in every mode. With another duty cycle $D$ (high time / period) it is $(1-D)\\,T$ in modes 0 and 3 and $D\\,T$ in modes 1 and 2, so the mode decides which half of the clock carries the data.</p>`,
    },
    {
      title: 'The read loop (MISO)',
      html: `<p>The slave launches a MISO bit when the launching edge reaches its SCLK pin and drives it back to the master. Measured from the launching edge at the master’s clock, the latest arrival is</p>
$$t_{loop,max} = t_{CK} + 2\\,(t_{line} + t_{iso} + t_{RC}) + t_V$$
<p>where $t_{CK}$ is the master’s SCLK output delay (zero when its setup time is referenced to the SCLK pin), $t_{line}$ the one-way trace delay, $t_{iso}$ one isolator channel, $t_{RC} = \\ln 2\\,R_oC_L$ the extra 50 % delay of an RC-loaded edge, and $t_V$ the slave’s output valid time. The master samples $t_s$ after the launching edge: half a period ($kT$, above) with standard sampling, or a full period with delayed capture. Then</p>
$$M_{su} = t_s - t_{loop,max} - t_{su,M}, \\qquad M_h = (T - t_s) + t_{loop,min} - t_{h,M}$$
<p>with $t_{loop,min}$ using the slave’s output hold $t_{OH}$ instead of $t_V$. The next bit is launched one period after this one, which is where $T - t_s$ comes from. With standard sampling the hold margin is large; with delayed capture $T - t_s = 0$, so the old bit is held only for the minimum loop delay, which does not depend on the clock rate. That is the trade: delayed capture doubles the time for the loop but needs a slave with a real output hold time or some trace delay.</p>`,
    },
    {
      title: 'The write path (MOSI) and daisy chains',
      html: `<p>MOSI travels beside SCLK, so their trace, isolator and RC delays cancel. The slave samples on the opposite edge:</p>
$$M_{su,MOSI} = kT - t_{V,MOSI} - t_{su,S}, \\qquad M_{h,MOSI} = (1-k)\\,T + t_{H,MOSI} - t_{h,S}$$
<p>In a daisy chain every device shifts its data out to the next device’s input on the same SCLK. Each hop is a slave-to-slave path with the hop trace: $M_{su,hop} = kT - (t_V + t_{hop} + t_{RC}) - t_{su,S}$, $M_{h,hop} = (1-k)T + t_{OH} + t_{hop} + t_{RC} - t_{h,S}$. SCLK is assumed to reach all devices at the same moment; a long clock line along the chain adds skew that this page does not model.</p>`,
    },
    {
      title: 'Solving for SCLK or trace length',
      html: `<p>Every margin is a straight line in the period $T$, so each check gives a shortest period directly, $T \\ge -M(0)/\\tfrac{dM}{dT}$. The maximum SCLK is the reciprocal of the longest of these periods, also capped by the slave’s data-sheet maximum; the Results tab lists each check’s own limit and names the one that sets it. The trace length solve sets the MISO setup margin to zero at the entered SCLK: $L_{max} = M_{su}(L{=}0)/(2\\,t_{pd})$. NXP AN4375 writes the same budget as $T_{in} = t_{su,M} + \\text{skew} + t_V$ for its full-period eSPI path.</p>`,
    },
    {
      title: 'Frame time and throughput',
      html: `<p>CS goes active $t_{lead}$ before the first edge and returns $t_{lag}$ after the last one. For $B$ bits (all devices of a chain together) CS is active for</p>
$$t_{CS} = t_{lead} + (B-1)\\,T + t_{phase,1} + t_{lag}$$
<p>where $t_{phase,1}$ is the time from the leading to the trailing edge of a clock. Adding the CS idle time gives the frame period; throughput is $B$ divided by it. With a frame-rate target the page gives the longest chain that fits. In modes 0 and 2 the first MISO bit is sampled on the very first edge, so the slave’s CS-to-output time plus the loop must fit in $t_{lead}$.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Data-sheet delays are measured at the pins with a stated load. Only add load capacitance beyond that load, and keep 10–20 % of the period as margin for jitter, duty-cycle distortion and ringing.</li>
<li>Reads, not writes, usually limit SPI flash and ADC links: a 10 ns loop at 50 MHz already uses the whole half period.</li>
<li>Digital isolators add their delay twice to the read loop (SCLK out, MISO back) and quickly dominate. Delayed capture, a slower clock or a source-synchronous return clock are the usual fixes.</li>
<li>Route MOSI, MISO and SCLK together and terminate long lines; reflections are not modelled here.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>Microchip Technology, ATmega8A data sheet, §23.4 “Data Modes”, Table 23-2 (CPOL and CPHA functionality).</li>
<li>Texas Instruments, ADS891xB data sheet SBAS707B, “Timing Considerations”: read-path delay budget within half an SCLK period, delayed capture.</li>
<li>Freescale (NXP) AN4375, <em>QorIQ eSPI Controller Register Setting Considerations and Programming Examples</em>, Rev. 1, §2 eq. 1–6 (P1022 and AT25DF641 example).</li>
<li>Atmel AT25DF641 data sheet AC characteristics (t_V 5 ns, t_OH 2 ns, t_DS 2 ns, t_DH 1 ns, 100 MHz), as tabulated in AN4375 Table 2.</li>
</ul>`,
    },
  ],
};
