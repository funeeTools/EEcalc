/** Motor efficiency — page module: definition + theory + power-flow diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type EffState } from './def';
import { flowDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: EffState, r) => flowDiagram(s, r) } };
export default mod;
