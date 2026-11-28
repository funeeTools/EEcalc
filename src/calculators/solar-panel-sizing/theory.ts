import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'Solar panel sizing',
    lead: 'A stand-alone PV system must collect, on an average day of its worst month, the energy its loads use plus the losses on the way. The page sizes the array from the daily load energy and the peak sun hours, with module temperature, the PVWatts loss chain, the charge controller and the battery round trip, and sizes the battery for a number of days without sun.',
  },
  sections: [
    {
      title: 'Daily energy balance',
      html: p(
        'Load energy per day, with AC loads referred to the battery bus through the inverter:',
        '$$E_{bus} = \\sum_{DC} P_k t_k + \\frac{1}{\\eta_{inv}}\\sum_{AC} P_k t_k$$',
        'Peak sun hours $PSH$ are the day’s irradiation on the array in kWh/m², i.e. the hours at 1 kW/m². An array rated $P_{STC}$ at 1 kW/m² then delivers to the bus',
        '$$E_{array} = P_{STC}\\cdot PSH\\cdot f_T\\cdot f_{loss}\\cdot \\eta_{ctrl}$$',
        'and must cover the load plus the battery’s round-trip loss (the page charges every load watt-hour through the battery, which is conservative for loads that run in daylight):',
        '$$P_{STC} = \\frac{E_{bus}}{\\eta_{batt}\\,PSH\\,f_T\\,f_{loss}\\,\\eta_{ctrl}}$$',
      ),
    },
    {
      title: 'Module temperature and losses',
      html: p(
        'Cell temperature from the nominal operating cell temperature (measured at 800 W/m², 20 °C air, 1 m/s wind), scaled to 1 kW/m² because the peak-sun-hour picture puts the whole day’s energy at that irradiance:',
        '$$T_{cell} = T_{amb} + (NOCT-20\\,^{\\circ}C)\\,\\frac{1000}{800}, \\qquad f_T = 1 + \\gamma_P\\,(T_{cell}-25\\,^{\\circ}C)$$',
        'PVWatts V5 gives $\\gamma_P$ = −0.47 %/°C for standard modules, −0.35 %/°C for premium and −0.20 %/°C for thin film. Other losses multiply (PVWatts V5 eq. 9):',
        '$$f_{loss} = \\prod_i \\left(1 - \\frac{L_i}{100}\\right)$$',
        'The defaults are PVWatts’ (soiling 2 %, shading 3 %, mismatch 2 %, wiring 2 %, connections 0.5 %, light-induced degradation 1.5 %, nameplate 1 %, snow and age 0 %), 11.4 % in total; PVWatts also counts 3 % availability (outages of a grid-tied plant, 14.08 % with it), which is left out here.',
      ),
    },
    {
      title: 'Charge controller',
      html: p(
        'An MPPT controller holds the array at its maximum-power point and converts to the battery voltage; its loss is its efficiency (95–99 %). A PWM controller is a switch: the modules run at the battery voltage $V_{ch}$ and deliver about their maximum-power current, so',
        '$$\\eta_{PWM} \\approx \\frac{V_{ch}}{N_s\\,V_{mp}}$$',
        'which is fine for a 36-cell module on a 12 V battery (13.5/18 = 75 %) and wasteful for a 60-cell module (13.5/31 = 44 %). Because $I_{mp}$ barely changes with temperature, the temperature factor is not applied to PWM; instead the string’s hot $V_{mp}$ must stay above $V_{ch}$. PV source-circuit currents are taken as $1.25\\,I_{sc}$ of the parallel strings (NEC 690.8(A)(1)); a PWM controller carries that current, an MPPT controller’s battery-side current is $P_{inst}\\,\\eta/V_{sys}$.',
      ),
    },
    {
      title: 'Battery',
      html: p(
        'For $N_d$ days of autonomy, with usable depth of discharge $DoD$ and the capacity left at the battery’s coldest temperature $f_{T,batt}$:',
        '$$C = \\frac{E_{bus}\\,N_d}{V_{sys}\\,DoD\\,f_{T,batt}}\\ \\text{(Ah)}$$',
        'Deep-cycle lead-acid is usually sized at about 50 % DoD for cycle life, lithium at about 80 %. The rated capacity should be at a discharge rate close to the autonomy period (C/72 to C/120 for lead-acid), which is usually above the 20 h rating.',
      ),
    },
    {
      title: 'How solve-for works',
      html: p(
        '<ul><li><b>Design</b>: array power and battery capacity from the loads and the days of autonomy.</li><li><b>Given battery</b>: the array from the loads, and the days the entered battery lasts.</li><li><b>Given array and battery</b>: the largest daily load with the same mix of loads that the array supports, and the battery autonomy for the entered loads. The page reports how much of the array the load profile uses.</li></ul>All three use the same closed-form balance, so a solved value fed back in reproduces the other modes exactly. The module count is rounded up to whole strings.',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>Use the peak sun hours of the worst month you need to run in, on the tilted array plane (PVWatts or PVGIS give monthly values). The yearly average oversizes nothing in summer and fails in winter.</li><li>Seasonal loads (heating in winter, cooling in summer) should be paired with that month’s sun.</li><li>Leave a margin for load growth; 10–25 % is common.</li><li>Check the string’s cold $V_{oc}$ against the controller’s maximum PV input voltage; cold mornings raise it by 10–15 %.</li><li>Size cables for 1.25 × 1.25 × $I_{sc}$ (NEC 690.8(B)) and for a small voltage drop at 12 V.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>A. P. Dobos, <i>PVWatts Version 5 Manual</i>, NREL/TP-6A20-62641, 2014 — system losses (Table 6, eq. 9) and module temperature coefficients (Table 3).</li><li>IEEE Std 1562-2007, <i>Guide for Array and Battery Sizing in Stand-Alone Photovoltaic Systems</i>; IEEE Std 1013, sizing lead-acid batteries for stand-alone PV.</li><li>Sandia National Laboratories, <i>Stand-Alone Photovoltaic Systems: A Handbook of Recommended Design Practices</i>, SAND87-7023.</li><li>J. A. Duffie, W. A. Beckman, <i>Solar Engineering of Thermal Processes</i>, Wiley — NOCT cell-temperature model.</li><li>NFPA 70 (NEC) Article 690.8 — PV circuit current 1.25 × I_sc.</li><li>IEC 61427-1 (secondary batteries for PV energy systems) and IEC 62509 (PV battery charge controllers).</li></ol>',
      ),
    },
  ],
};
