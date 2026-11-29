/** Oversampling SNR — page module: def + theory + the ΔΣ loop and decimator. */

import type { CalcModule } from '@/core/calc/page';
import { def, type OsState } from './def';
import { osDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: OsState, r) => osDiagram(s, r) },
};
export default mod;
