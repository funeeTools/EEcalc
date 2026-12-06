/** Waveguide — page module: definition, theory and the cross-section drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type WaveguideState } from './def';
import { waveguideDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Cross-section', draw: (s: WaveguideState, r) => waveguideDiagram(s, r) } };

export default mod;
