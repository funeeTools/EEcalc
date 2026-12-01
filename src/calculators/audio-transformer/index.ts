/** Audio transformer — page module: def + theory + the circuit drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def } from './def';
import { xfmrDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s, r) => xfmrDiagram(s, r) },
};
export default mod;
