/** BLDC Winding — page module: definition + theory + the stator/rotor layout drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type WindingState } from './def';
import { windingDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: WindingState, r) => windingDiagram(s, r) },
};
export default mod;
