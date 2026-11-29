/** Radar Range Equation — page module: definition + theory + the radar/beam/target diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type RadarState } from './def';
import { radarDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: RadarState, r) => radarDiagram(s, r) } };

export default mod;
