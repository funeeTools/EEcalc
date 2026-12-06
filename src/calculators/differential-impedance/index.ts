/** Differential Pair Impedance — page module: definition + theory + cross-section. */

import type { CalcModule } from '@/core/calc/page';
import { def, type DiffState } from './def';
import { pairDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Cross-section', draw: (s: DiffState, r) => pairDiagram(s, r) } };

export default mod;
