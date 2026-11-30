/** Time and frequency converter — page module: definition + theory + log-scale diagram (shared kit in resistance-units/kit.ts). */

import type { CalcModule } from '@/core/calc/page';
import { scaleDiagram, type ConvState } from '../resistance-units/kit';
import { def, spec } from './def';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: ConvState, r) => scaleDiagram(spec, s, r) },
};

export default mod;
