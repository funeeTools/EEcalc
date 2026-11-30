/** PID Tuning — page module: definition + theory + the control-loop block diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type PidState } from './def';
import { pidDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: PidState, r) => pidDiagram(s, r) },
};
export default mod;
