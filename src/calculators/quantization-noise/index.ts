/** Quantization noise — page module: def + theory + the quantizer and its additive-noise model. */

import type { CalcModule } from '@/core/calc/page';
import { def, type QnState } from './def';
import { qnDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: QnState, r) => qnDiagram(s, r) },
};
export default mod;
