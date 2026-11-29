/** Power amplifier efficiency — page module: definition + theory + circuit sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type PaState } from './def';
import { paCircuit } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: PaState, r) => paCircuit(s, r) } };

export default mod;
