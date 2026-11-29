# Digital Filter Order — design notes

<!-- Read this before changing the calculator. Update it whenever you make a design choice.
     Version: the calculator's `version` in def.ts (SemVer: MAJOR.MINOR.PATCH). -->

**Id:** `signal/digital-filter-order` · **Version:** 0.1.0 · **Files:** `model.ts`, `def.ts`, `theory.ts`, `diagram.ts`, `index.ts`, `tests/calc-digital-filter-order.test.ts`

## Purpose and scope
Order estimates for a low-pass or high-pass digital filter spec (f_s, f_p, f_stop, R_p, A_s) for six designs at once —
FIR Kaiser window, FIR equiripple (Kaiser’s estimate), Butterworth, Chebyshev I/II, elliptic — with multiplies per
sample; solve the attenuation or the narrowest stopband edge an order reaches. Not covered: band-pass/band-stop specs,
coefficient design output, analog LC filters (Filter Designer, linked in the theory).

## Model and why
- FIR Kaiser window: δ = min(δp, δs), M = (A − 8)/(2.285Δω), β piecewise (O&S §7.5.3).
- FIR equiripple: Kaiser’s M = (−10 log δpδs − 13)/(2.324Δω) (O&S §7.7). harris’s A/(22Δf/f_s) as a table row only.
- IIR: bilinear with pre-warping Ω = tan(πf/f_s); k = Ω_p/Ω_s (HP: inverse), k1 = √[(10^(Rp/10) − 1)/(10^(As/10) − 1)];
  Butterworth ln(1/k1)/ln(1/k); Chebyshev acosh(1/k1)/acosh(1/k); elliptic K(k)K′(k1)/(K′(k)K(k1)) via AGM with the
  complementary modulus passed directly (no cancellation for k → 1 or k1 → 0).
- Graph responses: closed forms for Butterworth/Chebyshev; elliptic via R_N(w) with real Jacobi functions only
  (passband cd, transition 1/dn(y, k′), stopband by the reciprocal identity R(1/(kw)) = 1/(k1 R(w))), k refitted to the
  whole order by bisection on log k / log k′; Kaiser FIR from its actual taps (drawn up to order 6000).
- Solves for A_s / f_stop bisect the same exact-order formulas, so analysing the result returns the order.

## Deliberate choices — ask before changing
- R_p means peak-to-peak ripple (±δp) for FIR and the maximum passband loss for IIR — the conventions of the sources.
- High-pass FIR orders are rounded up to even (type I), also a typed order when solving A_s or f_stop; low-pass may be odd.
- Multiplies: FIR direct N + 1 (folded ⌈(N+1)/2⌉ in the table); IIR 5 per biquad + 3 for a first-order section.
- The Filter type select returns to the analysis (an order means something else per type, §5a). The Response select
  swaps f_p and f_stop when needed so switching LP ↔ HP never produces an edge error.
- Equiripple is not drawn on the response graph (no Parks–McClellan design implemented); noted on the page.
- Order field max 100 000; beyond that a specific error suggests multirate design.
- Defaults: 48 kHz, pass 4 kHz / stop 6 kHz, 0.5 dB / 60 dB, Kaiser FIR (87) — orders 87 / 54 / 19 / 9 / 6.

## Sources
- O&S 3rd ed. examples: Kaiser β = 5.653, M = 37; equiripple estimate 25.34; bilinear Butterworth N = 5.305 → 6 —
  from memory of the textbook (not re-read), all reproduced.
- Elliptic degree equation and R_N structure: Orfanidis lecture notes — from memory; the identities used were checked
  numerically (continuity at w = 1 and 1/k, stopband minimum exactly A_s).
- Independent Python: ε-form order formulas, K by trapezoid quadrature after t = e^x, elliptic R_N from its zeros/poles
  with cd by numerically inverted F: orders agree to 7e-14, R_N to 1e-12, A_s/f_stop solves to 1e-13 (240 points).

## Known limits and open items
- Only low-pass and high-pass. Band-pass/band-stop would need two transition bands (ask the user).
- FIR formulas are empirical; very narrow or very wide transitions are less accurate.
- No coefficient quantisation or group-delay figures.

## Review history
- (builder self-check) solving f_stop for an IIR type can never fail (k → 0 at f_s/2): the "too low at any edge"
  error exists for FIR only; tested with Kaiser.
- (review 2026-11-29) High-pass diagram: no visible stopband shading, stopband label over the passband, f_p label left of the f_stop tick, “0 Hz” read as a dB tick, f_stop label touching the footer (hp-dc, os-butter…). Fixed: shading ≥ 8 px, stopband text in the header, edge labels run away from each other, “0” only when no edge is near, taller drawing.
- (review 2026-11-29) Solving A_s / f_stop for a high-pass FIR with an odd order (87) used it as is; now uses the next even order (88) with a note.

## Changelog
- 0.1.0 (2026-11-29) — first release: six order estimates, multiplies per sample, A_s / f_stop for an order, responses vs mask.
