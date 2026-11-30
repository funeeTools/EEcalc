import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'CAN bit timing — how this calculator works',
    lead:
      'A CAN controller builds each bit from whole time quanta of its own clock. This page finds the prescaler and segment lengths for a target bit rate and sample point, or analyses the registers you already have. It then checks the two things that make a CAN network work at all: the round trip between the two most distant nodes must end before the sample point, and the clock error between nodes must stay within what resynchronisation can correct. The equations follow the Bosch bit-timing papers and the CAN FD conditions of ISO 11898-1:2015.',
  },
  sections: [
    {
      title: 'The bit and its segments',
      html: `<p>The prescaler divides the CAN clock into time quanta, $t_q = \\mathrm{BRP}/f_{CAN}$. A bit is four segments, each a whole number of $t_q$:</p>
$$t_{bit} = (1 + \\mathrm{Prop\\_Seg} + \\mathrm{Phase\\_Seg1} + \\mathrm{Phase\\_Seg2})\\,t_q, \\qquad f_{bit} = \\frac{f_{CAN}}{\\mathrm{BRP}\\cdot N_{tq}}$$
<p>Edges are expected in the 1 tq synchronisation segment. Most controllers store Prop_Seg + Phase_Seg1 as one value, TSEG1, and Phase_Seg2 as TSEG2, each as its value minus one. The sample point sits at the end of TSEG1:</p>
$$SP = \\frac{1 + \\mathrm{TSEG1}}{1 + \\mathrm{TSEG1} + \\mathrm{TSEG2}}$$
<p>Because the bit is a whole number of $t_q$ and $t_q$ a whole number of clock periods, $f_{CAN}/f_{bit}$ must be an integer product BRP × N. A clock that does not divide gives a bit-rate error, which the page counts against the clock tolerance.</p>
<p>The resynchronisation jump width SJW is how far one resynchronisation may lengthen Phase_Seg1 (late edge) or shorten Phase_Seg2 (early edge). It may not exceed either phase segment. Phase_Seg2 may not be shorter than the controller’s information processing time, at most 2 tq.</p>`,
    },
    {
      title: 'Propagation segment and bus length',
      html: `<p>During arbitration two nodes may drive at once. A node that sent a recessive bit must see the dominant bit of the most distant node before its own sample point, so the delay out and back must fit in Prop_Seg:</p>
$$T_{PROP} = 2\\,(t_{loop} + t_{ext} + L\\,t_{cable}) \\;\\le\\; \\mathrm{Prop\\_Seg}\\cdot t_q$$
<p>$t_{loop}$ is the transceiver’s TXD → bus → RXD delay (up to 255 ns for ISO 11898-2 transceivers), $t_{ext}$ any extra delay in a node such as a digital isolator’s two channels, and $t_{cable}$ about 5 ns/m. The page takes Prop_Seg as the smallest whole number of tq that covers $T_{PROP}$ and calls the rest of TSEG1 Phase_Seg1. Only Phase_Seg1 and Phase_Seg2 are available to absorb clock error. The longest bus for a set of registers lets Prop_Seg grow while Phase_Seg1 stays at least SJW (SJW may not exceed either phase segment) and while the clock-tolerance conditions below, re-evaluated with the shorter Phase_Seg1, still cover the oscillators:</p>
$$L_{max} = \\frac{P_{max}\\,t_q/2 - t_{loop} - t_{ext}}{t_{cable}}, \\qquad P_{max} \\le \\mathrm{TSEG1} - \\mathrm{SJW}$$
<p>The Results tab names which of the two limits it.</p>
<p>A later sample point allows a longer bus, but leaves a shorter Phase_Seg2 and so less clock tolerance. The first graph shows this trade-off for the current prescaler.</p>`,
    },
    {
      title: 'Clock tolerance',
      html: `<p>Each node runs from its own oscillator, $f = (1 \\pm \\Delta f)\\,f_{nom}$. Resynchronisation on recessive-to-dominant edges corrects the phase error that builds up between edges. For classical CAN both conditions must hold (Bosch 1999 §4):</p>
$$\\Delta f \\le \\frac{\\min(PS1, PS2)}{2\\,(13\\,N - PS2)} \\qquad \\Delta f \\le \\frac{SJW}{20\\,N}$$
<p>The first covers the bit after an error flag (13 bits without a resynchronisation), the second the 10 bits between edges that bit stuffing guarantees. Prop_Seg = 1 with PS1 = PS2 = SJW = 4 gives the largest value, 1.58 %. CAN FD adds three conditions (ISO 11898-1:2015, n = nominal, d = data, each segment in its own tq):</p>
$$\\Delta f \\le \\frac{SJW_d}{20\\,N_d}, \\qquad \\Delta f \\le \\frac{\\min(PS1_n, PS2_n)}{2\\left((6N_d - PS2_d)\\frac{BRP_d}{BRP_n} + 7N_n\\right)}, \\qquad \\Delta f \\le \\frac{SJW_d - \\max\\left(0, \\frac{BRP_n}{BRP_d} - 1\\right)}{2\\left((2N_n - PS2_n)\\frac{BRP_n}{BRP_d} + PS2_d + 4N_d\\right)}$$
<p>The page reports the smallest condition as the allowed tolerance and compares it with the oscillator tolerance you enter plus any bit-rate error. Larger SJW values raise the tolerance, which is why the design mode always uses the largest SJW allowed.</p>`,
    },
    {
      title: 'CAN FD data phase and transmitter delay compensation',
      html: `<p>After arbitration only one node transmits, so the data bit has no propagation segment to cover and its sample point can sit near the middle of the stable part of the bit (70–80 % is common). The data bit may be much shorter than the transceiver loop delay. A transmitter checks each of its own bits at the sample point, so once the loop delay exceeds the time to the data sample point, $(1 + \\mathrm{TSEG1}_D)\\,t_{q,D}$, it would read back its own bits too late. Transmitter delay compensation measures the loop delay in each frame and checks the bit at a secondary sample point:</p>
$$t_{SSP} = t_{loop,measured} + \\text{offset}, \\qquad \\text{offset} \\approx (1 + \\mathrm{TSEG1}_D)\\,t_{q,D}$$
<p>The nominal and data phases should use the same prescaler: the phase error left after a resynchronisation is up to one tq, and a nominal tq longer than the data tq carries that error into the short data bits. All nodes should use the same sample points so that the BRS and CRC delimiter bits, which change length at the switch, are the same everywhere.</p>`,
    },
    {
      title: 'How the design mode works',
      html: `<p>With ◎ on the prescaler the page tries every prescaler within the selected register ranges. For each one that gives a whole number of tq per bit (within 1 % when none is exact) it rounds Phase_Seg2 to the target sample point (at least 2 tq), takes Prop_Seg from the round trip, gives SJW its largest allowed value and evaluates the tolerance conditions. For CAN FD it pairs each nominal setting with the best data setting. The settings are ranked: the bus fits, exact bit rate, closest sample point, highest tolerance, equal prescalers, smallest prescaler (Bosch’s and Microchip’s recommendations). The best one is written into the register boxes, and the Tables tab lists the others. With ◎ on the bit rate the page analyses the registers you entered.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Use the highest CAN clock the controller allows and a clock that divides evenly into the bit rate: 16, 20, 40 and 80 MHz suit all the usual rates.</li>
<li>Agree one sample point for the whole network; mixed sample points reduce the margin of every node.</li>
<li>The bus length here is the cable path between the two most distant nodes. Long stubs, connectors, slow edges and ringing add delay and are not modelled; keep margin.</li>
<li>Digital isolators add their delay twice per node (transmit and receive) and twice per round trip; they often limit the bus length more than the cable does.</li>
<li>The register ranges differ between controllers; the CAN 2.0 set is only the minimum the protocol requires. Check the result against your controller’s manual.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>F. Hartwich, A. Bassemir, “The Configuration of the CAN Bit Timing”, Proc. 6th International CAN Conference (iCC), Turin, 1999, Robert Bosch GmbH: segments and ranges (Table 1), propagation segment (Fig. 2), oscillator tolerance conditions (§4), register encoding and information processing time (§5), configuration procedure (§7).</li>
<li>F. Hartwich, “Bit Time Requirements for CAN FD”, Proc. 14th iCC, Paris, 2013: data-phase bit time, equal time quanta, transmitter delay compensation and the secondary sample point.</li>
<li>ISO 11898-1:2015, <em>Road vehicles — Controller area network (CAN) — Part 1: Data link layer and physical signalling</em>: CAN FD bit timing and the five clock-tolerance conditions (used here as reproduced in the Microchip data sheet below).</li>
<li>Microchip Technology, dsPIC33AK256MPS306 Family Data Sheet DS70005629C, §14.6.3 “CAN FD Bit Time Configuration”: sample point, propagation delay (eq. 14-9, 255 ns loop delay, about 5 ns/m), TDC (eq. 14-10), oscillator tolerance (eq. 14-11 to 14-16), register ranges and the 500 kbit/s / 2 Mbit/s example (Tables 14-5 to 14-7).</li>
<li>Robert Bosch GmbH, <em>CAN Specification</em> Version 2.0, 1991, and <em>CAN with Flexible Data-Rate</em> Version 1.0, 2012.</li>
</ul>`,
    },
  ],
};
