/** ESD clamp selection — page module: definition + theory + a circuit tab. */

import type { CalcModule } from '@/core/calc/page';
import { def, type ClampState } from './def';
import { clampDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: ClampState, r) => clampDiagram(s, r) } };

export default mod;
