/** Junction Temperature & Heatsink — page module: definition, theory and the thermal circuit (Diagram tab). */

import type { CalcModule } from '@/core/calc/page';
import { def, type JhState } from './def';
import { thermalCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: JhState, r) => thermalCircuit(s, r) },
};

export default mod;
