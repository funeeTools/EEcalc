/** 2.4 GHz ISM Coexistence — page module: definition + theory + spectrum drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type IsmState } from './def';
import { ismDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: IsmState, r) => ismDiagram(s, r) } };

export default mod;
