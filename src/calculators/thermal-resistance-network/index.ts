/** Thermal Resistance Network — page module: definition + theory + a Diagram tab with the thermal circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type NetState } from './def';
import { networkDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: NetState, r) => networkDiagram(s, r) },
};

export default mod;
