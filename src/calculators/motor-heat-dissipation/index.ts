/** Motor heat dissipation — page module: definition + theory + thermal ladder. */

import type { CalcModule } from '@/core/calc/page';
import { def, type HeatState } from './def';
import { heatDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: HeatState, r) => heatDiagram(s, r) } };
export default mod;
