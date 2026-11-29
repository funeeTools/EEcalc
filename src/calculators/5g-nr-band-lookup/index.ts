/** 5G NR Band Lookup — page module: definition + theory + a spectrum sketch. */

import type { CalcModule } from '@/core/calc/page';
import { def, type BandLookupState } from './def';
import { bandDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: BandLookupState, r) => bandDiagram(s, r) } };

export default mod;
