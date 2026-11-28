/** Battery Internal Resistance — page module: definition + theory + the Thevenin pack model. */

import type { CalcModule } from '@/core/calc/page';
import { def, type BirState } from './def';
import { birCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: BirState, r) => birCircuit(s, r) },
};

export default mod;
