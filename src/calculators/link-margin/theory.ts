import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'Link margin — how this calculator works',
    lead:
      'A link budget tells you how far the mean received power sits above the receiver threshold. This page answers the next question: how much of that margin the link actually needs. Multipath fading and shadowing make the power fluctuate around its mean, so the margin sets the fraction of time or locations in outage. The page converts between fade margin and availability for Rayleigh, Rician and log-normal fading and their combination, and shows how much diversity saves. To compute the margin a link has, use the RF link budget page.',
  },
  sections: [
    {
      title: 'Outage and fade margin',
      html: `<p>Let $\\bar P$ be the local mean received power and $P_{th}$ the receiver threshold (its sensitivity for the required error rate). The fade margin is $M = \\bar P - P_{th}$ in dB, and the link is in outage when the instantaneous power drops below the threshold:</p>
$$P_{out} = \\Pr\\{P < P_{th}\\} = F_P(x\\,\\bar P),\\qquad x = 10^{-M/10},\\qquad A = 1 - P_{out}$$
<p>$F_P$ is the cumulative distribution of the received power, so the whole problem is choosing the right distribution.</p>`,
    },
    {
      title: 'Rayleigh and Rician fading',
      html: `<p>With many scattered paths and no dominant one, the complex amplitude is Gaussian, its envelope Rayleigh and its power exponential (Rappaport §5.6.1):</p>
$$P_{out} = 1 - e^{-x} \\approx x \\quad (x \\ll 1)$$
<p>so every 10 dB of margin buys one more nine of availability: 99 % needs 20 dB, 99.99 % needs 40 dB.</p>
<p>With a steady direct or specular component of power $K$ times the scattered power, the envelope is Rician. The normalised power $2(K+1)P/\\bar P$ is a non-central $\\chi^2$ variable with two degrees of freedom and non-centrality $2K$, whose CDF is the Marcum Q-function (Simon &amp; Alouini eq. 2.16, Proakis §2.3):</p>
$$P_{out} = 1 - Q_1\\!\\left(\\sqrt{2K},\\ \\sqrt{2(K+1)x}\\right) = \\sum_{j=0}^{\\infty} \\frac{e^{-K}K^j}{j!}\\,P\\big(j+1,\\,(K+1)x\\big)$$
<p>$P(a,z)$ is the regularised lower incomplete gamma function. The series on the right is the one the page evaluates: every term is positive, so it stays accurate for outages of $10^{-9}$ and below, where the textbook form $1-Q_1$ loses all its digits to cancellation. $K = 0$ gives Rayleigh back; large $K$ approaches a steady signal.</p>`,
    },
    {
      title: 'Log-normal shadowing and the combination',
      html: `<p>Buildings, terrain and foliage change the local mean itself over tens of wavelengths. Measured in dB that variation is close to normal with standard deviation $\\sigma$ (log-normal shadowing, Rappaport §4.9.2), so</p>
$$P_{out} = Q\\!\\left(\\frac{M}{\\sigma}\\right),\\qquad M = \\sigma\\,Q^{-1}(1-A)$$
<p>which is the familiar cell-edge rule: 90 % coverage needs $1.28\\sigma$, 95 % needs $1.64\\sigma$. Here $M$ is measured from the area median of a path-loss model.</p>
<p>When both act, the fast fading rides on a shadowed local mean. The page averages the fast-fading outage over the shadow distribution (the Suzuki composite, Stüber §2.4.2):</p>
$$P_{out}(M) = \\int_{-\\infty}^{\\infty} P_{fast}\\big(10^{-(M+s)/10}\\big)\\,\\frac{e^{-s^2/2\\sigma^2}}{\\sqrt{2\\pi}\\,\\sigma}\\,ds$$
<p>evaluated by a trapezoid rule on a 0.2 dB grid of the local margin $u = M + s$ (the fast-fading outage drops from 1 to almost 0 within a few dB for a strong Rician component or several branches, an edge that a Gauss–Hermite rule with nodes about σ/2 apart misses by tens of percent). The combined margin is less than the sum of the two separate margins, because a deep multipath fade and a deep shadow seldom coincide.</p>`,
    },
    {
      title: 'Diversity',
      html: `<p>With $L$ receive branches that fade independently and have the same mean, combining makes deep fades much rarer (Goldsmith ch. 7):</p>
$$\\text{selection: } P_{out} = P_1(x)^L,\\qquad \\text{MRC (Rayleigh): } P_{out} = 1 - e^{-x}\\sum_{k=0}^{L-1}\\frac{x^k}{k!} = P(L, x)$$
<p>For Rician branches MRC gives a non-central $\\chi^2$ with $2L$ degrees of freedom, $\\sum_j \\mathrm{Pois}(j; LK)\\,P(L+j,(K+1)x)$. At small $x$ the outage falls as $x^L$, so the margin per nine drops from 10 dB to $10/L$ dB: two-branch MRC at 99.99 % needs about 18 dB instead of 40 dB. The margin is quoted per branch, the mean power on one antenna above the threshold.</p>
<p>Diversity antennas on one site see the same shadowing, so shadowing is applied to all branches together and diversity only removes the fast-fading part. Getting past shadowing needs macro-diversity: a second site.</p>`,
    },
    {
      title: 'How solve-for works',
      html: `<p>The outage is a monotone function of the margin. Solving for the fade margin solves $\\log P_{out}(M) = \\log(1-A)$ by Brent’s method on $-150\\ldots150$ dB, so a solved margin fed back reproduces the availability exactly. Solving for availability simply evaluates the model at the margin; an outage below 10⁻¹² is written back as 99.9999999999 %, so solving for the margin again still works. The optional budget margin (what your link budget gives) is compared with the margin needed: the spare margin and the availability that the budget really achieves are shown.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Choose the model from the path: Rayleigh for NLOS urban and indoor mobile links, Rician (K = 3–12 dB) for LOS links with scatter, log-normal for the location variability around a path-loss model.</li>
<li>Availability is a fraction of locations for a fixed user and a fraction of time for a moving one or a time-varying channel. Rain fading on microwave links has its own statistics (ITU-R P.530, P.837/P.838) that this page does not model.</li>
<li>Diversity gains assume uncorrelated branches: antennas a half wavelength or more apart in rich scatter, ten wavelengths or more on a base station, or orthogonal polarisations.</li>
<li>A margin computed here belongs to the threshold you used: a sensitivity for 10 % BLER is a different threshold from one for 1 % BER.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>T. S. Rappaport, <em>Wireless Communications: Principles and Practice</em>, 2nd ed., Prentice Hall, 2002, §4.9 (log-normal shadowing) and §5.6 (Rayleigh and Ricean distributions).</li>
<li>A. Goldsmith, <em>Wireless Communications</em>, Cambridge University Press, 2005, §2.7, §3.2.4, ch. 6 (outage) and ch. 7 (diversity).</li>
<li>M. K. Simon and M.-S. Alouini, <em>Digital Communication over Fading Channels</em>, 2nd ed., Wiley, 2005, §2.2 and ch. 9.</li>
<li>J. G. Proakis and M. Salehi, <em>Digital Communications</em>, 5th ed., McGraw-Hill, 2008, §2.3 (non-central chi-square, Marcum Q).</li>
<li>G. L. Stüber, <em>Principles of Mobile Communication</em>, 3rd ed., Springer, 2011, §2.4 (composite shadowing–fading).</li>
<li>W. H. Press et al., <em>Numerical Recipes</em>, 3rd ed., §4.7 (Gauss–Hermite quadrature) and §6.2 (erfc).</li>
</ol>`,
    },
  ],
};
