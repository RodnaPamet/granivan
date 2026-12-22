// The tick tables the desk renders prices with (Step 1h item 2; §9.5). Step 2d builds the
// production tables; until then the one table the brokers name for SPY options
// (`penny-all-prices`, effective 2026-11-16: py/broker_ibkr contracts.py and
// py/broker_alpaca contract_specs.py) is written here from fact MK-7 (SPY, QQQ, IWM and XSP
// trade in 0.01 at all prices, simple and complex). A display reads only the table's scale;
// nothing here checks or snaps an order's price. A contract naming any other table renders
// "— TICK_TABLE_UNKNOWN" (pages/figure.ts), never a guessed scale.
import { TickTableRegistry } from '@granivan/core';

export const DESK_TICK_TABLES = [
  {
    name: 'penny-all-prices',
    effective_from: '2026-11-16',
    scale: '2',
    source: { fact: 'MK-7', read_on: '2026-12-22' },
    tiers: { simple: [{ from: '0', below: null, increment: '0.01' }], complex: [{ from: '0', below: null, increment: '0.01' }] },
  },
] as const;

export const deskTickTables = (): TickTableRegistry => TickTableRegistry.fromTables(DESK_TICK_TABLES);
