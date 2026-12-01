/** BLE Link Budget — page module: definition + theory + the Tx → path → Rx diagram. */

import type { CalcModule } from '@/core/calc/page';
import { type BleState, def } from './def';
import { bleDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: BleState, r) => bleDiagram(s, r) } };

export default mod;
