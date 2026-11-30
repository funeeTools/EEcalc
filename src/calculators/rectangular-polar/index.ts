/** Rectangular ↔ polar — page module: definition + theory + phasor diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type RpState } from './def';
import { phasorDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: RpState, r) => phasorDiagram(s, r) },
};

export default mod;
