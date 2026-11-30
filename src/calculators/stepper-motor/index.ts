/** Stepper Motor — page module: definition + theory + drive diagram (driver, phases, motor, transmission, microstep currents). */

import type { CalcModule } from '@/core/calc/page';
import { def, type StepperState } from './def';
import { stepperDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Diagram', draw: (s: StepperState, r) => stepperDiagram(s, r) },
};

export default mod;
