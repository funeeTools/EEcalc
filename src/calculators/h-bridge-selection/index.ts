/** H-Bridge Selection — page module: definition, theory and the H-bridge drawing with the current path. */

import type { CalcModule } from '@/core/calc/page';
import { def, type HbState } from './def';
import { hbDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: HbState, r) => hbDiagram(s, r) },
};

export default mod;
