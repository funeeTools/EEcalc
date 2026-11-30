/** Energy unit converter — page module: definition + theory + log-scale diagram (shared converter kit). */

import type { CalcModule } from '@/core/calc/page';
import { scaleDiagram } from '../resistance-units/kit';
import { def, type EnergyState, MAH_C, spec } from './def';
import { theory } from './theory';

/** The kit's diagram knows only its own rows: a capacity input is drawn as the energy it gives (in J). */
const drawState = (s: EnergyState) => (s.given === 'mAh' ? { ...s, given: 'J', J: s.mAh * MAH_C * s.Vbat } : s);

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s, r) => scaleDiagram(spec, drawState(s as EnergyState), r) },
};

export default mod;
