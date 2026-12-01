/** Equalizer Q factor — page module: def + theory + the response sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def } from './def';
import { eqSketch } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s, r) => eqSketch(s, r) },
};
export default mod;
