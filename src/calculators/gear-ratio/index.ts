/** Gear Ratio — page module: definition + theory + the gear-train drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type GearState } from './def';
import { gearDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: GearState, r) => gearDiagram(s, r) },
};
export default mod;
