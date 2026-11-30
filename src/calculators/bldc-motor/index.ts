/** BLDC Motor — page module: definition + theory + a Circuit tab with the three-phase bridge and the motor. */

import type { CalcModule } from '@/core/calc/page';
import { def, type BldcMotorState } from './def';
import { bldcCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: BldcMotorState, r) => bldcCircuit(s, r) },
};
export default mod;
