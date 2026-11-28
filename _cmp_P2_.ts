// generic compare: vite-node _cmp_P2_.ts <calc def path> <cases.json>
import { readFileSync } from 'node:fs';
const [, , mod, file] = process.argv;
const { def } = await import(mod);
const cases = JSON.parse(readFileSync(file, 'utf8'));
let worst = 0, n = 0, bad = 0; const per: Record<string, number> = {};
for (const c of cases) {
  const r = def.compute({ ...def.defaults(), ...c.state });
  if (!r.ok) { bad++; if (bad < 4) console.log('not ok', r.error, JSON.stringify(c.state).slice(0, 200)); continue; }
  for (const [k, v] of Object.entries(c.expect) as [string, number][]) {
    const got = (r.results.find((x: any) => x.key === k)?.value ?? (r.details as any)?.[k]) as number;
    const e = Math.abs(got - v) / Math.max(Math.abs(v), 1e-12);
    per[c.state.solveFor] = Math.max(per[c.state.solveFor] ?? 0, e);
    if (e > worst) worst = e; n++;
    if (e > 1e-6) console.log('MISMATCH', k, got, v, c.state.solveFor);
  }
}
console.log({ cases: cases.length, compared: n, notOk: bad, worstRel: worst, perMode: per });
