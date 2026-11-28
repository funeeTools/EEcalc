import type { TheoryContent } from '@/core/calc/types';

const p = (...xs: string[]) => xs.map((x) => (x.startsWith('<') || x.startsWith('$$') ? x : `<p>${x}</p>`)).join('');

export const theory: TheoryContent = {
  intro: {
    title: 'Supercapacitor backup',
    lead: 'When the supply fails, a charged supercapacitor bank carries the load until its terminal voltage reaches the lowest voltage the load works at. The page integrates the discharge for a constant-power (converter) or constant-current load, including the ESR drop, leakage and the converter efficiency, and solves for the hold-up time, the cell capacitance, the lowest voltage reached or the charge voltage needed.',
  },
  sections: [
    {
      title: 'Energy picture',
      html: p(
        'A capacitor charged to $V_1$ and discharged to $V_2$ releases',
        '$$\\Delta E = \\tfrac12\\,C\\,(V_1^2 - V_2^2)$$',
        'so with an ideal bank (no ESR, no leakage) a converter drawing $P = P_{out}/\\eta$ holds up for $t = C(V_1^2-V_2^2)/(2P)$, and a constant current $I$ for $t = C(V_1 - V_2)/I$. Because the energy goes as $V^2$, the last third of the voltage holds only a ninth of the energy: a converter that works to a low input voltage uses the bank much better.',
      ),
    },
    {
      title: 'With ESR and leakage',
      html: p(
        'The cells’ internal voltage $v$ falls as the load and the leakage take charge, and the terminal voltage is lower by the ESR drop:',
        '$$C\\,\\frac{dv}{dt} = -(i + I_{leak}), \\qquad v_t = v - i R$$',
        'A constant-power load takes $v_t\\,i = P$, which gives the low-current (stable) root',
        '$$i(v) = \\frac{2P}{v + \\sqrt{v^2 - 4RP}}$$',
        'The load stops when $v_t = V_{min}$, i.e. at $v_{end} = V_{min} + IR$ (constant current) or $V_{min} + PR/V_{min}$ (constant power). A resistive source can deliver at most $v^2/4R$; when $V_{min} < \\sqrt{PR}$ the converter collapses earlier, at $v = 2\\sqrt{PR}$, where its input is half the cell voltage. The hold-up time is',
        '$$t = C\\int_{v_{end}}^{V_{start}} \\frac{dv}{i(v) + I_{leak}}$$',
        'evaluated with 48-point Gauss–Legendre quadrature after the substitution $v = v_{end} + (V_{start}-v_{end})u^2$, which removes the square-root behaviour at the maximum-power point. Without leakage the integral has a closed form, against which the page is tested. The energy lost in the ESR, $\\int i^2R\\,dt$, and to leakage are reported too.',
      ),
    },
    {
      title: 'Banks and balancing',
      html: p(
        '$n_s$ identical cells in series and $n_p$ strings in parallel give $C = n_p C_{cell}/n_s$ and $R = n_s\\,ESR/n_p$. In a series string the cells share the voltage only if their leakage is equal; it is not, so cells drift and one can exceed its rated voltage (2.5–3.0 V for EDLCs), which shortens its life quickly. Each cell gets a balancing resistor that bleeds several times the leakage current, or an active balancing circuit (shunt regulators or a balancing IC) that wastes less.',
      ),
    },
    {
      title: 'How solve-for works',
      html: p(
        'The hold-up time is the forward analysis. The time is proportional to the capacitance, so the cell capacitance is solved exactly by scaling; the page also gives the next E6 value. The lowest voltage reached and the charge voltage needed are found by Brent root finding on the same integral, so a solved value fed back reproduces the target.',
      ),
    },
    {
      title: 'Practical notes',
      html: p(
        '<ul><li>Use the DC ESR (IEC 62391-1 method), not the 1 kHz value; it is usually larger.</li><li>Design with end-of-life values: datasheet life tests allow a capacitance loss and an ESR rise (commonly −20 to −30 % and up to 2×). Cold also raises the ESR.</li><li>Datasheet leakage is measured after 72 h on charge; just after charging it can be ten times higher.</li><li>Charging an empty bank from a constant-voltage supply draws a large inrush; limit the charge current (see the inrush limiter page).</li><li>Keep the charge voltage below the rating, with margin at high temperature: life roughly halves for every 10 °C or 0.1–0.2 V per cell above the rating.</li></ul>',
      ),
    },
    {
      title: 'References',
      html: p(
        '<ol><li>IEC 62391-1, Fixed electric double-layer capacitors for use in electric and electronic equipment — capacitance, internal resistance and leakage-current test methods.</li><li>Maxwell Technologies, <i>Application note: Product guide — BOOSTCAP ultracapacitors</i>, and Eaton, <i>Supercapacitor sizing</i> application notes — energy and hold-up time, balancing.</li><li>J. R. Miller, A. F. Burke, “Electrochemical capacitors: challenges and opportunities for real-world applications”, <i>Electrochemical Society Interface</i>, 2008.</li><li>P. Horowitz, W. Hill, <i>The Art of Electronics</i>, 3rd ed., §1.4 — capacitor energy.</li></ol>',
      ),
    },
  ],
};
