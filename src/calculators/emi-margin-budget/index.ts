/** EMI margin budget — page module: definition + theory + measurement-chain diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type BudgetState } from './def';
import { budgetDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: BudgetState, r) => budgetDiagram(s, r) } };

export default mod;
