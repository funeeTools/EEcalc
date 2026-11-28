/** Chassis Resonance — page module: definition + theory + the enclosure drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type CrState } from './def';
import { crDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: CrState, r) => crDiagram(s, r) } };

export default mod;
