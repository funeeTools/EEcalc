/** Resistance unit converter — page module: definition + theory + log-scale diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, spec, type ResistanceState } from './def';
import { scaleDiagram } from './kit';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: ResistanceState, r) => scaleDiagram(spec, s, r) },
};

export default mod;
