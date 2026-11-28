/** Radiated emission estimate — page module: definition + theory + a sketch of loop, cable and antenna. */

import type { CalcModule } from '@/core/calc/page';
import { def, type RadState } from './def';
import { radDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: RadState, r) => radDiagram(s, r) } };

export default mod;
