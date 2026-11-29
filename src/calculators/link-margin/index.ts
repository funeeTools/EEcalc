/** Link Margin — page module: definition + theory + a fading sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type LinkMarginState } from './def';
import { fadingDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: LinkMarginState, r) => fadingDiagram(s, r) } };

export default mod;
