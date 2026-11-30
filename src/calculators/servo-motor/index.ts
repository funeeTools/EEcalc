/** Servo Motor — page module: definition + theory + diagram (RC pulse and horn, or industrial motor–load and move profile). */

import type { CalcModule } from '@/core/calc/page';
import { def, type ServoState } from './def';
import { servoDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: ServoState, r) => servoDiagram(s, r) },
};

export default mod;
