/** AM Modulation Index — page module: definition + theory + block diagram with the envelope sketch. */

import type { CalcModule } from '@/core/calc/page';
import { type AmState, def } from './def';
import { amDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: AmState, r) => amDiagram(s, r) } };

export default mod;
