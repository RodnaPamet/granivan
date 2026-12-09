// Loader for deploy/dev-model-budget.yaml (G52, OD-64). Every key is required and
// none has a default in code: a missing or malformed key refuses to load.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

export interface DevModelBudget {
  readonly claude: { readonly monthlyCap: { readonly amount: string; readonly currency: 'USD' } };
  readonly jev: { readonly requestCap: { readonly requests: number; readonly per: 'day' | 'month' } };
}

export class DevModelBudgetError extends Error {
  constructor(message: string) {
    super(`deploy/dev-model-budget.yaml: ${message}`);
    this.name = 'DevModelBudgetError';
  }
}

const DECIMAL = /^(?:0|[1-9]\d*)\.\d{2}$/;

function at(root: unknown, path: readonly string[]): unknown {
  let node = root;
  for (const key of path) {
    if (node === null || typeof node !== 'object' || !(key in node)) {
      throw new DevModelBudgetError(`missing required key ${path.join('.')}`);
    }
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

export function parseDevModelBudget(text: string): DevModelBudget {
  const doc: unknown = parse(text);
  const amount = at(doc, ['claude', 'monthly_cap', 'amount']);
  const currency = at(doc, ['claude', 'monthly_cap', 'currency']);
  const requests = at(doc, ['jev', 'request_cap', 'requests']);
  const per = at(doc, ['jev', 'request_cap', 'per']);
  if (typeof amount !== 'string' || !DECIMAL.test(amount)) {
    throw new DevModelBudgetError('claude.monthly_cap.amount must be a decimal string with two places, such as "50.00"');
  }
  if (currency !== 'USD') throw new DevModelBudgetError('claude.monthly_cap.currency must be USD');
  if (typeof requests !== 'number' || !Number.isInteger(requests) || requests <= 0) {
    throw new DevModelBudgetError('jev.request_cap.requests must be a positive integer');
  }
  if (per !== 'day' && per !== 'month') throw new DevModelBudgetError('jev.request_cap.per must be day or month');
  return { claude: { monthlyCap: { amount, currency } }, jev: { requestCap: { requests, per } } };
}

export function loadDevModelBudget(path: string): DevModelBudget {
  return parseDevModelBudget(readFileSync(path, 'utf8'));
}
