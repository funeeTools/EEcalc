/** Thermocouple Voltage — page module: def + theory + a Diagram tab. */

import type { CalcModule } from '@/core/calc/page';
import { def } from './def';
import { tcDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s, r) => tcDiagram(s, r) },
};
export default mod;
