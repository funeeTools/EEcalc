/** Steinmetz Connection — page module: definition + theory + winding/capacitor drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type StState } from './def';
import { stDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: StState, r) => stDiagram(s, r) },
};
export default mod;
