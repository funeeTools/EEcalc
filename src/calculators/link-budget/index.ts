/** RF Link Budget (Standard) — page module: definition, theory and the block diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type LinkState } from './def';
import { linkDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: LinkState, r) => linkDiagram(s, r) } };

export default mod;
