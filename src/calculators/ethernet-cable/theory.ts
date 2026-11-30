import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Ethernet cable — how this calculator works',
    lead:
      'A twisted-pair Ethernet channel has to meet two budgets at once: the data budget (insertion loss, delay and skew that the PHY can tolerate) and, with Power over Ethernet, the power budget (how much of the PSE’s output survives the cable resistance). This page evaluates both from the IEEE 802.3 link-segment equations and the PoE power levels, and solves for the longest cable that meets them.',
  },
  sections: [
    {
      title: 'Insertion loss',
      html: `<p>Cable attenuation grows with the square root of frequency (skin effect), with a small linear term (dielectric loss) and a $1/\\sqrt f$ term at low frequency. The standards write the channel limit as the cable’s loss per 100 m scaled by length, plus a fixed loss for each mated connector pair ($f$ in MHz):</p>
$$IL_{5e} = \\left(\\frac{L}{100} + 0.02\\right)\\left(1.967\\sqrt f + 0.023f + \\frac{0.05}{\\sqrt f}\\right) + n\\cdot 0.04\\sqrt f$$
$$IL_{6} = \\frac{L}{100}\\cdot 1.05\\left(1.82\\sqrt f + 0.0169f + \\frac{0.25}{\\sqrt f}\\right) + n\\cdot 0.02\\sqrt f$$
<p>The first is the TIA-568-C.2 Category 5e channel used for 1000BASE-T and adopted by 802.3bz for 2.5G/5GBASE-T (valid to 100 MHz). The second is the 10GBASE-T link segment of 802.3 clause 55: the ISO/IEC 11801 Class E (Cat 6) channel extended to 500 MHz, which Cat 6A and screened Cat 6 meet over 100 m. With $L$ = 100 m and $n$ = 4 they give the PHY’s limit: 24.0 dB at 100 MHz for Class D, 35.9 dB at 250 MHz for clause 55.</p>
<p>The page plots the loss of your channel against the limit of the selected PHY over its band.</p>`,
    },
    {
      title: 'Delay, skew and length',
      html: `<p>The signal travels at the cable’s nominal velocity of propagation, so the delay is $t_{pd} = L/(NVP\\cdot c)$, which must stay below 570 ns; the spread between the four pairs (skew) must stay below 50 ns, because the PHY sends data on all four pairs at once and realigns them. 802.3 allows 100 m for every twisted-pair PHY on its rated cable, except 10GBASE-T on unscreened Cat 6, which is limited to 55 m by alien crosstalk from neighbouring cables, not by insertion loss.</p>`,
    },
    {
      title: 'Power over Ethernet',
      html: `<p>PoE sends DC over pairs: out on both wires of one pair, back on both wires of another. A pairset therefore has a loop resistance $R = rL$ for conductor resistance $r$ per metre, and powering all four pairs puts two such loops in parallel, $R = rL/2$. 802.3 sizes the budget with the PSE delivering its rated power at its lowest voltage:</p>
$$I = \\frac{P_{PSE}}{V_{PSE}}, \\qquad P_{PD} = P_{PSE} - I^2 R$$
<p>With the worst-case channel of 12.5 Ω per pairset loop (6.25 Ω on four pairs) this reproduces the standard’s PD powers: 30 W at 50 V leaves 25.5 W (Type 2), 60 W at 50 V on four pairs leaves 51 W (Type 3) and 90 W at 52 V leaves 71.3 W (Type 4). Type 1 uses 20 Ω (Cat 3): 15.4 W at 44 V leaves 12.95 W.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>The analysis computes the power at the PD and the loss for the entered length. The length solve finds the longest cable that still delivers the target PD power and keeps the insertion loss within the budget at the chosen frequency. Both relations are linear in length,</p>
$$L_{PoE} = \\frac{P_{PSE} - P_{PD}}{I^2\\,R'}, \\qquad L_{IL} = \\frac{IL_{max} - IL(0)}{\\partial IL/\\partial L}$$
<p>($R'$ is the loop resistance per metre), and the answer is the shorter of the two. It is also compared with the 802.3 length for the PHY and cable: PoE alone often reaches past 100 m, but the data link does not.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Conductor resistance rises about 0.4 % per °C. Bundles carrying PoE run warm; the 12.5 Ω figure includes that margin, real 24 AWG at 20 °C is about 8.4 Ω per 100 m per wire.</li>
<li>Insertion loss also rises with temperature, so links in hot ceilings need margin below the limit; cable data sheets give the derating.</li>
<li>Patch cords with 26 AWG stranded wire lose more per metre than solid horizontal cable; keep the total cord length within the 10 m the channel assumes.</li>
<li>The PoE current per pairset is limited (about 0.6 A for Types 2–3, 0.87 A for Type 4); above 30 W the PSE must use all four pairs.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>IEEE Std 802.3, clause 40 (1000BASE-T), clause 55 (10GBASE-T) and clause 126 (2.5G/5GBASE-T) link-segment characteristics; checked against the public draft IEEE P802.3an D2.2 (2005), §55.7.</li>
<li>G. Zimmerman, <i>Link Segment Specifications</i>, IEEE 802.3bz Task Force, May 2015 (Cat 5e channel insertion loss with length scaling).</li>
<li>ANSI/TIA-568-C.2, <i>Balanced Twisted-Pair Telecommunications Cabling and Components Standard</i>.</li>
<li>IEEE Std 802.3af-2003, 802.3at-2009, 802.3bt-2018 (Power over Ethernet), power levels as tabulated in Texas Instruments TPS2373 and TPS23731 data sheets.</li>
</ol>`,
    },
  ],
};
