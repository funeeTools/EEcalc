/** SNR calculator — page module: def + theory + a block diagram of the signal and the summed noise sources. */

import type { CalcModule } from '@/core/calc/page';
import { def, type SnrState } from './def';
import { snrDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: SnrState, r) => snrDiagram(s, r) },
};
export default mod;
