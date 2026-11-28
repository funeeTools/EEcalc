import { def } from './src/calculators/pwm-duty-cycle/def';
import { runCompute } from './src/core/calc/page';
for (const e of def.examples!) {
  const st: any = { ...def.defaults(), ...e.state };
  const r = runCompute(def, st);
  console.log(e.id, r.ok, r.error ?? '', r.results.filter(x=>x.primary).map(x => `${x.key}=${x.display}`).join(' | '), r.warnings, r.status?.text);
}
