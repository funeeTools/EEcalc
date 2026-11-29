/** Vibration-induced phase noise — page module: definition + theory + sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type VibState } from './def';
import { vibDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: VibState, r) => vibDiagram(s, r) } };

export default mod;
