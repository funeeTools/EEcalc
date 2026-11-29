import { describe, expect, it } from 'vitest';
import { type BerState, def } from '@/calculators/ber-snr/def';
import { ber, ebn0For, lin, mpskSer, ookThreshold, ser } from '@/calculators/ber-snr/model';
import { fuzz, randomState, rng } from './fuzz-gen3';

const res = (r: { results: { key: string; value: unknown }[] }, k: string) => r.results.find((x) => x.key === k)?.value as number;
const run = (p: Partial<BerState>) => def.compute({ ...def.defaults(), ...p } as BerState);

describe('BER — published values', () => {
  it('Sklar §4.7 / Proakis & Salehi §4.3: BPSK needs 9.6 dB for 10⁻⁵ and 10.5 dB for 10⁻⁶', () => {
    expect(ebn0For('bpsk', 2, 1e-5)!).toBeCloseTo(9.59, 2);
    expect(ebn0For('bpsk', 2, 1e-6)!).toBeCloseTo(10.53, 2);
    expect(res(run({ mod: 'bpsk', ebn0: 10, given: 'ebn0', solveFor: 'ber' }), 'ber')).toBeCloseTo(3.8721e-6, 9);
  });
  it('closed forms: non-coherent BFSK and DBPSK, QPSK symbol error, Shannon −1.59 dB', () => {
    expect(ber('fskNc', 2, lin(10))).toBeCloseTo(0.5 * Math.exp(-5), 15);
    expect(ber('dbpsk', 2, lin(8))).toBeCloseTo(0.5 * Math.exp(-lin(8)), 15);
    // Craig's M-PSK integral at M = 4 equals 2Q − Q²
    expect(mpskSer(4, lin(10)) / ser('qpsk', 4, lin(10))).toBeCloseTo(1, 10);
    const r = run({});
    expect(r.results.find((x) => x.key === 'shannon')!.note).toContain('−1.59 dB');
  });
  it('matches the independent Python references (Cho & Yoon QAM, phase-pdf 8-PSK, Rician OOK)', () => {
    expect(ber('qam', 16, lin(10)) / 0.00175415061789273).toBeCloseTo(1, 10);
    expect(ber('mpsk', 8, lin(10)) / 0.0010113953209900588).toBeCloseTo(1, 8);
    expect(ber('ookNc', 2, lin(10)) / 0.0019128099794753074).toBeCloseTo(1, 7);
    expect(ber('ookNc', 2, lin(14)) / 8.114507908955465e-7).toBeCloseTo(1, 6);
    // high-SNR limit of non-coherent OOK: threshold → a/2
    expect(ookThreshold(40) / 20).toBeCloseTo(1, 1);
  });
});

describe('BER — solving', () => {
  it('Eb/N0, Es/N0 and SNR for a target round-trip to 1e-6 for every modulation', () => {
    const r = rng(3);
    const mods: BerState['mod'][] = ['bpsk', 'qpsk', 'mpsk', 'qam', 'fsk', 'fskNc', 'dbpsk', 'ook', 'ookNc'];
    for (const mod of mods)
      for (const sv of ['ebn0', 'esn0', 'snr'] as const) {
        const target = 10 ** (-2 - 8 * r());
        const st = { mod, mpskM: 16, qamM: 64, ber: target, alpha: 0.25, bw: sv === 'snr' ? 3e6 : null };
        const s = run({ ...st, solveFor: sv });
        expect(s.ok, `${mod} ${sv}`).toBe(true);
        const back = run({ ...st, solveFor: 'ber', given: sv, [sv]: res(s, sv) });
        expect(Math.abs(res(back, 'ber') / target - 1), `${mod} ${sv}`).toBeLessThan(1e-6);
      }
  });
  it('the SNR forms are consistent: Es/N0 = Eb/N0 + 10 log k, SNR = Es/N0 + 10 log(R_s/B)', () => {
    const r = run({ mod: 'qam', qamM: 64, ebn0: 12, rb: 60e6, alpha: 0.2 });
    expect(res(r, 'esn0') - res(r, 'ebn0')).toBeCloseTo(10 * Math.log10(6), 12);
    expect(res(r, 'esn0') - res(r, 'snr')).toBeCloseTo(10 * Math.log10(1.2), 12);
  });
  it('physics: BER falls with SNR; coherent beats differential beats non-coherent', () => {
    expect(ber('qam', 64, lin(12))).toBeLessThan(ber('qam', 64, lin(11)));
    expect(ber('bpsk', 2, lin(9))).toBeLessThan(ber('dbpsk', 2, lin(9)));
    expect(ber('dbpsk', 2, lin(9))).toBeLessThan(ber('fskNc', 2, lin(9)));
    expect(ber('mpsk', 16, lin(0.001))).toBeLessThan(0.5);
  });
});

describe('BER — warnings and errors (§5b)', () => {
  it('Shannon warning, cross-QAM bound note', () => {
    expect(run(def.examples!.find((x) => x.id === 'shannon')!.state).warnings[0]).toContain('below the Shannon limit');
    expect(run({ mod: 'qam', qamM: 32 }).notes.some((n) => n.includes('cross constellation'))).toBe(true);
  });
  it('each error path gives its exact message and an explanation', () => {
    const err = (p: Partial<BerState>, msg: string) => {
      const r = run(p);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(msg);
      expect(r.errorDetail?.length).toBeGreaterThan(0);
    };
    err({ solveFor: 'ebn0', ber: 0 }, 'The target bit error rate must be more than 0.');
    err({ solveFor: 'ebn0', ber: 0.4999 }, 'The target bit error rate (0.4999) is higher than QPSK (Gray) gives even at −60 dB Eb/N0 (0.4994).');
    err({ solveFor: 'ebn0', ber: 1e-310 }, 'The target bit error rate is below 10⁻³⁰⁰, the smallest this page works with.');
    err({ given: 'snr', snr: -250, rb: 1e12, bw: 1e-3 }, 'The Eb/N0 would be −400.00 dB, outside what this page works with (−60 to 130 dB).');
    err({ rb: 0 }, 'Bit rate must be more than 0.');
    err({ alpha: 2 }, 'Roll-off must be between 0 and 1.');
    err({ bw: 0 }, 'Noise bandwidth must be more than 0.');
    err({ mod: 'mpsk', mpskM: 12 }, 'The M-PSK order must be 8, 16, 32 or 64.');
    err({ mod: 'qam', qamM: 8 }, 'The M-QAM order must be a power of 2 from 16 to 1024.');
    err({ mod: 'x' as never }, 'Unknown modulation "x".');
    err({ ebn0: Number.NaN }, 'Eb/N0 is not a number.');
  });
});

describe('BER — review regressions', () => {
  it('one ◎ click on another SNR form while solving for a target solves that form', () => {
    const f = (def.fields[1] as any).fields;
    const st: any = { ...def.defaults(), solveFor: 'ebn0' };
    f[1].onUnsolve(st, st); // ◎ on Es/N0 (computed)
    expect(st.solveFor).toBe('esn0');
    f[1].onUnsolve(st, st); // ◎ again on the solved Es/N0: it becomes the typed input
    expect([st.solveFor, st.given]).toEqual(['ber', 'esn0']);
  });
  it('Eb/N0 = −50 dB with OOK computes (the derived SNR may go below −50 dB)', () => {
    const r = run({ mod: 'ookNc', ebn0: -50, given: 'ebn0', solveFor: 'ber' });
    expect(r.ok).toBe(true);
    expect(r.results.find((x) => x.key === 'snr')!.value).toBeLessThan(-50);
  });
  it('the expression is a note (it wraps at phone width), and OOK names E_b as the mean energy', () => {
    const r = run({ mod: 'ookNc' });
    expect(r.results.some((x) => x.key === 'formula')).toBe(false);
    expect(r.notes[0]).toContain('mean energy per bit');
  });
});

describe('BER — examples and fuzz', () => {
  it('every example computes; the first equals the defaults', () => {
    expect(def.examples![0].state).toEqual(def.defaults());
    for (const ex of def.examples!) expect(run(ex.state).ok, ex.id).toBe(true);
  });
  it('fuzz: 320 random states through runCompute', () => {
    const ok = fuzz(def, 320, 13, (st, rnd) => {
      st.ebn0 = -10 + 40 * rnd();
      st.esn0 = -10 + 50 * rnd();
      st.snr = -10 + 50 * rnd();
      st.ber = 10 ** (-1 - 14 * rnd());
    });
    expect(ok).toBeGreaterThan(250);
    const r = rng(8);
    for (let i = 0; i < 300; i++) {
      const rep = def.compute(randomState(def, r));
      if (!rep.ok) expect(rep.errorDetail?.length, rep.error).toBeGreaterThan(0);
    }
  }, 60000);
});
