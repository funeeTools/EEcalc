import { def } from './src/calculators/solar-panel-sizing/def';
for (const ex of def.examples!) {
  const r = def.compute({ ...def.defaults(), ...ex.state } as any);
  console.log(ex.id, r.ok, r.error ?? '', r.results.filter(x => x.primary).map(x => `${x.key}=${x.display}`).join(' | '));
  console.log('  W:', r.warnings.join(' // '));
}
