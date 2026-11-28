/** Cable Shield Effectiveness — page module: definition + theory + the cable drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type CsState } from './def';
import { csDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: CsState, r) => csDiagram(s, r) } };

export default mod;
