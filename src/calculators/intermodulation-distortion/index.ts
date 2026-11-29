/** Two-tone intermodulation — page module: definition + theory + spectrum sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type ImdState } from './def';
import { spectrum } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: ImdState, r) => spectrum(s, r) } };

export default mod;
