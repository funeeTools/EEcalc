/** FM Modulation Index — page module: definition + theory + modulator block diagram with a spectrum sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type FmState } from './def';
import { fmDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: FmState, r) => fmDiagram(s, r) } };

export default mod;
