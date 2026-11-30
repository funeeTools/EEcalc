/** Motor inrush current — page module: definition + theory + circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type InState } from './def';
import { inrushCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: InState, r) => inrushCircuit(s, r) } };
export default mod;
