import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'Inrush current limiter',
    lead: 'An empty bulk capacitor is a short circuit at switch-on: only the resistance in the loop limits the first current peak. The page sizes an NTC thermistor or a fixed resistor for that peak in the worst case, checks the energy it must absorb against its rating, and finds its resistance and dissipation in steady operation from the self-heating balance or a datasheet power law.',
  },
  sections: [
    {
      title: 'First peak',
      html: p(
        'Worst case: switch-on at the crest of the highest line voltage (or a DC step), the limiter cold, at the low end of its tolerance and at the hottest ambient:',
        '$$V_{pk} = V\\,(1+\\Delta_{line})\\,\\sqrt{2}\\ (\\text{AC}), \\qquad R_{cold} = R_{25}\\,(1-tol_R)\\,e^{B\\left(\\frac{1}{T_A}-\\frac{1}{T_{25}}\\right)}, \\qquad I_{pk} = \\frac{V_{pk}}{R_{cold}+R_s}$$',
        'The NTC hardly heats in the first milliseconds, so its cold value sets the peak. The line inductance and, for AC, switching away from the crest only lower it. Solving for $R_{25}$ inverts the same equation for an allowed peak.',
      ),
    },
    {
      title: 'Energy',
      html: p(
        'Charging a capacitor to $V$ through any resistance dissipates exactly the energy it stores, $\\tfrac12 CV^2$. The limiter takes its share of the loop resistance:',
        '$$E_{lim} = \\tfrac12\\,C\\,V_{pk}^2\\,\\frac{R_{cold}}{R_{cold}+R_s}$$',
        'taken with the cold resistance at the top of its tolerance, because the share grows with $R$ and heating only lowers it (a colder start raises it, at most to all of $\\tfrac12 CV_{pk}^2$). Energy ratings are given either in joules (Ametherm, Eaton) or, by TDK, as the test capacitance $C_{test}$ the part survives at 230 V AC in the IEC 60539-1 discharge test (375 V across the NTC at the start). Taking the energy as the quantity that matters, $E_{rated} = \\tfrac12 C_{test}\\,(375\\,\\text{V})^2$ (conservative: the test has 1 Ω in series, so the capacitor starts higher and the NTC takes about $(R_{25}+1\\,\\Omega)/R_{25}$ times this) and the allowed capacitance at another voltage is $C_{test}(375\\,\\text{V}/V_{pk})^2$, which is how the datasheet’s 110 V column (4 × the 230 V one) follows. Solving for $C$ gives the largest bank the rating allows. The load current during start-up adds a little energy not counted here.',
      ),
    },
    {
      title: 'Steady state',
      html: p(
        'In operation the load current heats the thermistor until the electrical power equals the heat it loses, with the dissipation factor $\\delta_{th}$ (W/K) from the datasheet and the β model of its resistance:',
        '$$I^2\\,R(T) = \\delta_{th}\\,(T - T_A), \\qquad R(T) = R_{25}\\,e^{B\\left(\\frac{1}{T}-\\frac{1}{T_{25}}\\right)}$$',
        'The left side falls with $T$ and the right side rises, so there is one solution, found by Brent’s method. Datasheets often give the resistance–current curve instead; a straight line on log–log axes, $R = k\\,I^{n}$, fits it near the operating current, with $n = \\ln(R_2/R_1)/\\ln(I_2/I_1)$ from two read-off points. The page also gives the local power law of the self-heating curve, $n = -2a/(1+a)$ with $a = B P/(\\delta_{th} T^2)$.',
        'The S237 presets use the datasheet $\\delta_{th}$ = 17 mW/K and a B value fitted so that the model reproduces the datasheet’s $R_{min}$ at $I_{max}$; the fitted values (2600–3900 K) lie close to the series’ stated B range of 2700–4000 K (the 1 Ω part fits slightly below it). The fit makes the steady-state numbers agree with the datasheet at $I_{max}$; at other currents they are an estimate.',
      ),
    },
    {
      title: 'Hot restart and fixed resistors',
      html: p(
        'A thermistor that is still hot after a brief interruption gives almost no protection: the next peak is $V_{pk}/(R_{hot}+R_s)$. It needs about its cooling time constant (S237: 90 s) to recover. Where this matters, or where the steady loss of an NTC is too large, a fixed resistor (wirewound or ceramic, rated for the pulse energy) is used and bypassed by a relay or MOSFET once the capacitor is charged.',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>For the time-domain picture with wiring inductance, ESR and overshoot of a hot-plugged rail, use the Inrush Current &amp; Overshoot page.</li><li>Derate $I_{max}$ above the datasheet’s ambient limit, and keep the hot disk (up to about 250 °C at full load) away from capacitors and plastics.</li><li>NTCs in series add resistance and energy rating; in parallel they do not share current and must not be used.</li><li>A cold climate raises $R_{25}$ and the start-up drop across the NTC; check the supply still starts at low line.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>TDK (EPCOS), <i>NTC thermistors for inrush current limiting, S237 series, B57237S0***M0**</i>, datasheet, October 2013 — R₂₅, I_max, C_test, R_min, δ_th, application notes §1.4 and §1.6.</li><li>M. Cuhadar (Ametherm), “How do you choose the right type of NTC thermistor to limit inrush current for capacitive applications?”, <i>Electronic Design</i>, September 2013 — worked example.</li><li>Eaton, <i>Understanding the current limiting capabilities of power NTC thermistors</i>, Technical Note ELX1247, 2022.</li><li>IEC 60539-1, Directly heated negative temperature coefficient thermistors — generic specification.</li><li>P. Horowitz, W. Hill, <i>The Art of Electronics</i>, 3rd ed., §1.4 — RC charging and its energy loss.</li></ol>',
      ),
    },
  ],
};
