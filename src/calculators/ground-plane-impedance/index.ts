/** Ground-plane impedance — page module: definition + theory + a top-view diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type GpState } from './def';
import { gpDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: GpState, r) => gpDiagram(s, r) } };

export default mod;
