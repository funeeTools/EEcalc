/** Motor starting torque — page module: definition + theory + starter/motor/load diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type StState } from './def';
import { starterDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: StState, r) => starterDiagram(s, r) } };
export default mod;
