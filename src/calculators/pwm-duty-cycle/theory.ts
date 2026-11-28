import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'PWM duty cycle — how this calculator works',
    lead:
      'A pulse-width-modulated signal switches between two levels at a fixed frequency; the share of each period spent at the high level, the duty cycle, sets its average. This page converts between frequency, duty cycle, on-time and off-time, gives the average and RMS values (also with a non-zero low level), sizes the RC low-pass that turns the PWM into a DC voltage from its exact periodic steady state, and checks the duty resolution of a microcontroller timer.',
  },
  sections: [
    {
      title: 'Timing and levels',
      html: `<p>With period $T = 1/f$ and duty cycle $D$:</p>
$$t_{on} = D\\,T,\\qquad t_{off} = (1-D)\\,T$$
<p>Any two of $f$, $D$, $t_{on}$, $t_{off}$ fix the other two. For a rectangular wave between a high level $V_H$ and a low level $V_L$, averaging $v$ and $v^2$ over one period gives</p>
$$V_{avg} = V_L + D\\,(V_H - V_L),\\qquad V_{rms} = \\sqrt{D\\,V_H^2 + (1-D)\\,V_L^2}$$
<p>For a unipolar signal ($V_L = 0$) these reduce to $V_{avg} = D V_H$ and $V_{rms} = \\sqrt{D}\\,V_H$. The part of the signal that is not DC has the rms value $V_{ac} = (V_H - V_L)\\sqrt{D(1-D)}$, largest at 50 %, and its Fourier series has the fundamental amplitude $\\tfrac{2}{\\pi}(V_H - V_L)\\sin(\\pi D)$. A resistive heater or lamp responds to $V_{rms}$ (power $V_{rms}^2/R$); a low-pass filter, a motor’s speed or a moving-coil meter responds to $V_{avg}$.</p>`,
    },
    {
      title: 'The RC low-pass filter',
      html: `<p>A series resistor $R$ from the PWM driver and a capacitor $C$ to ground make a first-order low-pass. A load $R_L$ across $C$ turns it into a Thévenin source of $k\\,v_{pwm}$ behind $R_{th}$:</p>
$$k = \\frac{R_L}{R + R_L},\\qquad R_{th} = R\\parallel R_L,\\qquad \\tau = R_{th}\\,C,\\qquad f_c = \\frac{1}{2\\pi\\tau}$$
<p>During the on-time the capacitor charges exponentially towards $kV_H$, during the off-time it discharges towards $kV_L$. In the periodic steady state the end of each phase is the start of the next, which fixes the crest and trough exactly. With $a = e^{-t_{on}/\\tau}$ and $b = e^{-t_{off}/\\tau}$:</p>
$$\\Delta V_{pp} = k\\,(V_H - V_L)\\,\\frac{(1-a)(1-b)}{1-ab}\\;\\approx\\; k\\,(V_H - V_L)\\,\\frac{D(1-D)\\,T}{\\tau}\\quad(\\tau \\gg T)$$
<p>The mean of the output is exactly $k\\,V_{avg}$, the DC gain of the filter. The ripple is worst at $D = 50\\,\\%$, so size the filter there unless the duty is fixed.</p>
<p><strong>Settling.</strong> From power-up the period-start value approaches its final value as $1 - (ab)^n = 1 - e^{-nT/\\tau}$, so the average output settles like a single RC step. Within a band $\\varepsilon$ of the final value after</p>
$$t_s = \\tau\\,\\ln\\frac{1}{\\varepsilon}$$
<p>(4.6 τ for 1 %, 6.2 τ for 0.2 %). The same time applies to a step in duty cycle, measured as a fraction of the step. Low ripple and fast settling pull τ in opposite directions: for a given ripple, raising the PWM frequency is the only free improvement, and a second filter stage gives far lower ripple for the same settling time.</p>`,
    },
    {
      title: 'Timer resolution',
      html: `<p>A microcontroller timer counts ticks of its clock $f_{tim}$ (after the prescaler) from 0 to a period value TOP and switches the output at a compare value. One period is $N = \\mathrm{TOP} + 1$ ticks, so</p>
$$f_{PWM} = \\frac{f_{tim}}{N},\\qquad \\text{resolution} = \\log_2 N\\ \\text{bits},\\qquad D_{set} = \\frac{M}{N}$$
<p>with $M$ the on-time in ticks. The page rounds both to whole ticks and shows the duty and frequency actually produced. High PWM frequency and fine resolution compete: 16 MHz gives 8 bits at 62.5 kHz but 10 bits only up to 15.6 kHz. The period must also fit the counter, $N \\le 2^w$; otherwise use the prescaler.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>The four timing values follow the “two typed, two calculated” rule: the green ones are calculated, and ◎ on one of them makes it typed instead. ◎ on the average output makes it a target: the duty cycle is then solved in closed form, $D = (V_{target}/k - V_L)/(V_H - V_L)$, which must lie between 0 and 100 %. ◎ on the ripple makes it a target and solves the capacitor (or, with ◎ on $R$, the resistor) by Brent’s method on the exact ripple expression, which falls monotonically with $\\tau$. Feeding the solved part back reproduces the target.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>The driver is taken as ideal. A GPIO pin has an output resistance of tens of ohms that adds to $R$, and its high level sags under load, which shifts the DC output; buffer the filter with an op-amp when the load is not much larger than $R$.</li>
<li>For a PWM DAC with $n$ bits, a sensible ripple target is half an LSB, $(V_H - V_L)/2^{n+1}$, at 50 % duty.</li>
<li>The PWM levels themselves are only as accurate as the supply: a 3.3 V rail with ±3 % tolerance makes a ±3 % DAC.</li>
<li>Edges are taken as instant. With rise and fall times comparable to $t_{on}$ (very small or very large duty at high frequency) the real average differs from $D\\,V_H$.</li>
<li>For motor drives the winding inductance, not an RC filter, smooths the current: see the PWM duty cycle page for DC motors.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ul>
<li>R. W. Erickson, D. Maksimović, <em>Fundamentals of Power Electronics</em>, 3rd ed., Springer, 2020: §2.1 (switch output average), Appendix A (rms values of converter waveforms).</li>
<li>P. Horowitz, W. Hill, <em>The Art of Electronics</em>, 3rd ed., Cambridge, 2015: §1.4 (RC charging, low-pass filters).</li>
<li>Microchip, <em>ATmega328P datasheet</em> (DS40002061): §15.9.3 Fast PWM mode, $f = f_{clk}/(N_{presc}(1 + \\mathrm{TOP}))$, resolution $\\log_2(\\mathrm{TOP}+1)$.</li>
<li>Texas Instruments, <em>Using PWM Output as a Digital-to-Analog Converter on a TMS320F280x DSP</em>, application report SPRAA88: RC filtering of PWM, ripple and settling trade-off.</li>
</ul>`,
    },
  ],
};
