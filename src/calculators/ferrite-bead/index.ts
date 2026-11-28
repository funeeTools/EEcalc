/** Ferrite bead — page module: definition + theory + a circuit tab. */

import type { CalcModule } from '@/core/calc/page';
import { def, type BeadState } from './def';
import { beadDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: BeadState, r) => beadDiagram(s, r) } };

export default mod;
