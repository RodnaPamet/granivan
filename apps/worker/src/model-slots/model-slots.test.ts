// The worker's model slots (Step 1c item 9; G46): every slot §6 names for the worker exists,
// at OFF, and answers ABSENT without a call; ABSENT never blocks the rules path and is never
// read as a "yes" (decide keeps the rules choice, a NO_TRADE included).
import { MODEL_SLOTS } from '@granivan/core';
import type { QuantSkeletonResponse } from '@granivan/core/schemas/analyzer.ts';
import { decide } from '../analyzer/proposal.ts';
import { askAll, workerSlots } from './index.ts';

const response = (choice: QuantSkeletonResponse['rules_choice']) => ({ rules_choice: choice }) as QuantSkeletonResponse;
const ID = 'a'.repeat(64);

test('every worker slot of the registry exists at OFF and answers ABSENT', async () => {
  const slots = workerSlots();
  expect(slots.map((s) => s.definition.name)).toEqual(MODEL_SLOTS.filter((d) => d.process === 'worker').map((d) => d.name));
  expect(slots).toHaveLength(8);
  const answers = await askAll(slots);
  expect(answers.every((a) => a.authority === 'OFF' && a.answer === 'ABSENT' && a.callRecordHashes.length === 0)).toBe(true);
});

test('ABSENT never blocks the rules choice, and never turns a NO_TRADE into a trade', async () => {
  const answers = await askAll(workerSlots());
  expect(decide(response({ outcome: 'SELECTED', candidate_id: ID, no_trade_reason: null, eligible: [ID], rejected: [] }), answers)).toEqual({ origin: 'rules', candidateId: ID, noTradeReason: null });
  expect(decide(response({ outcome: 'NO_TRADE', candidate_id: null, no_trade_reason: 'NO_CANDIDATE', eligible: [], rejected: [] }), answers)).toEqual({ origin: 'rules', candidateId: null, noTradeReason: 'NO_CANDIDATE' });
  // With no slot at all the choice is the same.
  expect(decide(response({ outcome: 'SELECTED', candidate_id: ID, no_trade_reason: null, eligible: [ID], rejected: [] }), [])).toEqual({ origin: 'rules', candidateId: ID, noTradeReason: null });
});
