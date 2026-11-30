/** Loop Antenna — page module: definition + theory + a drawing of the tuned loop. */

import type { CalcModule } from '@/core/calc/page';
import { def, type LoopState } from './def';
import { loopDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: LoopState, r) => loopDiagram(s, r) } };
export default mod;
