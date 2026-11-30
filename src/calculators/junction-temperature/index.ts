/** Junction Temperature — page module: definition + theory + a Diagram tab with the thermal circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type JtState } from './def';
import { jtDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: JtState, r) => jtDiagram(s, r) },
};

export default mod;
