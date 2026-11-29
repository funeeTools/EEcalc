/** PLL Loop Filter — page module: definition + theory + the PFD/CP → filter → VCO → ÷N diagram. */

import type { CalcModule } from '@/core/calc/page';
import { def, type PllState } from './def';
import { pllDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Circuit', draw: (s: PllState, r) => pllDiagram(s, r) } };

export default mod;
