/**
 * Yagi–Uda design after NBS Technical Note 688 — pure model (no DOM), lengths in wavelengths unless stated.
 *
 * Source: P. P. Viezbicke, "Yagi Antenna Design", NBS Technical Note 688, U.S. Dept. of Commerce, Dec. 1976
 * (NIST: nvlpubs.nist.gov/nistpubs/Legacy/TN/nbstechnicalnote688.pdf). Measured at 400 MHz on a non-conducting
 * boom 3λ above ground, with a λ/2 folded-dipole driven element and the reflector 0.2λ behind it.
 *  - Table 1: optimised parasitic lengths for six boom lengths (0.4 … 4.2λ) at element diameter d/λ = 0.0085,
 *    director spacing and the measured gain over a half-wave dipole (typed from the scanned table, checked twice).
 *  - Fig. 9: element length vs d/λ (log axis) for directors (curves A–E) and reflectors (two curves).
 *  - Fig. 10: increase of every parasitic length vs boom diameter D/λ.
 *  - Sec. 4: the design procedure. Place the Table 1 lengths on the design curve; the curve value at the
 *    chosen d/λ is the first director; every other director lies the same distance further down the curve
 *    ("with a pair of dividers") as its Table 1 point lies from director 1's point; the reflector is read
 *    off its curve; finally the Fig. 10 boom correction is added to every parasitic element.
 *
 * The curves were digitised by the builder from a 400-dpi rendering of NIST's scan: the centre of each drawn
 * stroke row by row, calibrated on the axis ticks (residual 0.0002λ, 0.002 decade), corrected for the 0.1–0.15°
 * scan skew, gaps under the data circles bridged, then a 9-point moving average (0.1 decade). Estimated reading
 * accuracy ±0.0005λ (the stroke is 0.0005λ wide). Check: both worked examples of TN 688 Sec. 4 are reproduced
 * within 0.0015λ (the TN asks for a cut tolerance of 0.003λ).
 *
 * Two inconsistencies inside TN 688 (see NOTES.md): (1) Table 1's "design curve" row swaps B and C against the
 * figure's legend; the legend, the measured points and worked example 1 agree, so 0.8/1.2/3.2λ use curve C and
 * 2.2λ uses curve B. (2) For the 0.4λ design Table 1 lists a 0.424λ director at d/λ = 0.0085, but curve A (and the
 * measured point on it) gives 0.443λ; the page follows the curve, as the procedure says.
 */

export const C0 = 299_792_458;
/** dBd → dBi: TN 688 (Sec. 2) says its gains over a half-wave dipole are raised by 2.16 dB for an isotropic reference. */
export const DIPOLE_DBI = 2.16;

/** Uniform grid in u = log10(d/λ) for the Fig. 9 curves. */
export const U0 = -3;
export const DU = 0.0125;
/**
 * Aspect of the printed Fig. 9, for the "pair of dividers": one decade of d/λ on the paper is as long as
 * 0.09907λ of element length (1454.5 px per decade against 14681 px per λ on the 400-dpi scan).
 */
export const PAPER_PER_DECADE = 0.09907;
/** How far (in the paper metric, λ) a transposed director may run past the drawn end of its curve before the page refuses it. */
export const EXTRAPOLATE = 0.002;

export type CurveId = 'R_ABCE' | 'R_D' | 'A' | 'B' | 'C' | 'D';
/** Fig. 9 curves on the u grid; `end` is the drawn end of the curve when it falls between grid points. */
export const CURVES: Record<CurveId, { L: number[]; end?: [number, number] }> = {
  R_ABCE: { L: [.4910, .4909, .4908, .4906, .4905, .4904, .4903, .4902, .4901, .4899, .4898, .4897, .4895, .4894, .4893, .4892, .4890, .4889, .4888, .4886, .4885, .4884, .4883, .4881, .4880, .4879, .4877, .4876, .4875, .4873, .4872, .4870, .4869, .4868, .4867, .4865, .4864, .4863, .4861, .4860, .4859, .4857, .4856, .4855, .4853, .4852, .4851, .4849, .4848, .4847, .4845, .4844, .4843, .4842, .4840, .4839, .4838, .4836, .4835, .4834, .4833, .4831, .4830, .4829, .4827, .4826, .4825, .4824, .4822, .4821, .4819, .4818, .4817, .4815, .4814, .4812, .4811, .4810, .4808, .4807, .4805, .4804, .4803, .4801, .4800, .4799, .4797, .4796, .4795, .4793, .4792, .4791, .4789, .4788, .4786, .4785, .4784, .4782, .4781, .4780, .4778, .4777, .4776, .4774, .4773, .4772, .4771, .4769, .4768, .4767, .4765, .4764, .4763, .4761, .4760, .4759, .4757, .4756, .4755] },
  R_D: { L: [.4849, .4848, .4846, .4845, .4844, .4842, .4841, .4840, .4838, .4837, .4836, .4834, .4833, .4832, .4830, .4829, .4828, .4826, .4825, .4824, .4822, .4821, .4819, .4818, .4817, .4815, .4814, .4813, .4812, .4810, .4809, .4807, .4806, .4805, .4803, .4802, .4801, .4799, .4798, .4797, .4795, .4794, .4793, .4792, .4790, .4789, .4788, .4786, .4785, .4784, .4783, .4781, .4780, .4778, .4777, .4776, .4774, .4773, .4772, .4770, .4769, .4768, .4766, .4765, .4764, .4763, .4761, .4760, .4758, .4757, .4756, .4754, .4753, .4752, .4750, .4749, .4748, .4746, .4745, .4744, .4743, .4741, .4740, .4738, .4737, .4736, .4734, .4733, .4731, .4730, .4728, .4727, .4725, .4724, .4723, .4721, .4720, .4718, .4717, .4716, .4714, .4713, .4711, .4710, .4709, .4707, .4706, .4704, .4703, .4702, .4700, .4699, .4697, .4696, .4694, .4693, .4692, .4690, .4689] },
  A: { L: [.4635, .4634, .4633, .4633, .4632, .4631, .4631, .4630, .4629, .4628, .4627, .4626, .4625, .4623, .4622, .4621, .4619, .4618, .4616, .4615, .4613, .4612, .4610, .4608, .4606, .4604, .4602, .4600, .4598, .4596, .4593, .4591, .4588, .4586, .4583, .4581, .4578, .4575, .4573, .4570, .4567, .4564, .4561, .4558, .4554, .4551, .4548, .4544, .4541, .4537, .4534, .4530, .4526, .4522, .4519, .4515, .4511, .4506, .4502, .4498, .4494, .4490, .4485, .4481, .4476, .4472, .4467, .4462, .4458, .4453, .4448, .4443, .4438, .4432, .4427, .4422, .4416, .4411, .4405, .4399, .4394, .4388, .4382, .4377, .4371, .4365, .4359, .4353, .4346, .4340, .4333, .4327, .4320, .4313, .4307, .4299, .4292, .4285, .4278, .4271, .4264, .4256, .4249, .4241, .4234, .4226, .4219, .4211, .4203, .4195, .4187, .4179, .4171, .4162, .4154, .4146, .4137, .4129, .4120, .4111, .4102, .4093, .4084, .4075, .4066, .4057, .4048, .4038, .4029, .4019, .4010, .4000, .3991], end: [-1.34679, 0.3989] },
  B: { L: [.4586, .4585, .4583, .4582, .4580, .4579, .4577, .4575, .4574, .4572, .4571, .4569, .4567, .4565, .4563, .4561, .4559, .4556, .4554, .4552, .4550, .4547, .4545, .4542, .4539, .4537, .4534, .4531, .4528, .4525, .4522, .4519, .4516, .4513, .4510, .4506, .4503, .4500, .4496, .4492, .4489, .4485, .4481, .4477, .4473, .4470, .4466, .4462, .4458, .4454, .4449, .4445, .4441, .4436, .4431, .4426, .4422, .4417, .4412, .4407, .4402, .4397, .4391, .4386, .4381, .4375, .4370, .4364, .4358, .4353, .4347, .4341, .4335, .4328, .4322, .4316, .4310, .4303, .4297, .4290, .4284, .4278, .4271, .4264, .4258, .4251, .4244, .4237, .4230, .4223, .4216, .4209, .4201, .4194, .4187, .4179, .4171, .4164, .4156, .4148, .4141, .4133, .4125, .4117, .4109, .4101, .4093, .4084, .4076, .4068, .4060, .4051, .4043, .4035, .4026, .4018, .4009, .4000, .3992, .3983, .3973, .3964, .3955, .3945, .3936, .3926, .3916, .3907, .3898, .3888], end: [-1.37882, 0.3884] },
  C: { L: [.4558, .4556, .4554, .4552, .4551, .4549, .4547, .4545, .4543, .4542, .4540, .4538, .4536, .4534, .4532, .4530, .4528, .4525, .4523, .4521, .4518, .4516, .4514, .4511, .4508, .4506, .4503, .4500, .4497, .4494, .4491, .4488, .4485, .4482, .4479, .4475, .4472, .4468, .4465, .4461, .4457, .4454, .4450, .4446, .4442, .4439, .4435, .4431, .4427, .4423, .4418, .4414, .4410, .4405, .4400, .4395, .4391, .4386, .4381, .4376, .4371, .4366, .4360, .4355, .4350, .4344, .4339, .4333, .4328, .4322, .4316, .4310, .4304, .4298, .4292, .4286, .4280, .4274, .4268, .4261, .4255, .4248, .4242, .4235, .4228, .4221, .4214, .4208, .4200, .4193, .4186, .4179, .4171, .4164, .4157, .4149, .4142, .4134, .4127, .4119, .4112, .4104, .4096, .4088, .4080, .4072, .4064, .4055, .4047, .4039, .4030, .4022, .4013, .4005, .3996, .3988, .3979, .3970, .3961, .3953, .3944, .3935, .3926, .3917, .3908, .3898, .3889, .3879, .3869, .3860, .3851], end: [-1.37059, 0.3848] },
  D: { L: [.4514, .4512, .4511, .4509, .4508, .4506, .4505, .4503, .4502, .4501, .4499, .4497, .4496, .4494, .4492, .4490, .4488, .4486, .4484, .4482, .4480, .4478, .4475, .4473, .4470, .4467, .4465, .4462, .4459, .4456, .4452, .4449, .4446, .4443, .4439, .4435, .4432, .4428, .4425, .4421, .4417, .4413, .4409, .4405, .4401, .4397, .4392, .4388, .4384, .4380, .4375, .4371, .4366, .4362, .4357, .4352, .4347, .4342, .4338, .4333, .4328, .4322, .4317, .4312, .4306, .4301, .4295, .4290, .4284, .4278, .4273, .4266, .4260, .4254, .4248, .4242, .4235, .4229, .4222, .4216, .4209, .4202, .4196, .4189, .4182, .4175, .4168, .4160, .4153, .4146, .4139, .4131, .4124, .4116, .4109, .4101, .4093, .4086, .4078, .4070, .4062, .4054, .4046, .4037, .4029, .4021, .4013, .4004, .3996, .3987, .3979, .3970, .3961, .3953, .3944, .3935, .3926, .3917, .3908, .3898, .3889, .3880, .3870, .3861, .3851, .3842, .3832, .3822, .3812, .3802, .3792, .3782], end: [-1.35853, 0.3780] },
};

/** Fig. 10: increase of every parasitic element, in λ, at boom D/λ = 0, 0.001, … 0.040. */
export const BOOM = [.00000, .00048, .00099, .00150, .00210, .00273, .00344, .00415, .00489, .00566, .00644, .00723, .00801, .00879, .00957, .01035, .01113, .01191, .01269, .01348, .01425, .01503, .01581, .01659, .01736, .01814, .01893, .01971, .02049, .02127, .02205, .02283, .02360, .02439, .02516, .02594, .02672, .02750, .02829, .02908, .02987];

export type DesignKey = '0.4' | '0.8' | '1.2' | '2.2' | '3.2' | '4.2';

export interface TnDesign {
  /** boom length, reflector to last director, λ */
  boom: number;
  /** Table 1 director lengths at d/λ = 0.0085, λ (1st … last) */
  directors: number[];
  /** Table 1 reflector length, λ */
  reflector: number;
  /** spacing driven element → D1 and between directors, λ */
  spacing: number;
  /** measured gain over a half-wave dipole, dB */
  gainDbd: number;
  /** design curve actually used (Fig. 9 legend) */
  curve: 'A' | 'B' | 'C' | 'D';
  /** what Table 1's own "design curve" row says */
  tableCurve: string;
  /** 3-dB beamwidths and front-to-back ratio stated in the TN text (Sec. 3.6), where given */
  measured?: { e: number; h: number; fb: number };
}

/** NBS TN 688 Table 1 (spacing reflector–driven element 0.2λ in every design). */
export const DESIGNS: Record<DesignKey, TnDesign> = {
  '0.4': { boom: 0.4, directors: [0.424], reflector: 0.482, spacing: 0.2, gainDbd: 7.1, curve: 'A', tableCurve: 'A', measured: { e: 57, h: 72, fb: 8 } },
  '0.8': { boom: 0.8, directors: [0.428, 0.424, 0.428], reflector: 0.482, spacing: 0.2, gainDbd: 9.2, curve: 'C', tableCurve: 'B', measured: { e: 48, h: 56, fb: 15 } },
  '1.2': { boom: 1.2, directors: [0.428, 0.42, 0.42, 0.428], reflector: 0.482, spacing: 0.25, gainDbd: 10.2, curve: 'C', tableCurve: 'B' },
  '2.2': { boom: 2.2, directors: [0.432, 0.415, 0.407, 0.398, 0.39, 0.39, 0.39, 0.39, 0.398, 0.407], reflector: 0.482, spacing: 0.2, gainDbd: 12.25, curve: 'B', tableCurve: 'C' },
  '3.2': { boom: 3.2, directors: [0.428, 0.42, 0.407, 0.398, 0.394, 0.39, 0.386, 0.386, 0.386, 0.386, 0.386, 0.386, 0.386, 0.386, 0.386], reflector: 0.482, spacing: 0.2, gainDbd: 13.4, curve: 'C', tableCurve: 'B' },
  '4.2': { boom: 4.2, directors: [0.424, 0.424, 0.42, 0.407, 0.403, 0.398, 0.394, 0.39, 0.39, 0.39, 0.39, 0.39, 0.39], reflector: 0.475, spacing: 0.308, gainDbd: 14.2, curve: 'D', tableCurve: 'D' },
};
export const DESIGN_KEYS = Object.keys(DESIGNS) as DesignKey[];
/** Element diameter of Table 1, d/λ. */
export const TABLE_DL = 0.0085;
export const REFLECTOR_SPACING = 0.2;

/** A Fig. 9 curve as a polyline in (u, L) with the cumulative paper arc length at each vertex. */
interface Poly {
  u: number[];
  L: number[];
  s: number[];
}
const POLY = new Map<CurveId, Poly>();
function poly(id: CurveId): Poly {
  let p = POLY.get(id);
  if (p) return p;
  const c = CURVES[id];
  const u = c.L.map((_, i) => U0 + DU * i);
  const L = [...c.L];
  if (c.end) {
    u.push(c.end[0]);
    L.push(c.end[1]);
  }
  const s = [0];
  for (let i = 1; i < u.length; i++) s.push(s[i - 1] + Math.hypot((u[i] - u[i - 1]) * PAPER_PER_DECADE, L[i] - L[i - 1]));
  p = { u, L, s };
  POLY.set(id, p);
  return p;
}

/** Domain of a curve in d/λ. */
export function curveRange(id: CurveId): [number, number] {
  const p = poly(id);
  return [10 ** p.u[0], 10 ** p.u[p.u.length - 1]];
}

function seg(xs: number[], x: number): number {
  let i = 0;
  while (i < xs.length - 2 && x > xs[i + 1]) i++;
  return i;
}

/** Element length (λ) on a curve at d/λ; null outside the drawn range. */
export function curveL(id: CurveId, dl: number): number | null {
  const p = poly(id);
  const u = Math.log10(dl);
  if (!(u >= p.u[0] - 1e-9 && u <= p.u[p.u.length - 1] + 1e-9)) return null;
  const i = seg(p.u, u);
  const t = (u - p.u[i]) / (p.u[i + 1] - p.u[i]);
  return p.L[i] + (p.L[i + 1] - p.L[i]) * t;
}

/** Paper arc length from the start of the curve to the point at u. */
function arcAt(p: Poly, u: number): number {
  const i = seg(p.u, u);
  const t = (u - p.u[i]) / (p.u[i + 1] - p.u[i]);
  return p.s[i] + (p.s[i + 1] - p.s[i]) * t;
}

/** Paper arc length to the point where the curve has length L (curves fall monotonically); null if L is off the curve. */
function arcOfL(p: Poly, L: number): number | null {
  for (let i = 0; i < p.L.length - 1; i++) {
    if ((p.L[i] - L) * (p.L[i + 1] - L) <= 0 && p.L[i] !== p.L[i + 1]) {
      const t = (p.L[i] - L) / (p.L[i] - p.L[i + 1]);
      return p.s[i] + (p.s[i + 1] - p.s[i]) * t;
    }
  }
  return null;
}

/** Point at paper arc length s: (u, L). Past the drawn end the last segment is continued (caller limits it). */
function pointAt(p: Poly, s: number): { u: number; L: number } {
  const n = p.s.length;
  const i = s >= p.s[n - 1] ? n - 2 : seg(p.s, s);
  const t = (s - p.s[i]) / (p.s[i + 1] - p.s[i]);
  return { u: p.u[i] + (p.u[i + 1] - p.u[i]) * t, L: p.L[i] + (p.L[i + 1] - p.L[i]) * t };
}

/** Fig. 10 boom correction (λ) at D/λ; null above 0.04 (end of the graph). */
export function boomCorrection(Dl: number): number | null {
  if (!(Dl >= 0) || Dl > 0.04 + 1e-12) return null;
  const x = Dl / 0.001;
  const i = Math.min(Math.floor(x), BOOM.length - 2);
  return BOOM[i] + (BOOM[i + 1] - BOOM[i]) * (x - i);
}

export interface Transposed {
  /** uncompensated director lengths, λ */
  directors: number[];
  /** equivalent d/λ of each director's point on the curve (for the graph) */
  dlAt: number[];
  /** uncompensated reflector length, λ */
  reflector: number;
  /** paper distance the last director ran past the drawn end of its curve (0 if none) */
  overrun: number;
}

/**
 * TN 688 Sec. 4 steps 1–4 at element diameter d/λ: null when d/λ is off the curves or a director would run
 * further than EXTRAPOLATE past the end of the design curve.
 */
export function transpose(key: DesignKey, dl: number): Transposed | null {
  const d = DESIGNS[key];
  const p = poly(d.curve);
  const u = Math.log10(dl);
  const uEnd = p.u[p.u.length - 1];
  if (!(u >= p.u[0] - 1e-9 && u <= uEnd + 1e-9)) return null;
  const refl = curveL(key === '4.2' ? 'R_D' : 'R_ABCE', dl);
  if (refl == null) return null;
  const s0 = arcAt(p, u);
  const s1 = arcOfL(p, d.directors[0]);
  if (s1 == null) return null;
  const out: number[] = [];
  const dlAt: number[] = [];
  let overrun = 0;
  for (const Li of d.directors) {
    const si = arcOfL(p, Li);
    if (si == null) return null;
    const s = s0 + Math.max(si - s1, 0);
    const over = s - p.s[p.s.length - 1];
    if (over > EXTRAPOLATE) return null;
    overrun = Math.max(overrun, over, 0);
    const q = pointAt(p, s);
    out.push(q.L);
    dlAt.push(10 ** q.u);
  }
  return { directors: out, dlAt, reflector: refl, overrun };
}

/** Largest d/λ for which `transpose` still succeeds (bisection on the curve's domain). */
export function maxElementDl(key: DesignKey): number {
  const p = poly(DESIGNS[key].curve);
  let lo = p.u[0];
  let hi = p.u[p.u.length - 1];
  if (transpose(key, 10 ** hi)) return 10 ** hi;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (transpose(key, 10 ** m)) lo = m;
    else hi = m;
  }
  return 10 ** lo;
}

/** Shortest TN 688 design whose measured gain reaches `dbd`, or null. */
export function designForGain(dbd: number): DesignKey | null {
  return DESIGN_KEYS.find((k) => DESIGNS[k].gainDbd >= dbd - 1e-9) ?? null;
}
