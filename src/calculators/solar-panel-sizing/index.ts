/** Solar Panel Sizing — page module: definition + theory + a PV → controller → battery/loads block diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type SolarState } from './def';
import { solarDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: SolarState, r) => solarDiagram(s, r) },
};

export default mod;
