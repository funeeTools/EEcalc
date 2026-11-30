/** Parabolic Dish Antenna — page module: definition + theory + the dish profile with focus, feed and dimensions. */

import type { CalcModule } from '@/core/calc/page';
import { def, type DishState } from './def';
import { dishDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = { def, theory, diagram: { title: 'Diagram', draw: (s: DishState, r) => dishDiagram(s, r) } };
export default mod;
