/** Series, Parallel & Current Divider — page module: definition, theory and the circuit (Circuit tab). */

import type { CalcModule } from '@/core/calc/page';
import { def, type RnState } from './def';
import { circuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: RnState, r) => circuit(s, r) },
};

export default mod;
