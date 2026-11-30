/** Antenna beamwidth — page module: definition + theory + beam/footprint/array sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type BeamState } from './def';
import { beamDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: BeamState, r) => beamDiagram(s, r) } };

export default mod;
