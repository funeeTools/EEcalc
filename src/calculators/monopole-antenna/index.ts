/** Monopole Antenna — page module: definition + theory + a diagram of the element over its ground plane. */

import type { CalcModule } from '@/core/calc/page';
import { def, type MonopoleState } from './def';
import { monopoleDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: MonopoleState, r) => monopoleDiagram(s, r) } };
export default mod;
