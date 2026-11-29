/** RF Link Budget — page module: definition + theory + the link-chain diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type LinkBudgetState } from './def';
import { linkDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: LinkBudgetState, r) => linkDiagram(s, r) } };

export default mod;
