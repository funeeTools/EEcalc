import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: 'BER vs SNR — how this calculator works',
    lead:
      'In additive white Gaussian noise the error rate of a digital modulation depends only on the received energy per bit over the noise density, E_b/N₀. This page gives the bit and symbol error rates of the common uncoded modulations with the exact expression wherever one exists, converts between E_b/N₀, E_s/N₀ and the SNR in a bandwidth, finds the E_b/N₀ a target error rate needs, and compares the result with the Shannon limit.',
  },
  sections: [
    {
      title: 'Energy per bit and SNR',
      html: `<p>With $k = \\log_2 M$ bits per symbol and symbol rate $R_s = R_b/k$,</p>
$$\\frac{E_s}{N_0} = k\\,\\frac{E_b}{N_0}, \\qquad \\mathrm{SNR}_B = \\frac{S}{N_0B} = \\frac{E_s}{N_0}\\,\\frac{R_s}{B}$$
<p>A root-raised-cosine matched filter has a noise bandwidth of exactly $R_s$, where the SNR equals $E_s/N_0$; the occupied bandwidth is $(1 + \\alpha)R_s$, so an SNR measured over the whole signal is $10\\log_{10}(1 + \\alpha)$ dB lower. Orthogonal BFSK with tones $R_s$ apart is taken to occupy $2R_s$ (Sklar §9.4).</p>`,
    },
    {
      title: 'Error rates',
      html: `<p>With $Q(x) = \\tfrac12\\operatorname{erfc}(x/\\sqrt2)$ and $\\gamma_b = E_b/N_0$, $\\gamma_s = E_s/N_0$ (Proakis &amp; Salehi, <i>Digital Communications</i>, §4.3–4.6; Sklar §4.7–4.9):</p>
<ul><li><b>BPSK, QPSK (Gray):</b> $P_b = Q(\\sqrt{2\\gamma_b})$ exactly; QPSK symbols $P_s = 2Q(\\sqrt{\\gamma_s}) - Q^2(\\sqrt{\\gamma_s})$.</li>
<li><b>M-PSK:</b> $P_s = \\frac1\\pi\\int_0^{(M-1)\\pi/M}\\exp\\left(-\\frac{\\gamma_s\\sin^2(\\pi/M)}{\\sin^2\\phi}\\right)d\\phi$ exactly (Craig 1991). The bit error rate is exact too: the probability that the received phase falls $j$ sectors away follows from $P(\\psi &lt; \\theta &lt; \\pi) = \\frac1{2\\pi}\\int_0^{\\pi-\\psi}\\exp(-\\gamma_s\\sin^2\\psi/\\sin^2\\phi)\\,d\\phi$ (Pawula, Rice &amp; Roberts 1982), weighted by the mean Gray-code distance of symbols $j$ apart. The familiar $P_b \\approx P_s/k$ is its high-SNR limit.</li>
<li><b>Square M-QAM (16, 64, 256, 1024):</b> $P_s = 1 - (1 - P_{\\sqrt M})^2$, $P_{\\sqrt M} = 2(1 - 1/\\sqrt M)\\,Q\\left(\\sqrt{3\\gamma_s/(M - 1)}\\right)$ exactly. Each rail is a Gray-coded $\\sqrt M$-level PAM, and the bit errors are summed over the Gaussian probabilities of landing in each decision interval, which equals the closed form of Cho &amp; Yoon (2002).</li>
<li><b>Cross QAM (32, 128, 512):</b> $P_s \\le 1 - \\left(1 - 2Q\\left(\\sqrt{3\\gamma_s/(M - 1)}\\right)\\right)^2$ (Proakis &amp; Salehi), tight at low error rates; $P_b \\approx P_s/k$.</li>
<li><b>Orthogonal BFSK:</b> coherent $P_b = Q(\\sqrt{\\gamma_b})$; non-coherent $P_b = \\tfrac12 e^{-\\gamma_b/2}$.</li>
<li><b>DBPSK:</b> $P_b = \\tfrac12 e^{-\\gamma_b}$.</li>
<li><b>OOK</b> ($E_b$ the mean energy per bit, half the on-bit energy): coherent $P_b = Q(\\sqrt{\\gamma_b})$. With envelope detection the off bits give a Rayleigh envelope and the on bits a Rician one; with on-amplitude $a = 2\\sqrt{\\gamma_b}$ (noise σ = 1) and threshold $b$, $P_b = \\tfrac12[e^{-b^2/2} + 1 - Q_1(a, b)]$, where $Q_1$ is Marcum’s Q function. The optimum threshold satisfies $I_0(ab) = e^{a^2/2}$; both are evaluated numerically here.</li></ul>`,
    },
    {
      title: 'Solving for a target error rate',
      html: `<p>Type a target bit error rate and press ◎ on $E_b/N_0$, $E_s/N_0$ or the SNR. The page finds the $E_b/N_0$ at which the error rate equals the target by Brent’s method on $\\ln P_b$ between −60 and 80 dB (every curve falls monotonically), then converts it to the other two forms. With the bit error rate as the unknown, the SNR form you type is the input and the other two are computed.</p>`,
    },
    {
      title: 'Shannon limit',
      html: `<p>A channel of bandwidth $B$ carries at most $C = B\\log_2(1 + S/N)$. At spectral efficiency $\\eta = R_b/B$ this needs</p>
$$\\frac{E_b}{N_0} \\ge \\frac{2^\\eta - 1}{\\eta}$$
<p>which falls to $\\ln 2 = -1.59$ dB as $\\eta \\to 0$ (Shannon 1948). The gap between the uncoded curve at the target and this limit is the most any error-correcting code could win: about 11–12 dB at $10^{-6}$ for BPSK and QPSK, of which modern LDPC and turbo codes recover all but about 1 dB. The bandwidth-efficiency graph places each modulation at the $E_b/N_0$ it needs for the operating error rate (Sklar §9.4).</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul><li>These are ideal curves: real modems lose about 1–3 dB to imperfect carrier and timing recovery, phase noise, filtering and quantisation (the implementation margin).</li>
<li>Fading channels need far more SNR at low error rates (an average-SNR Rayleigh channel falls only as $1/\\bar\\gamma$); use diversity or coding there.</li>
<li>Differential and non-coherent detection avoid a carrier-phase reference at a cost of about 1 dB (DBPSK) to 3–4 dB (non-coherent BFSK) at $10^{-6}$.</li>
<li>Error rates below about $10^{-12}$ cannot be measured in practice and are shown for the shape of the curve only.</li></ul>`,
    },
    {
      title: 'References',
      html: `<ul><li>J. G. Proakis, M. Salehi, <i>Digital Communications</i>, 5th ed., McGraw-Hill, 2008, §4.3 (PSK, QAM), §4.5 (orthogonal signals), §4.6 (non-coherent and differential detection), §6.5 (channel capacity).</li>
<li>B. Sklar, <i>Digital Communications: Fundamentals and Applications</i>, 2nd ed., Prentice Hall, 2001, §4.7–4.9 and §9.4 (bandwidth-efficiency plane).</li>
<li>J. W. Craig, “A new, simple and exact result for calculating the probability of error for two-dimensional signal constellations,” <i>IEEE MILCOM</i>, 1991.</li>
<li>R. F. Pawula, S. O. Rice, J. H. Roberts, “Distribution of the phase angle between two vectors perturbed by Gaussian noise,” <i>IEEE Trans. Commun.</i> 30(8), 1982.</li>
<li>K. Cho, D. Yoon, “On the general BER expression of one- and two-dimensional amplitude modulations,” <i>IEEE Trans. Commun.</i> 50(7), 2002.</li>
<li>C. E. Shannon, “A mathematical theory of communication,” <i>Bell Syst. Tech. J.</i> 27, 1948.</li></ul>`,
    },
  ],
};
