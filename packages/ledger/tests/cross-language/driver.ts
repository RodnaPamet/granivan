// The Python ledger driver for the cross-language tests (Step 0d2, spec 2.5.2): one long-lived
// child, started through tests/helpers/python-child.ts (network guard first).
import { startJsonLineChild, type JsonLineChild } from '../../../../tests/helpers/python-child.ts';

export function startDriver(): JsonLineChild {
  return startJsonLineChild({ module: 'granivan_core.testing.ledger_driver', args: [] });
}
