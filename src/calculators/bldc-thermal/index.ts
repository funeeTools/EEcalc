/** BLDC Thermal — page module: definition + theory + the winding and its thermal ladder. */

import type { CalcModule } from '@/core/calc/page';
import { def, type ThermalState } from './def';
import { thermalDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: ThermalState, r) => thermalDiagram(s, r) },
};
export default mod;
