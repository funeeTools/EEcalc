/** Induction Motor Slip — page module: definition + theory + the per-phase equivalent circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type ImState } from './def';
import { imCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: ImState, r) => imCircuit(s, r) },
};
export default mod;
