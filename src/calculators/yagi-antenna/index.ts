/** Yagi Antenna — page module: definition + theory + a to-scale top view of the array. */

import type { CalcModule } from '@/core/calc/page';
import { def, type YagiState } from './def';
import { yagiDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: YagiState, r) => yagiDiagram(s, r) } };
export default mod;
