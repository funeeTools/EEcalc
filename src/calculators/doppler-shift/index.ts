/** Doppler Shift — page module: definition + theory + the velocity/line-of-sight diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type DopplerState } from './def';
import { dopplerDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: DopplerState, r) => dopplerDiagram(s, r) } };

export default mod;
