/** Line of Sight — page module: definition + theory + the curved-earth diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type LosState } from './def';
import { losDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: LosState, r) => losDiagram(s, r) } };

export default mod;
