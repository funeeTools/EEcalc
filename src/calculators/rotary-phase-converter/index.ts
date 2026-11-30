/** Rotary Phase Converter — page module: definition + theory + converter drawing. */

import type { CalcModule } from '@/core/calc/page';
import { def, type RpcState } from './def';
import { rpcDiagram } from './diagram';
import { theory } from './theory';

const mod: CalcModule = {
  def,
  theory,
  diagram: { title: 'Circuit', draw: (s: RpcState, r) => rpcDiagram(s, r) },
};
export default mod;
