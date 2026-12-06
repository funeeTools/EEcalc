/** Trace Width, Current & Resistance — page module: definition + theory + a top view and cross-section. */

import type { CalcModule } from '@/core/calc/page';
import { def, type TwrState } from './def';
import { traceDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Cross-section', draw: (s: TwrState, r) => traceDiagram(s, r) } };

export default mod;
