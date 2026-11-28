/** Inrush Current Limiter — page module: definition + theory + the limiter circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type IclState } from './def';
import { iclCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: IclState, r) => iclCircuit(s, r) },
};

export default mod;
