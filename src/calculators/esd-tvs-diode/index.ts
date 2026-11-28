/** ESD TVS diode — page module: definition + theory + a circuit tab. */

import type { CalcModule } from '@/core/calc/page';
import { def, type TvsState } from './def';
import { tvsDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: TvsState, r) => tvsDiagram(s, r) } };

export default mod;
