import { resolve } from 'node:path';
import { DevModelBudgetError, loadDevModelBudget, parseDevModelBudget } from './dev-model-budget';

const FILE = resolve(__dirname, '..', '..', '..', 'deploy', 'dev-model-budget.yaml');
const VALID = `claude:\n  monthly_cap:\n    amount: "50.00"\n    currency: USD\njev:\n  request_cap:\n    requests: 2000\n    per: day\n`;

test('the committed budget file loads with the OD-64 default caps', () => {
  expect(loadDevModelBudget(FILE)).toEqual({
    claude: { monthlyCap: { amount: '50.00', currency: 'USD' } },
    jev: { requestCap: { requests: 2000, per: 'day' } },
  });
});

test.each([
  ['claude.monthly_cap.amount', VALID.replace('    amount: "50.00"\n', '')],
  ['claude.monthly_cap.currency', VALID.replace('    currency: USD\n', '')],
  ['jev.request_cap.requests', VALID.replace('    requests: 2000\n', '')],
  ['jev.request_cap.per', VALID.replace('    per: day\n', '')],
  ['jev.request_cap.requests', VALID.slice(0, VALID.indexOf('jev:'))],
])('a file missing %s refuses to load, naming the key', (key, text) => {
  expect(() => parseDevModelBudget(text)).toThrow(new DevModelBudgetError(`missing required key ${key}`));
});

test('an amount written as a number is refused: money is a decimal string', () => {
  expect(() => parseDevModelBudget(VALID.replace('"50.00"', '50'))).toThrow(/decimal string/);
});
