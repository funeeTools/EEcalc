/** Coax Cable Loss — page module: definition + theory + line drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type CoaxLossState } from './def';
import { coaxLossDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: CoaxLossState, r) => coaxLossDiagram(s, r) } };

export default mod;
