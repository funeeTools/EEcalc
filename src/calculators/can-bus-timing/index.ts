/** CAN / CAN FD bit timing — page module: definition + theory + the bit timing diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type CanState } from './def';
import { canDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: CanState, r) => canDiagram(s, r) } };

export default mod;
