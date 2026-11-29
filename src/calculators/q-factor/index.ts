/** Q Factor — page module: definition + theory + drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type QState } from './def';
import { qDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: QState, r) => qDiagram(s, r) } };

export default mod;
