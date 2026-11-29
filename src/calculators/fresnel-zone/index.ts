/** Fresnel Zone — page module: definition + theory + the path-profile diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type FzState } from './def';
import { fresnelDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: FzState, r) => fresnelDiagram(s, r) } };

export default mod;
