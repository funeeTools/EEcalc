import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'Battery internal resistance',
    lead: 'A cell behaves, for loads lasting up to seconds, like a fixed voltage behind a resistance. The page measures that resistance from a two-level load step, builds the pack from series and parallel cells plus the interconnect, and gives the voltage under load, the internal loss, the maximum power and the largest pulse current for a minimum voltage.',
  },
  sections: [
    {
      title: 'Measuring it',
      html: p(
        'Load the cell at a low current $I_1$, then at a higher current $I_2$, and read the voltage at the end of each period. The DC method of IEC 61960-3 (Li-ion; IEC 61951 for nickel cells) uses $I_1$ = 0.2 C for 10 s and $I_2$ = 1 C for 1 s:',
        '$$R = \\frac{V_1 - V_2}{I_2 - I_1}, \\qquad V_{oc} \\approx V_1 + I_1 R$$',
        'Energizer’s bulletin gives a worked dual-pulse example on an AA cell: 5 mA to 505 mA, 1.485 V to 1.378 V, so $R$ = 0.107 V / 0.5 A = 0.214 Ω. The result includes the ohmic resistance (seen within milliseconds) and part of the slower ionic polarisation, so a longer pulse gives a larger value. A 1 kHz AC impedance meter sees mostly the ohmic part and reads lower: Samsung lists 12.9 mΩ AC against 19.2 mΩ DC (10 A − 1 A) for the INR18650-25R.',
      ),
    },
    {
      title: 'Pack and load',
      html: p(
        '$n_s$ cells in series and $n_p$ in parallel, plus the interconnect $R_x$ (strips, BMS MOSFETs, fuse, wiring):',
        '$$V_{oc,p} = n_s V_{oc}, \\qquad R_p = \\frac{n_s}{n_p}R + R_x$$',
        '$$V = V_{oc,p} - I R_p, \\qquad P_{loss} = I^2 R_p, \\qquad \\eta = \\frac{V}{V_{oc,p}}$$',
        'The output power $V I$ peaks at $I = V_{oc,p}/(2R_p)$, where half the voltage is lost inside: $P_{max} = V_{oc,p}^2/(4R_p)$ (maximum power transfer). Beyond that, more current gives less power. The short-circuit current $V_{oc,p}/R_p$ is a theoretical bound, not a test to perform.',
      ),
    },
    {
      title: 'How solve-for works',
      html: p(
        'The terminal voltage is the analysis. For a minimum voltage (a regulator’s dropout, a brown-out threshold, the cut-off), the largest pulse current is $I = (V_{oc,p} - V_{min})/R_p$, and the largest acceptable cell resistance at a given current is $R = (n_p/n_s)\\,[(V_{oc,p} - V_{min})/I - R_x]$. All three are the same straight line, solved exactly.',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>Measure the open-circuit voltage after a rest (30 min or more for lithium) and with 4-wire (Kelvin) contacts on milliohm cells.</li><li>Resistance rises steeply at low temperature (Energizer’s bulletin plots it for the E91 from −40 to +40 °C), at low state of charge and with ageing; packs are often specified with 1.5–2× the new value at end of life.</li><li>For a pulse longer than a few seconds the voltage keeps sagging as polarisation builds up: use the datasheet discharge curves or measure with the real pulse length.</li><li>Cells in parallel share current only as well as their resistances and interconnects match.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>IEC 61960-3, Secondary lithium cells and batteries for portable applications — internal resistance (AC and DC methods); IEC 61951-1/-2 for NiCd/NiMH.</li><li>Energizer, <i>Battery Internal Resistance</i>, Technical Bulletin v1.1, December 2005.</li><li>Samsung SDI, <i>Introduction of INR18650-25R</i>, March 2013; A123 Systems, <i>ANR26650M1B data sheet</i>; Yuasa, <i>NP7-12 data sheet</i>; Energizer, <i>E91 product datasheet</i>.</li><li>C. K. Alexander, M. N. O. Sadiku, <i>Fundamentals of Electric Circuits</i>, §4.8 — maximum power transfer.</li><li>D. Linden, T. B. Reddy, <i>Handbook of Batteries</i>, 4th ed. — internal resistance and its dependence on temperature and state of charge.</li></ol>',
      ),
    },
  ],
};
