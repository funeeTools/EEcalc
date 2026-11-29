/** 5G NR Link Budget — page module: definition + theory + the cell-edge geometry. */

import type { CalcModule } from '@/core/calc/page';
import { def, type NrLinkState } from './def';
import { nrDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: NrLinkState, r) => nrDiagram(s, r) } };

export default mod;
