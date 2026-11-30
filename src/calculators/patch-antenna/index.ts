/** Patch Antenna — page module: definition + theory + a top/side-view diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type PatchState } from './def';
import { patchDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: PatchState, r) => patchDiagram(s, r) } };
export default mod;
