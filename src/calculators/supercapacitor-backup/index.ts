/** Supercapacitor Backup — page module: definition + theory + the backup circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type ScState } from './def';
import { scCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: ScState, r) => scCircuit(s, r) },
};

export default mod;
