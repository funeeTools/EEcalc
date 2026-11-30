/** Encoder Resolution — page module: definition + theory + encoder disc with quadrature waveforms (or absolute code tracks). */

import type { CalcModule } from '@/core/calc/page';
import { def, type EncoderState } from './def';
import { encoderDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: EncoderState, r) => encoderDiagram(s, r) },
};

export default mod;
