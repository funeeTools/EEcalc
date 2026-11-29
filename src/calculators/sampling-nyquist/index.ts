/** Sampling / Nyquist — page module: def + theory + the spectrum (folding) sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type SnState } from './def';
import { samplingDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: SnState, r) => samplingDiagram(s, r) },
};
export default mod;
