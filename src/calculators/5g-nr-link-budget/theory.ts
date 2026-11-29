import type { TheoryContent } from '@/core/calc/types';

export const theory: TheoryContent = {
  intro: {
    title: '5G NR link budget — how this calculator works',
    lead:
      'This page builds a cell-edge link budget for a 5G NR carrier: the numerology and channel bandwidth give the resource-block count and the receiver noise, the 3GPP TR 38.901 path-loss models (UMa, UMi-Street Canyon, RMa, InH-Office, LOS or NLOS) give the median loss, a shadow-fading margin sets the edge reliability, and the result is the SINR at the cell edge, the maximum allowable path loss and an estimated throughput. It also solves for the largest cell radius that meets a target SINR.',
  },
  sections: [
    {
      title: 'Numerology, bandwidth and noise',
      html: `<p>NR uses subcarrier spacings $\\Delta f = 15\\cdot2^{\\mu}$ kHz. For a channel bandwidth the maximum number of resource blocks $N_{RB}$ (12 subcarriers each) is tabulated in TS 38.101-1/-2 Table 5.3.2-1, e.g. 273 RB at 30 kHz in 100 MHz. The occupied bandwidth and the receiver noise are</p>
$$B = N_{RB}\\cdot 12\\cdot\\Delta f,\\qquad N = -173.98\\ \\text{dBm/Hz} + 10\\log_{10}B + NF$$
<p>The transmit power is spread evenly over all $N_{RB}$ resource blocks, so the signal-to-noise ratio does not depend on the bandwidth chosen for the same power spectral density, only on the total power.</p>`,
    },
    {
      title: 'Path loss: TR 38.901 §7.4.1',
      html: `<p>The models are fits to measurements, with $f_c$ in GHz and distances in metres; $d_{3D} = \\sqrt{d_{2D}^2 + (h_{BS}-h_{UT})^2}$. Urban macro LOS, for example, has two slopes around an effective breakpoint:</p>
$$PL_{UMa\\text{-}LOS} = \\begin{cases}28.0 + 22\\log_{10} d_{3D} + 20\\log_{10} f_c & d_{2D} \\le d'_{BP}\\\\ 28.0 + 40\\log_{10} d_{3D} + 20\\log_{10} f_c - 9\\log_{10}\\big(d'^2_{BP} + (h_{BS}-h_{UT})^2\\big) & d_{2D} > d'_{BP}\\end{cases}$$
$$d'_{BP} = \\frac{4\\,(h_{BS}-h_E)(h_{UT}-h_E)\\,f_c}{c},\\quad h_E = 1\\ \\text{m},\\ c = 3.0\\cdot10^8\\ \\text{m/s}$$
<p>NLOS is the larger of the LOS loss and its own fit, e.g. $PL'_{UMa\\text{-}NLOS} = 13.54 + 39.08\\log_{10} d_{3D} + 20\\log_{10} f_c - 0.6(h_{UT}-1.5)$. UMi-Street Canyon has the same structure with its own constants; RMa uses $d_{BP} = 2\\pi h_{BS}h_{UT}f_c/c$ and a building-height and street-width correction; InH-Office is a single slope in $d_{3D}$. The page uses the non-optional formulas of Table 7.4.1-1 and its shadow-fading standard deviations (4/6 dB UMa, 4/7.82 dB UMi, 4–6/8 dB RMa, 3/8.03 dB InH for LOS/NLOS).</p>
<p>Validity (table and its notes): 0.5–100 GHz (RMa to 30 GHz); $d_{2D}$ 10 m–5 km (RMa LOS to 10 km); InH $d_{3D}$ 1–150 m; UMa/UMi $h_{UT}$ 1.5–22.5 m with $h_{BS}$ = 25 m / 10 m; RMa $h_{BS}$ 10–150 m, $h_{UT}$ 1–10 m, $h$ and $W$ 5–50 m. Outside these the page still computes and warns. For UMa with $h_{UT} \\ge 13$ m the standard draws $h_E$ at random; the page keeps 1 m.</p>`,
    },
    {
      title: 'Cell-edge SINR and MAPL',
      html: `<p>The budget subtracts a shadow-fading margin $M_{SF} = \\sigma_{SF}\\,Q^{-1}(1-P_{edge})$ for the chosen edge reliability (1.28σ at 90 %) and adds an interference margin $M_I$ as a rise of the noise floor:</p>
$$\\text{SINR} = P_{tx} - L_{feeder} + G_{tx} + G_{rx} - L_{body} - L_{pen} - L_o - PL(d) - M_{SF} - (N + M_I)$$
<p>The maximum allowable path loss is the $PL$ that gives exactly the target SINR. Solving for the cell radius finds the distance where $PL(d)$ reaches it, by Brent’s method on $\\log d$ (the loss rises monotonically with distance in every scenario).</p>`,
    },
    {
      title: 'Throughput: peak rate and estimate',
      html: `<p>TS 38.306 §4.1.2 gives the approximate maximum data rate of a carrier:</p>
$$R = 10^{-6}\\, v\\, Q_m\\, f\\, R_{max}\\,\\frac{12\\,N_{RB}}{T_s^{\\mu}}\\,(1-OH)\\ \\text{Mbit/s},\\quad R_{max} = \\tfrac{948}{1024},\\ T_s^{\\mu} = \\frac{10^{-3}}{14\\cdot2^{\\mu}}$$
<p>with $v$ layers, modulation order $Q_m$, scaling factor $f$ and overhead $OH$ = 0.14 (FR1 DL), 0.18 (FR2 DL), 0.08 (FR1 UL), 0.10 (FR2 UL). Four layers of 256-QAM in 273 RB at 30 kHz give 2.34 Gbit/s.</p>
<p>The <em>estimate</em> replaces the peak bits per resource element $Q_m R_{max}$ by an attenuated, truncated Shannon bound (TR 36.942 Annex A.1): $\\eta = \\min(\\alpha\\log_2(1+\\text{SINR}),\\ \\eta_{max})$ and zero below −10 dB, with $\\alpha$ = 0.6 for the downlink and 0.4 for the uplink and SINR_min = −10 dB as in the TR 36.942 baseline. The ceiling $\\eta_{max}$ is where this page departs from that table: by default it is the NR peak $Q_m R_{max}$ (7.41 bit per resource element for 256-QAM), because NR link adaptation goes beyond the LTE-era 64-QAM 4/5 the table assumed; the table’s own Thru_MAX (4.4 bit/s/Hz downlink, 2.0 uplink) can be chosen instead. It is a quick estimate of what link adaptation reaches at the edge SINR: it ignores the TDD split, scheduling, HARQ and rank adaptation, and it applies the edge SINR to every layer.</p>`,
    },
    {
      title: 'Practical notes',
      html: `<ul>
<li>Choose LOS or NLOS deliberately: the LOS probability of TR 38.901 §7.4.2 is not applied. At 500 m in UMa at 3.5 GHz the NLOS loss is about 30 dB above the LOS loss.</li>
<li>Indoor users from an outdoor cell need the building-entry loss (TR 38.901 §7.4.3): about 10–15 dB for the low-loss model and 20–30 dB with IRR glass and concrete at 3.5 GHz, more at mmWave.</li>
<li>The uplink usually limits coverage: a 23 dBm UE against a 49 dBm gNB. In practice the UE is scheduled on fewer resource blocks at the cell edge, which this page does not model; reduce the bandwidth to see the effect.</li>
<li>Massive-MIMO gains belong in the gNB antenna gain (beam gain towards the UE), not in the layers.</li>
</ul>`,
    },
    {
      title: 'References',
      html: `<ol>
<li>3GPP TR 38.901 V19.5.0 (2026-09), <em>Study on channel model for frequencies from 0.5 to 100 GHz</em>, §7.4.1 Table 7.4.1-1, §7.4.3.</li>
<li>3GPP TS 38.101-1 / TS 38.101-2 V20.1.0 (2026-09), Table 5.3.2-1 (maximum transmission bandwidth configuration).</li>
<li>3GPP TS 38.306 V19.4.0 (2026-09), <em>NR; User Equipment (UE) radio access capabilities</em>, §4.1.2.</li>
<li>3GPP TR 36.942 V19.0.0 (2025-09), <em>E-UTRA; Radio Frequency (RF) system scenarios</em>, Annex A.1 (Table A.1, A.2).</li>
<li>3GPP TS 38.211, <em>NR; Physical channels and modulation</em>, §4.2–4.3 (numerology, frame structure).</li>
</ol>`,
    },
  ],
};
