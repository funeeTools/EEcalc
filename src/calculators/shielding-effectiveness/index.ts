/** Shielding Effectiveness — page module: definition + theory + the wall cross-section. */

import type { CalcModule } from '@/core/calc/page';
import { def, type SeState } from './def';
import { seDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Cross-section', draw: (s: SeState, r) => seDiagram(s, r) } };

export default mod;
