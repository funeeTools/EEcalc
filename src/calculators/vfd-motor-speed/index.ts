/** VFD Motor Speed — page module: definition + theory + drive block diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type VfdState } from './def';
import { vfdDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: VfdState, r) => vfdDiagram(s, r) },
};
export default mod;
