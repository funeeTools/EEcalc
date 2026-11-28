/** Differential mode filter — page module: definition + theory + circuit drawing. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { def, type DmState } from './def';
import { dmDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: DmState, r: CalcReport) => dmDiagram(s, r) } };

export default mod;
