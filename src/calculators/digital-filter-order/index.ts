/** Digital filter order — page module: def + theory + the specification-mask sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type DfState } from './def';
import { filterDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: DfState, r) => filterDiagram(s, r) },
};
export default mod;
