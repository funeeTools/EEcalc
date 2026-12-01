/** LoRa Link Budget — page module: definition + theory + the node → path → gateway diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type LoraState } from './def';
import { loraDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: LoraState, r) => loraDiagram(s, r) } };

export default mod;
