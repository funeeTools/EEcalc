import { describe, expect, it } from 'vitest';
import { type ReactState, def } from '@/calculators/reactance-calculator/def';
import { cFor, fFor, lFor, xNet } from '@/calculators/reactance-calculator/model';
import { runCompute } from '@/core/calc/page';

type R = ReturnType<typeof def.compute>;
const val = (r: R, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<ReactState>) => def.compute({ ...def.defaults(), ...p } as ReactState);
const ex = (id: string) => def.examples!.find((e) => e.id === id)!.state;
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('reactance calculator', () => {
  it('Hayt, Kemmerly & Durbin ch. 10 (X_L = ωL, X_C = 1/ωC): 1 µH = 6.283 Ω and 1 nF = 159.15 Ω at 1 MHz', () => {
    expect(val(run({ topology: 'L', f: 1e6, l: 1e-6 }), 'xMag')).toBeCloseTo(6.283185307, 8);
    expect(val(run({ topology: 'C', f: 1e6, c: 1e-9 }), 'xMag')).toBeCloseTo(159.15494309189532, 9);
  });

  it('matches the independent Python reference (react_ref.py: complex Z and bisection)', () => {
    expect(val(run({}), 'xMag')).toBeCloseTo(62.831853071795855, 11);
    expect(val(run(ex('cap-50')), 'c')).toBeCloseTo(1.3262911924324613e-11, 22);
    expect(val(run(ex('choke')), 'l')).toBeCloseTo(1.5915494309189534e-5, 17);
    expect(val(run(ex('decap')), 'xNet')).toBeCloseTo(0.13544391151808916, 13);
    const t = run(ex('trap'));
    expect(val(t, 'xNet')).toBeCloseTo(388.8401642873064, 9);
    expect(val(t, 'zMag')).toBeCloseTo(388.54654051087164, 9);
    expect(val(t, 'phase')).toBeCloseTo(87.77323178247596, 9);
    expect(val(t, 'f0')).toBeCloseTo(15915494.309189534, 5);
    expect(val(run(ex('mains')), 'xMag')).toBeCloseTo(318.30988618379064, 10);
  });

  it('round trip: L, C and f solved for the reactance the analysis gives reproduce the part (every circuit)', () => {
    const cases: [ReactState['topology'], number, number, number][] = [
      ['L', 100e6, 100e-9, 1e-12], ['C', 2.4e9, 1e-9, 3.3e-12],
      ['series', 30e6, 1e-9, 100e-9], ['series', 1e9, 10e-9, 2e-12], ['parallel', 14e6, 1e-6, 100e-12], ['parallel', 20e6, 1e-6, 100e-12],
    ];
    for (const [topology, f, l, c] of cases) {
      const x = xNet(topology, f, l, c);
      const xs = topology === 'L' || topology === 'C' ? { xMag: Math.abs(x) } : { xNet: x };
      const base = { topology, f, l, c, rs: 0.1, rp: 5e3, ...xs };
      if (topology !== 'C') expect(val(run({ ...base, solveFor: 'l', l: 1 }), 'l') / l, `${topology} l`).toBeCloseTo(1, 9);
      if (topology !== 'L') expect(val(run({ ...base, solveFor: 'c', c: 1 }), 'c') / c, `${topology} c`).toBeCloseTo(1, 9);
      expect(val(run({ ...base, solveFor: 'f', f: 1 }), 'f') / f, `${topology} f`).toBeCloseTo(1, 9);
    }
  });

  it('sanity: X_L ∝ f, X_C ∝ 1/f; series and parallel flip at f₀; inverse functions agree with the forward one', () => {
    expect(xNet('L', 2e6, 1e-6, 1) / xNet('L', 1e6, 1e-6, 1)).toBeCloseTo(2, 14);
    expect(xNet('C', 2e6, 1, 1e-9) / xNet('C', 1e6, 1, 1e-9)).toBeCloseTo(0.5, 14);
    const f0 = 1 / (2 * Math.PI * Math.sqrt(1e-6 * 1e-10));
    expect(xNet('series', f0 * 0.9, 1e-6, 1e-10)).toBeLessThan(0);
    expect(xNet('series', f0 * 1.1, 1e-6, 1e-10)).toBeGreaterThan(0);
    expect(xNet('parallel', f0 * 0.9, 1e-6, 1e-10)).toBeGreaterThan(0);
    expect(xNet('parallel', f0 * 1.1, 1e-6, 1e-10)).toBeLessThan(0);
    expect(fFor('parallel', 300, 1e-6, 1e-10)!).toBeLessThan(f0);
    expect(fFor('parallel', -300, 1e-6, 1e-10)!).toBeGreaterThan(f0);
    expect(lFor('series', -500, 1e6, 1e-9)).toBeNull(); // the capacitor alone is −159 Ω
    expect(cFor('parallel', 5, 1e6, 1e-6)).toBeNull(); // the inductor alone is 6.28 Ω
    // the series pair at f₀ is a pure resistance
    const r = run({ topology: 'series', solveFor: 'xNet', f: f0, l: 1e-6, c: 1e-10, rs: 2 });
    expect(Math.abs(val(r, 'xNet'))).toBeLessThan(1e-9);
    expect(val(r, 'zMag')).toBeCloseTo(2, 9);
  });

  it('sync moves an unknown the circuit does not show to the analysis option', () => {
    const st: any = { ...def.defaults(), topology: 'C', solveFor: 'l' };
    expect(runCompute(def, st).ok).toBe(true);
    expect(st.solveFor).toBe('xMag');
    const st2: any = { ...def.defaults(), topology: 'series', solveFor: 'xMag' };
    runCompute(def, st2);
    expect(st2.solveFor).toBe('xNet');
  });

  it('review: hint uses the entered part, parallel target 0 needs DC, exact resonance snaps to ∞', () => {
    // series 100 nH + 10 pF at 100 MHz, solving L for the capacitor's own reactance: f₀ of the entered parts is 159 MHz
    const xC = 1 / (2 * Math.PI * 100e6 * 10e-12);
    const r = run({ topology: 'series', solveFor: 'l', f: 100e6, l: 100e-9, c: 10e-12, xNet: -xC });
    expect(r.ok).toBe(false);
    expect(r.errorDetail!.join(' ')).toMatch(/near 159 MHz/);
    expect(run({ topology: 'parallel', solveFor: 'c', xNet: 0 }).error).toBe('A parallel L–C pair has zero reactance only at DC (0 Hz).');
    expect(run({ topology: 'parallel', solveFor: 'l', xNet: 0 }).error).toBe('A parallel L–C pair has zero reactance only at DC (0 Hz).');
    const f0 = 1 / (2 * Math.PI * Math.sqrt(1e-6 * 100e-12));
    const p = run({ topology: 'parallel', solveFor: 'xNet', f: f0, l: 1e-6, c: 100e-12, rp: null });
    expect(p.results.find((x) => x.key === 'xNet')!.display).toBe('∞ (parallel resonance)');
    expect(p.results.find((x) => x.key === 'y')!.display).not.toMatch(/fS|TΩ/);
    expect(val(run({ topology: 'parallel', solveFor: 'xNet', f: f0, l: 1e-6, c: 100e-12, rp: 5e3 }), 'zMag')).toBeCloseTo(5e3, 6);
  });

  it('parallel resonance: the net reactance box shows ∞', () => {
    const st: any = { ...def.defaults(), topology: 'parallel', solveFor: 'xNet', f: 1e6, l: 1 / (4 * Math.PI ** 2 * 1e12 * 1e-9), c: 1e-9 };
    const rep = runCompute(def, st);
    expect(rep.ok).toBe(true);
    expect(Math.abs(st.xNet)).toBeGreaterThan(1e12);
  });

  it('warnings and notes', () => {
    expect(run({ topology: 'series', solveFor: 'xNet', f: 15.9e6, l: 1e-6, c: 100e-12 }).warnings.join(' ')).toMatch(/within 2 %/);
    expect(run({ topology: 'series', solveFor: 'l', f: 3910, c: 7.8e-12, xNet: -(1 / (2 * Math.PI * 3910 * 7.8e-12) - 1) }).warnings.join(' ')).toMatch(/sets only/);
    expect(run({ topology: 'L', f: 1e9, l: 0.2e-9 }).notes.join(' ')).toMatch(/0.5 nH/);
    expect(run({ topology: 'L', f: 1e6, l: 1e-6 }).warnings).toEqual([]);
  });

  it('error paths', () => {
    const err = (p: Partial<ReactState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail!.length).toBeGreaterThanOrEqual(1);
    };
    err({ topology: 'L', solveFor: 'l', xMag: 0 }, 'Reactance must be more than 0 to solve for the inductance.');
    err({ topology: 'series', solveFor: 'l', f: 1e6, c: 1e-9, xNet: -500 }, 'The capacitor alone gives −159.2 Ω: no inductance in series brings the reactance down to −500 Ω.');
    err({ topology: 'series', solveFor: 'c', f: 1e6, l: 1e-6, xNet: 10 }, 'The inductor alone gives 6.283 Ω: no capacitor in series raises the reactance to 10 Ω.');
    err({ topology: 'parallel', solveFor: 'l', f: 1e6, c: 1e-9, xNet: -100 }, 'An inductor in parallel with this capacitor cannot give −100 Ω: a capacitive parallel pair is always above 159.2 Ω (the capacitor alone).');
    err({ topology: 'parallel', solveFor: 'c', f: 1e6, l: 1e-6, xNet: 5 }, 'A capacitor in parallel with this inductor cannot give 5 Ω: an inductive parallel pair is always above 6.283 Ω (the inductor alone).');
    err({ topology: 'series', solveFor: 'l', f: 1, c: 1e-12, xNet: -1 / (2 * Math.PI * 1e-12) }, 'At this frequency the capacitor alone (−159.2 GΩ) already sets the reactance to nine digits, so the inductance cannot be found from it.');
    err({ topology: 'parallel', solveFor: 'f', xNet: 0 }, 'A parallel L–C pair has zero reactance only at DC (0 Hz).');
    err({ topology: 'C', solveFor: 'l' }, 'This circuit has no inductor to solve for.'); // def.compute only: runCompute's sync moves it to the analysis
    err({ topology: 'L', solveFor: 'c' }, 'This circuit has no capacitor to solve for.');
    err({ topology: 'series', solveFor: 'xMag' }, 'This reactance is not shown for the chosen circuit.');
    err({ f: 0 }, 'Frequency must be more than 0.');
    err({ rs: -1 }, 'Series resistance cannot be negative.');
    err({ topology: 'parallel', rp: 0, solveFor: 'xNet' }, 'Parallel resistance must be more than 0.');
    err({ topology: 'x' as never }, 'Unknown circuit "x".');
    err({ l: NaN }, 'Inductance is not a number.');
  });

  it('examples: the first equals the defaults, all compute; switching the circuit goes back to analysis', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const e of def.examples!) expect(runCompute(def, { ...def.defaults(), ...structuredClone(e.state) }).ok, e.id).toBe(true);
    const sel = (def.fields[0] as any).fields.find((f: any) => f.key === 'topology');
    const root: any = { ...def.defaults(), solveFor: 'l' };
    root.topology = 'parallel';
    sel.apply('parallel', root, root);
    expect(root.solveFor).toBe('xNet');
  });

  it('fuzz: 400 random states through runCompute', () => {
    const r = rng(31);
    const tops = ['L', 'C', 'series', 'parallel'] as const;
    for (let i = 0; i < 400; i++) {
      const topology = tops[i % 4];
      const opts = topology === 'L' ? ['xMag', 'l', 'f'] : topology === 'C' ? ['xMag', 'c', 'f'] : ['xNet', 'l', 'c', 'f'];
      const st: any = {
        ...def.defaults(),
        topology,
        solveFor: opts[(i >> 2) % opts.length],
        f: 10 ** (r() * 15 - 3),
        l: 10 ** (r() * 18 - 15),
        c: 10 ** (r() * 19 - 18),
        rs: r() < 0.5 ? 0 : 10 ** (r() * 6 - 3),
        rp: r() < 0.5 ? null : 10 ** (r() * 10 - 2),
        xMag: 10 ** (r() * 12 - 4),
        xNet: (r() < 0.5 ? -1 : 1) * 10 ** (r() * 12 - 4),
      };
      let rep!: R;
      expect(() => (rep = runCompute(def, st))).not.toThrow();
      if (!rep.ok) {
        expect(rep.errorDetail?.length).toBeGreaterThan(0);
        expect(rep.error, JSON.stringify(st)).toMatch(/alone gives|cannot give|would have to be|zero reactance|nine digits/);
        continue;
      }
      for (const x of rep.results) {
        if (typeof x.value === 'number') expect(Number.isFinite(x.value), x.key).toBe(true);
        expect(x.display).not.toMatch(/NaN|undefined|Infinity/);
      }
      for (const t of [...rep.warnings, ...rep.notes, rep.summary ?? '']) expect(t).not.toMatch(/NaN|undefined|Infinity/);
      for (const g of rep.graphs) for (const s of g.series ?? []) expect(s.y.every(Number.isFinite), g.id).toBe(true);
    }
  });
});
