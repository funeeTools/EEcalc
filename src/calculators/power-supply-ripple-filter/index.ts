/** Power supply ripple filter — page module: definition + theory + circuit drawing. */

import type { CalcModule } from '@/core/calc/page';
import type { CalcReport } from '@/core/calc/types';
import { def, type RippleState } from './def';
import { rippleDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: RippleState, r: CalcReport) => rippleDiagram(s, r) } };

export default mod;
