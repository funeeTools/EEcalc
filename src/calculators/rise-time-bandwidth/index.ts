/** Rise time ↔ bandwidth — page module: def + theory + the measurement-chain diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type RtState } from './def';
import { riseDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: RtState, r) => riseDiagram(s, r) },
};
export default mod;
