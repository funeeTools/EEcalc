/** Temperature converter — page module: definition + theory + thermometer-scales diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type TempState } from './def';
import { tempDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: TempState, r) => tempDiagram(s, r) },
};

export default mod;
