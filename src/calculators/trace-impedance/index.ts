/** Trace Impedance — page module: definition + theory + cross-section. */

import type { CalcModule } from '@/core/calc/page';
import { def, type TzState } from './def';
import { traceDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Cross-section', draw: (s: TzState, r) => traceDiagram(s, r) } };

export default mod;
