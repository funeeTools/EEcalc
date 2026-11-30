/** Magnetic flux units — page module: definition + theory + log-scale diagram of the flux density (shared converter kit). */

import type { CalcModule } from '@/core/calc/page';
import { scaleDiagram } from '../resistance-units/kit';
import { bSpec, def, type MagState, subState } from './def';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s, r) => scaleDiagram(bSpec, subState(s as MagState, 1), r) },
};

export default mod;
