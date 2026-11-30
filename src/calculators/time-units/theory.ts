import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Time units — how this converter works',
    lead:
      'Type a duration or a frequency into the row of the unit you have; every other row is computed from it. Prefixed seconds convert by exact powers of ten, minutes, hours, days, weeks and years by their defined numbers of seconds, and the frequency rows show the reciprocal f = 1/T.',
  },
  sections: [
    {
      title: 'Seconds and the longer units',
      html: `<p>The second is the SI base unit of time. The minute, hour and day are accepted for use with the SI with exact values (SI Brochure, Table 8):</p>
$$1\\ \\text{min} = 60\\ \\text{s},\\quad 1\\ \\text{h} = 3600\\ \\text{s},\\quad 1\\ \\text{d} = 86\\,400\\ \\text{s}$$
<p>A week is 7 d. A “year” needs a definition: this page gives the common year of 365 d = 31 536 000 s (NIST SP 811) and the Julian year of 365.25 d = 31 557 600 s used in astronomy (symbol a). The calendar (Gregorian) year averages 365.2425 d and the tropical year is about 365.2422 d; neither is a fixed number of seconds. A day with a leap second is 86 401 s; the units here are the defined ones.</p>`,
    },
    {
      title: 'Period and frequency',
      html: `<p>A periodic signal with period $T$ has the frequency and angular frequency</p>
$$f = \\frac{1}{T},\\qquad \\omega = 2\\pi f$$
<p>so 20 ms is 50 Hz and 62.5 ns is 16 MHz. The frequency rows are this reciprocal, so typing into one of them sets the period. A period of exactly 0 has an infinite frequency (and a frequency of 0 an infinite period); the page shows ∞ for those.</p>`,
    },
    {
      title: 'Using the page',
      html: `<p>The white row is the input; every green row is computed. Click ◎ on a green row to type in that unit instead. Engineering notation works in every box (20m, 62.5n, 1e6). The headline card writes durations of a minute or more as days, hours, minutes and seconds. The diagram puts the period on a log scale and the frequency on a second scale that runs the other way, so the two line up.</p>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>BIPM, <em>The International System of Units (SI)</em>, 9th edition, 2019: §2.3.1 (second), Table 4 (hertz), Table 7 (SI prefixes), Table 8 (minute, hour, day).</li>
<li>A. Thompson and B. N. Taylor, <em>Guide for the Use of the International System of Units (SI)</em>, NIST Special Publication 811, 2008 edition, Appendix B.9, Time (minute, hour, day, year of 365 days).</li>
<li>International Astronomical Union, <em>IAU Style Manual</em> (G. A. Wilkins, 1989): the Julian year of 365.25 days.</li>
</ol>`,
    },
  ],
};
