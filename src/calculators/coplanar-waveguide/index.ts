/** Coplanar Waveguide — page module: definition + theory + cross-section. */

import type { CalcModule } from '@/core/calc/page';
import { def, type CpwState } from './def';
import { cpwDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Cross-section', draw: (s: CpwState, r) => cpwDiagram(s, r) } };

export default mod;
