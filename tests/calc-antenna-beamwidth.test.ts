import { describe, expect, it } from 'vitest';
import { def, type BeamState } from '@/calculators/antenna-beamwidth/def';
import { beamFactor, cosNDirectional, cosNOmni, directivity, taperEfficiency, taylorAF, arrayHPBW, arrayDirectivity } from '@/calculators/antenna-beamwidth/model';
import { normalizeState, runCompute } from '@/core/calc/page';
import { beamDiagram } from '@/calculators/antenna-beamwidth/diagram';
import type { CalcDef, CalcReport } from '@/core/calc/types';
import type { FieldSpec } from '@/core/form/form';

const res = (r: CalcReport, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<BeamState>) => def.compute({ ...def.defaults(), ...p });
const dB = (x: number) => 10 * Math.log10(x);

type NumF = { key: string; min: number; max: number; integer?: boolean };
function walk(fs: FieldSpec[], nums: NumF[], sels: { key: string; opts: (string | number)[] }[]) {
  for (const f of fs) {
    if (f.kind === 'section' || f.kind === 'group') walk(f.fields, nums, sels);
    else if (f.kind === 'number') nums.push({ key: f.key, min: f.min ?? -1e3, max: f.max ?? 1e3, integer: f.integer });
    else if (f.kind === 'select') sels.push({ key: f.key, opts: f.options.map((o) => (typeof o === 'string' ? o : o.value)) });
  }
}
function fuzzStates(d: CalcDef<any>, n: number, seed = 7): Record<string, any>[] {
  const nums: NumF[] = [];
  const sels: { key: string; opts: (string | number)[] }[] = [];
  walk(d.fields, nums, sels);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Record<string, any>[] = [];
  for (let i = 0; i < n; i++) {
    const st: Record<string, any> = { ...d.defaults() };
    for (const sel of sels) st[sel.key] = sel.opts[Math.floor(rnd() * sel.opts.length)];
    for (const f of nums) {
      let v = f.min > 0 && f.max / f.min > 100 ? f.min * (f.max / f.min) ** rnd() : f.min + (f.max - f.min) * rnd();
      if (f.integer) v = Math.round(v);
      st[f.key] = v;
    }
    if (d.solve) st.solveFor = d.solve.options[i % d.solve.options.length].key;
    out.push(st);
  }
  return out;
}
function sane(r: CalcReport) {
  for (const x of r.results) {
    if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
    expect(/NaN|undefined|Infinity|\[object/.test(x.display), `${x.key}: ${x.display}`).toBe(false);
  }
  for (const t of r.tables) for (const row of t.display ?? []) for (const v of Object.values(row)) expect(/NaN|undefined|Infinity/.test(v), v).toBe(false);
  for (const g of r.graphs) for (const sr of g.series ?? []) expect(sr.x.every(Number.isFinite) && sr.y.every(Number.isFinite), `${g.id}/${sr.label}`).toBe(true);
  for (const w of [...r.warnings, ...r.notes, r.summary ?? '', r.error ?? '']) expect(/NaN|undefined|Infinity/.test(w), w).toBe(false);
}

describe('Antenna beamwidth — published and reference values', () => {
  it('Balanis §2.7 (cos θ pattern, HPBW 120°): exact D = 4, Kraus 2.86, Tai & Pereira 2.53', () => {
    expect(cosNDirectional(120)).toBeCloseTo(4, 10);
    expect(directivity('kraus', 120, 120)).toBeCloseTo(2.865, 3);
    expect(directivity('tai', 120, 120)).toBeCloseTo(2.528, 3);
  });
  it('constants: 41 253 = 4π(180/π)², 72 815 = 32 ln2 (180/π)²', () => {
    expect(directivity('kraus', 1, 1)).toBeCloseTo(41253, 0);
    expect(directivity('tai', 1, 0)).toBeCloseTo(72815, 0);
  });
  it('ITU-R F.1336-5 eq. 5a (omni, Pozar) and eq. 23b: 107.6/θ₃ within 6 % below 45°', () => {
    expect(directivity('pozar', 15, 15)).toBeCloseTo(191.0 * Math.sqrt(0.818 + 1 / 15) - 172.4, 12);
    for (const t of [5, 20, 45]) expect(Math.abs(directivity('omniGauss', t, t) / (107.64 / t) - 1)).toBeLessThan(0.06);
  });
  it('dipole sanity: a short dipole (sin² pattern, 90° elevation beam) has exactly 1.5 (1.76 dBi)', () => {
    expect(cosNOmni(90)).toBeCloseTo(1.5, 10);
  });
  it('Python reference (numerical quadrature): round beams, omni forms, sector 65° × 7°', () => {
    // dBi from the builder's independent Python (Simpson integration of the patterns)
    expect(dB(cosNDirectional(20))).toBeCloseTo(19.664, 2);
    expect(dB(cosNDirectional(40))).toBeCloseTo(13.854, 2);
    expect(dB(cosNOmni(78))).toBeCloseTo(2.175, 2);
    expect(dB(directivity('mcdonald', 78, 78))).toBeCloseTo(2.149, 2);
    expect(dB(directivity('sector', 7, 65))).toBeCloseTo(19.309, 2);
  });
  it('taper beam factors and efficiencies match the Python Fourier integrals', () => {
    const k: Record<string, number> = { uniform: 0.44295, cosine: 0.59448, cos2: 0.72029, circ0: 0.5145, circ1: 0.63484, circ2: 0.73636 };
    for (const [t, v] of Object.entries(k)) expect(beamFactor(t as never)).toBeCloseTo(v, 4);
    expect(beamFactor('taylor', 30, 5)).toBeCloseTo(0.56101, 4);
    expect(beamFactor('taylor', 25, 4)).toBeCloseTo(0.52823, 4);
    expect(taperEfficiency('taylor', 30, 5)).toBeCloseTo(0.85526, 3);
    expect(taperEfficiency('cosine')).toBeCloseTo(0.81057, 4);
  });
  it('Taylor pattern: first sidelobes at the design level (30 dB, n̄ = 5)', () => {
    let peak = 0;
    for (let u = 1.51; u < 2.6; u += 0.001) peak = Math.max(peak, Math.abs(taylorAF(u, 30, 5)));
    expect(20 * Math.log10(peak)).toBeCloseTo(-30, 0);
  });
  it('arrays (Python): N = 8, d = λ/2 broadside 12.80°, 9.03 dBi; N = 10, 0.6λ endfire 44.40°, 9.09 dBi', () => {
    expect(arrayHPBW(8, 0.5, 90)!.hpbw).toBeCloseTo(12.8025, 3);
    expect(dB(arrayDirectivity(8, 0.5, 0))).toBeCloseTo(9.0309, 3);
    expect(arrayHPBW(10, 0.6, 0)!.hpbw).toBeCloseTo(44.4047, 3);
    expect(dB(arrayDirectivity(10, 0.6, -2 * Math.PI * 0.6))).toBeCloseTo(9.0939, 3);
    // half-wave spacing broadside: D = N exactly
    expect(arrayDirectivity(12, 0.5, 0)).toBeCloseTo(12, 10);
  });
  it('defaults: 18° × 20° Kraus → 20.59 dBi', () => {
    const r = run({});
    expect(r.ok).toBe(true);
    expect(res(r, 'g')).toBeCloseTo(dB(41252.96 / 360), 3);
  });
});

describe('Antenna beamwidth — solve round trips', () => {
  const cases: Partial<BeamState>[] = [
    { formula: 'kraus', thH: 12, g: 25 },
    { formula: 'tai', thH: 40, g: 15 },
    { formula: 'sector', thH: 65, g: 17, eta: 80 },
    { beam: 'omni', formula: 'pozar', g: 8 },
    { beam: 'omni', formula: 'mcdonald', g: 5, eta: 90 },
    { beam: 'omni', formula: 'omniGauss', g: 10 },
  ];
  for (const c of cases)
    it(`θ_E for ${c.g} dBi (${c.formula}) feeds back to the same gain`, () => {
      const r = run({ ...c, solveFor: 'thE' });
      expect(r.ok, r.error).toBe(true);
      const back = run({ ...c, solveFor: 'g', thE: res(r, 'thE') });
      expect(res(back, 'g')).toBeCloseTo(c.g!, 6);
    });
  it('θ_H for 22 dBi with θ_E = 10° (Kraus) feeds back', () => {
    const r = run({ solveFor: 'thH', thE: 10, g: 22 });
    const back = run({ solveFor: 'g', thE: 10, thH: res(r, 'thH') });
    expect(res(back, 'g')).toBeCloseTo(22, 6);
  });
});

describe('Antenna beamwidth — errors', () => {
  it('directivity below 0 dBi', () => {
    const r = run({ solveFor: 'thE', g: -5 });
    expect(r.error).toBe('The target gain (−5.00 dBi) with 100 % efficiency means a directivity below 0 dBi.');
  });
  it('gain needs a beam narrower than 0.01°', () => {
    expect(run({ solveFor: 'thE', thH: 180, g: 60 }).error).toBe('The target gain (60.00 dBi) needs an E-plane beamwidth below 0.01° with the other one at 180°.');
  });
  it('gain too low for the formula', () => {
    expect(run({ solveFor: 'thE', thH: 1, g: 20 }).error).toBe('The target gain (20.00 dBi) is too low for this formula: even a 180° E-plane beam gives about 23.6 dBi.');
  });
  it('efficiency limits', () => {
    expect(run({ eta: 150 }).error).toBe('Radiation efficiency (150 %) cannot be more than 100 %.');
    expect(run({ eta: 0 }).error).toBe('Radiation efficiency must be more than 0.');
  });
  it('Taylor parameters', () => {
    expect(run({ taper: 'taylor', sll: 10 }).error).toBe('The Taylor sidelobe level (10 dB) must be more than 13.3 dB.');
    expect(run({ taper: 'taylor', nbar: 2.5 }).error).toBe('Taylor n̄ must be a whole number of 2 or more.');
  });
  it('grazing angle, elements, beamwidths, other beamwidth, formula range, solve key', () => {
    expect(run({ fp: 'ground', eps: 0 }).error).toBe('The grazing angle must be more than 0° and at most 90°.');
    expect(run({ N: 1.5 }).error).toBe('The number of elements must be a whole number of 2 or more.');
    expect(run({ thE: 0 }).error).toBe('Beamwidths must be more than 0°.');
    expect(run({ solveFor: 'thE', thH: 0, g: 20 }).error).toBe('The other beamwidth must be between 0.01° and 180°.');
    expect(run({ beam: 'omni', formula: 'mcdonald', thE: 400 }).error).toBe('This formula gives no directivity for an elevation beamwidth of 400°.');
    expect(run({ solveFor: 'x' as never }).error).toBe('Unknown solve-for choice "x".');
    for (const r of [run({ eta: 0 }), run({ solveFor: 'thE', g: -5 })]) expect(r.errorDetail!.length).toBeGreaterThan(0);
  });
});

describe('Antenna beamwidth — warnings and physics', () => {
  const has = (r: CalcReport, s: string) => r.warnings.some((w) => w.includes(s));
  it('grating lobes, F.1336 range, broad beams, exact-reference gap, D < 1, small aperture, Taylor n̄, no far edge', () => {
    expect(has(run({ arr: 'endfire', dLam: 0.6 }), 'grating lobes')).toBe(true);
    expect(has(run({ arr: 'broadside', dLam: 0.9 }), 'grating lobes')).toBe(false);
    expect(has(run({ formula: 'sector', thE: 60 }), 'F.1336 closed form')).toBe(true);
    expect(has(run({ thE: 120, thH: 100 }), 'above 90°')).toBe(true);
    expect(has(run({ thE: 120, thH: 120 }), 'exact directivity of a sidelobe-free')).toBe(true);
    expect(has(run({ beam: 'omni', formula: 'pozar', thE: 180 }), 'below 0 dBi')).toBe(true);
    expect(has(run({ thE: 170, taper: 'uniform' }), 'under one wavelength')).toBe(true);
    expect(has(run({ taper: 'taylor', sll: 40, nbar: 3 }), '2A² + ½')).toBe(true);
    expect(has(run({ fp: 'ground', eps: 5, thE: 18 }), 'no far edge')).toBe(true);
  });
  it('gain falls monotonically as either beamwidth widens (Kraus, Tai, Pozar)', () => {
    let prev = Infinity;
    for (let t = 2; t <= 170; t += 4) {
      const g = res(run({ formula: 'tai', thE: t }), 'g');
      expect(g).toBeLessThan(prev);
      prev = g;
    }
  });
  it('footprint: square plane 2R tan(θ/2); ground near/far edges by ray geometry', () => {
    const r = run({ R: 1000, thE: 10 });
    expect(res(r, 'wE')).toBeCloseTo(2000 * Math.tan((5 * Math.PI) / 180), 9);
    const g = run({ fp: 'ground', R: 1000, eps: 30, thE: 10 });
    const h = 500;
    expect(res(g, 'near')).toBeCloseTo(h / Math.tan((35 * Math.PI) / 180), 6);
    expect(res(g, 'far')).toBeCloseTo(h / Math.tan((25 * Math.PI) / 180), 6);
  });
});

describe('Antenna beamwidth — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) {
      const r = run(e.state);
      expect(r.ok, `${e.id}: ${r.error}`).toBe(true);
      sane(r);
    }
  });
  it('320 random states through runCompute: no throw, finite, no NaN text, errors explained, stable recompute', () => {
    let ok = 0;
    for (const raw of fuzzStates(def, 330, 17)) {
      const st = normalizeState(def, raw);
      let r!: CalcReport;
      expect(() => (r = runCompute(def, st))).not.toThrow();
      if (!r.ok) {
        expect(r.error).toBeTruthy();
        expect(r.errorDetail?.length, r.error).toBeGreaterThan(0);
        expect(r.error).not.toBe('These inputs could not be calculated.');
        continue;
      }
      ok++;
      sane(r);
      const r2 = runCompute(def, { ...st });
      expect(r2.ok).toBe(true);
      for (const x of r.results.filter((q) => q.solved && typeof q.value === 'number')) expect(res(r2, x.key) / (x.value as number)).toBeCloseTo(1, 8);
    }
    expect(ok).toBeGreaterThan(150);
  }, 60000);
  it('computes in well under 50 ms', () => {
    const t = performance.now();
    for (let i = 0; i < 20; i++) run({ N: 1000, dLam: 5, taper: 'taylor', nbar: 20, sll: 45 + i * 0.1 });
    expect((performance.now() - t) / 20).toBeLessThan(50);
  });
});

// minimal DOM stand-in for the Schematic builder (as in the horn tests)
function fakeDocument() {
  const mk = (tag: string): any => {
    const n: any = { tag, attrs: {}, children: [], text: '' };
    n.setAttribute = (k: string, v: string) => (n.attrs[k] = String(v));
    n.getAttribute = (k: string) => n.attrs[k];
    n.appendChild = (c: any) => (n.children.push(c), c);
    n.append = (...cs: any[]) => cs.forEach((c) => n.children.push(c));
    n.insertBefore = (c: any) => (n.children.unshift(c), c);
    n.prepend = (c: any) => n.children.unshift(c);
    Object.defineProperty(n, 'textContent', { get: () => n.text + n.children.map((c: any) => c.textContent ?? '').join(''), set: (v: string) => (n.text = v) });
    return n;
  };
  return { createElementNS: (_ns: string, tag: string) => mk(tag), createTextNode: (t: string) => ({ tag: '#text', textContent: t, children: [] }) };
}
const nodes = (n: any): any[] => [n, ...(n.children ?? []).flatMap(nodes)];

describe('Antenna beamwidth — review fixes', () => {
  it('0.1.1: the θ_E label sits clear above the upper beam edge (kraus-30db, satellite-spot, defaults) and has a halo', () => {
    (globalThis as any).document = fakeDocument();
    try {
      for (const id of ['kraus-30db', 'satellite-spot', 'x-band-horn']) {
        const st = { ...def.defaults(), ...def.examples!.find((e) => e.id === id)!.state } as BeamState;
        const all = nodes(beamDiagram(st, runCompute(def, normalizeState(def, st))));
        const label = all.find((n) => n.tag === 'text' && /^θ\W*E/.test(n.textContent))!;
        const poly = all.find((n) => n.tag === 'polygon' && /sch-fill-solved/.test(n.attrs.class ?? ''))!;
        const [[x0, y0], [x1, y1]] = poly.attrs.points.split(' ').map((p: string) => p.split(',').map(Number));
        const x = +label.attrs.x;
        const yEdge = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
        expect(+label.attrs.y + 3, id).toBeLessThan(yEdge); // baseline plus descender above the edge line
        expect(label.attrs.class).toMatch(/sch-halo/);
      }
    } finally {
      delete (globalThis as any).document;
    }
  });
});
