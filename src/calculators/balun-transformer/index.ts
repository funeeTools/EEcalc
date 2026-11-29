/** Balun Transformer — page module: definition + theory + the circuit of the chosen type. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { type BalunState, def } from './def';
import { drawing } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: BalunState, r: CalcReport) => drawing(s, r) },
};

export default mod;
