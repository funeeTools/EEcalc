/** Antenna downtilt — page module: definition + theory + side-view sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type TiltState } from './def';
import { tiltDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: TiltState, r) => tiltDiagram(s, r) } };

export default mod;
