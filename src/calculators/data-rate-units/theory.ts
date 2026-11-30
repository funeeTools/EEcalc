import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Data rate units — how this converter works',
    lead:
      'Type a data rate into the row of the unit you have; every other row is computed from it. Decimal (SI) prefixes and binary (IEC) prefixes are kept apart, and bytes are 8 bits. Below the rates, a file size and a link efficiency give the transfer time.',
  },
  sections: [
    {
      title: 'Bits, bytes and the two kinds of prefix',
      html: `<p>A bit is one binary digit and a byte (octet) is 8 bits, so $1\\ \\text{B/s} = 8\\ \\text{bit/s}$. SI prefixes are powers of ten and nothing else (SI Brochure; NIST SP 811): 1 kbit/s = 1000 bit/s and 1 MB/s = 10⁶ B/s. For powers of two the IEC defines separate prefixes (IEC 80000-13):</p>
$$1\\ \\text{Ki} = 2^{10} = 1024,\\quad 1\\ \\text{Mi} = 2^{20} = 1\\,048\\,576,\\quad 1\\ \\text{Gi} = 2^{30} = 1\\,073\\,741\\,824$$
<p>Network line rates, USB and serial interfaces are decimal. Memory sizes are binary by nature, and many operating systems show binary sizes and speeds with decimal-looking symbols (“MB/s” for MiB/s), which is where a 7 % (Gi) or 5 % (Mi) mismatch usually comes from.</p>`,
    },
    {
      title: 'Transfer time',
      html: `<p>Moving a file of $D$ bytes over a link of rate $R$ (bit/s) of which a share $\\eta$ carries payload takes</p>
$$t = \\frac{8D}{\\eta R}$$
<p>The efficiency covers line coding (8b/10b keeps 80 %, 128b/130b about 98.5 %), start and stop bits (a UART in 8N1 sends 10 bits per byte, 80 %), and packet headers and acknowledgements. Leave it at 100 % for the ideal time. Real transfers are often limited by the slower end (a flash card, a disk, a protocol window) rather than the line.</p>`,
    },
    {
      title: 'Baud is not bit/s',
      html: `<p>The baud counts symbols per second on the line. Each symbol can carry several bits, so</p>
$$R_{\\text{bit/s}} = R_{\\text{baud}} \\times \\log_2 M$$
<p>for a modulation with $M$ distinct symbols. A UART uses two levels, one bit per symbol, so its baud and bit rate are equal; 16-QAM carries 4 bits per symbol, so 1 Mbaud is 4 Mbit/s before coding. The page converts bit rates only.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (100M, 1.5G). The diagram places the rate on a log scale of decimal prefixes; the graph shows the transfer time across file sizes from 1 kB to 10 TB at the payload rate, with your file marked.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: Table 7 and §3.1 (SI prefixes are powers of ten; the binary prefixes are defined by the IEC).</li>
<li>IEC 80000-13:2008, <em>Quantities and units — Part 13: Information science and technology</em> (bit, byte, prefixes for binary multiples).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, reference [5] note (kibi, mebi, … ; 1 KiB = 1024 B).</li>
</ol>`,
    },
  ],
};
