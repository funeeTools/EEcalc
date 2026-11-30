/** Motor winding resistance — page module: definition + theory + winding/meter circuit. */

import type { CalcModule } from '@/core/calc/page';
import { def, type WrState } from './def';
import { windingCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: WrState, r) => windingCircuit(s, r) } };
export default mod;
