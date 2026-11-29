/** Phase noise → jitter — page module: definition + theory + profile sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type PnState } from './def';
import { profileSketch } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: PnState, r) => profileSketch(s, r) } };

export default mod;
