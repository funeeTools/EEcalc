/** illuminance-units converter — page module: definition + theory + log-scale diagram (shared converter kit). */

import type { CalcModule } from '@/core/calc/page';
import { scaleDiagram } from '../resistance-units/kit';
import { def, spec } from './def';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s, r) => scaleDiagram(spec, s as never, r) },
};

export default mod;
