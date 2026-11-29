/** FFT bin resolution — page module: def + theory + the record → FFT → bins sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type FftState } from './def';
import { fftDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: FftState, r) => fftDiagram(s, r) },
};
export default mod;
