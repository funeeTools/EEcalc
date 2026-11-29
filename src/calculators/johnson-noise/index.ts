/** Johnson noise — page module: def + theory + the noisy-resistor model driving its load. */

import type { CalcModule } from '@/core/calc/page';
import { def, type JnState } from './def';
import { jnDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: JnState, r) => jnDiagram(s, r) },
};
export default mod;
