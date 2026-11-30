/** RTD Temperature — page module: def + theory + a Circuit tab. */

import type { CalcModule } from '@/core/calc/page';
import { def } from './def';
import { rtdCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s, r) => rtdCircuit(s, r) },
};
export default mod;
