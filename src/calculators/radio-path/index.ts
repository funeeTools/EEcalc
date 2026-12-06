/** Line of Sight & Fresnel Clearance — page module: definition + theory + the path-profile drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type RadioPathState } from './def';
import { profileDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: RadioPathState, r) => profileDiagram(s, r) },
};

export default mod;
