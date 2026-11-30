/** Helical Antenna — page module: definition + theory + a side view of the helix over its ground plane. */

import type { CalcModule } from '@/core/calc/page';
import { def, type HelixState } from './def';
import { helixDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: HelixState, r) => helixDiagram(s, r) } };
export default mod;
