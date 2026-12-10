// The §6.3.1 / error-union cross-check (scripts/roadmap/check-refusal-codes.ts) on the real
// files, and on planted copies that must fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { refusalCodeProblems, tableCodes } from '../check-refusal-codes.ts';
import { ERROR_CODE_INFO, ERROR_CODES } from '../../../packages/core/src/errors.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const arch = readFileSync(path.join(root, 'docs/roadmap/02-architecture.md'), 'utf8');
const orderPath = (c) => ERROR_CODE_INFO[c].orderPath;

test('the real architecture and union agree', () => {
  assert.ok(tableCodes(arch).length > 90);
  assert.deepEqual(refusalCodeProblems(arch, ERROR_CODES, orderPath), []);
});

test('an architecture copy missing the LIVE_NOT_ENABLED row fails', () => {
  const planted = arch.replace(/^\| `LIVE_NOT_ENABLED` \|.*\n/m, '');
  assert.notEqual(planted, arch);
  assert.deepEqual(refusalCodeProblems(planted, ERROR_CODES, orderPath), ['LIVE_NOT_ENABLED is an order-path code with no §6.3.1 row']);
});

test('a union missing TICKET_INVALID fails', () => {
  const planted = ERROR_CODES.filter((c) => c !== 'TICKET_INVALID');
  assert.deepEqual(refusalCodeProblems(arch, planted, orderPath), ['§6.3.1 lists TICKET_INVALID, which is not in the union (packages/core/src/errors.ts)']);
});

test('a row listed twice fails', () => {
  const row = arch.match(/^\| `TICKET_INVALID` \|.*\n/m)[0];
  const planted = arch.replace(row, row + row);
  assert.deepEqual(refusalCodeProblems(planted, ERROR_CODES, orderPath), ['§6.3.1 lists TICKET_INVALID twice']);
});
