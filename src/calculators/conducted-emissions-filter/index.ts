/** Conducted emissions filter — page module: definition + theory + filter circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type CefState } from './def';
import { cefDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: CefState, r) => cefDiagram(s, r) } };

export default mod;
