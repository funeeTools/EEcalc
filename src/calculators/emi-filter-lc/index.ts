/** EMI filter LC — page module: definition + theory + circuit drawing. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { def, type LcState } from './def';
import { lcDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: LcState, r: CalcReport) => lcDiagram(s, r) } };

export default mod;
