/** BER vs SNR — page module: definition + theory + the link diagram with the noise and the detector. */

import type { CalcModule } from '@/core/calc/page';
import { type BerState, def } from './def';
import { berDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: BerState, r) => berDiagram(s, r) } };

export default mod;
