import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: '5G NR band lookup — how this page works',
    lead:
      'This page looks up the 3GPP NR operating bands: the uplink and downlink ranges and duplex mode of a band, every band that contains a frequency, and the conversions between frequency, NR-ARFCN (channel number) and GSCN (SS-block number), with the band’s own channel and synchronization rasters. Every row comes from the specifications (TS 38.101-1 and TS 38.101-2 V20.1.0, September 2026), extracted from the documents and cross-checked against TS 38.104 V20.1.0. It is a lookup, so there is no solve-for.',
  },
  sections: [
    {
      title: 'Operating bands',
      html: `<p>An NR band is a numbered frequency range with a duplex arrangement (TS 38.101-1/-2 Table 5.2-1):</p>
<ul><li><strong>FDD</strong>: paired uplink and downlink ranges with a fixed duplex spacing (n1: UL 1920–1980 MHz, DL 2110–2170 MHz, 190 MHz apart). A few bands have the downlink below the uplink (n13, n14, n20, n24, n71).</li>
<li><strong>TDD</strong>: one range shared in time (n41, n77, n78, n79 and every FR2 band).</li>
<li><strong>SDL / SUL</strong>: supplementary downlink or uplink only, always used together with another band (n75, n80–n84).</li></ul>
<p>FR1 covers 410–7125 MHz (bands n1–n115), FR2 covers 24.25–52.6 GHz (FR2-1, n257–n262) and 52.6–71 GHz (FR2-2, n263). Several bands overlap: a frequency can belong to more than one band, with different rasters and bandwidths.</p>`,
    },
    {
      title: 'NR-ARFCN and the channel raster',
      html: `<p>The global frequency raster numbers RF reference frequencies from 0 to 100 GHz (TS 38.104 §5.4.2.1, Table 5.4.2.1-1):</p>
$$F_{REF} = F_{REF\\text{-}Offs} + \\Delta F_{Global}\\,(N_{REF} - N_{REF\\text{-}Offs})$$
<table><tr><th>Range</th><th>$\\Delta F_{Global}$</th><th>$F_{REF\\text{-}Offs}$</th><th>$N_{REF\\text{-}Offs}$</th><th>$N_{REF}$</th></tr>
<tr><td>0–3000 MHz</td><td>5 kHz</td><td>0 MHz</td><td>0</td><td>0–599999</td></tr>
<tr><td>3000–24250 MHz</td><td>15 kHz</td><td>3000 MHz</td><td>600000</td><td>600000–2016666</td></tr>
<tr><td>24250–100000 MHz</td><td>60 kHz</td><td>24250.08 MHz</td><td>2016667</td><td>2016667–3279165</td></tr></table>
<p>Each band uses only a subset, its channel raster $\\Delta F_{Raster}$: 100 kHz in most FR1 bands below 3 GHz (every 20th NR-ARFCN), 15 or 30 kHz in n41, n77–n79 and the 6 GHz bands, 60 or 120 kHz in FR2 (Table 5.4.2.3-1). n46, n96 and n102 only allow listed channel positions, n263 uses fixed channel grids, and the 100 kHz bands also have an optional 10 kHz enhanced raster. The page checks an NR-ARFCN against all of these for every band containing it.</p>`,
    },
    {
      title: 'GSCN and the synchronization raster',
      html: `<p>A UE searching for a cell looks for SS/PBCH blocks only at the synchronization raster (TS 38.104 §5.4.3.1, Table 5.4.3.1-1):</p>
$$SS_{REF} = N\\cdot1200\\,\\text{kHz} + M\\cdot50\\,\\text{kHz},\\ \\ GSCN = 3N + \\tfrac{M-3}{2}\\qquad(0\\text{–}3000\\ \\text{MHz},\\ M\\in\\{1,3,5\\})$$
$$SS_{REF} = 3000\\,\\text{MHz} + N\\cdot1.44\\,\\text{MHz},\\ \\ GSCN = 7499 + N\\qquad(3\\text{–}24.25\\ \\text{GHz})$$
$$SS_{REF} = 24250.08\\,\\text{MHz} + N\\cdot17.28\\,\\text{MHz},\\ \\ GSCN = 22256 + N\\qquad(24.25\\text{–}100\\ \\text{GHz})$$
<p>3 MHz channels have their own finer table (Table 5.4.3.1-2, GSCN 26640–33804). Each band then allows a range of GSCN with a given SS-block subcarrier spacing and pattern (cases A–G, TS 38.213 §4.1), listed in Table 5.4.3.3-1.</p>`,
    },
    {
      title: 'Channel bandwidth and resource blocks',
      html: `<p>For a channel bandwidth and numerology (subcarrier spacing $\\Delta f = 15\\cdot2^{\\mu}$ kHz) the maximum transmission bandwidth is $N_{RB}$ resource blocks of 12 subcarriers (Table 5.3.2-1), so the occupied bandwidth is $N_{RB}\\cdot12\\cdot\\Delta f$: 273 RB × 12 × 30 kHz = 98.28 MHz in a 100 MHz channel. The rest is guard band. Not every band supports every bandwidth: Table 5.3.5-1 lists them per band and SCS, and the page shows that table for the selected band.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>A carrier’s centre is not always on the raster point: the NR-ARFCN marks one resource element, not the middle of the channel (Table 5.4.2.2-1).</li>
<li>Regional rules restrict several bands further (n77 in the USA and Canada, n46 and n96 shared spectrum); the band notes summarise them in a few words.</li>
<li>Release numbers move: new bands and bandwidths appear in later versions. The version used here is printed in the Notes tab and in every table note.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>3GPP TS 38.101-1 V20.1.0 (2026-09), <em>NR; User Equipment (UE) radio transmission and reception; Part 1: Range 1 Standalone</em>, §5.2–5.4.</li>
<li>3GPP TS 38.101-2 V20.1.0 (2026-09), <em>Part 2: Range 2 Standalone</em>, §5.2–5.4.</li>
<li>3GPP TS 38.104 V20.1.0 (2026-09), <em>NR; Base Station (BS) radio transmission and reception</em>, §5.2, §5.4.2 and §5.4.3.</li>
<li>3GPP TS 38.213, <em>NR; Physical layer procedures for control</em>, §4.1 (SS/PBCH block patterns).</li>
</ol>`,
    },
  ],
};
