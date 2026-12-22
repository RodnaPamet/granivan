// The worker's model slots (Step 1c item 9; §6, G46). Every slot §6's layer table names for
// the worker exists here as an interface (packages/core's ModelSlot), created at its initial
// authority, which is OFF for every slot in this phase; createSlot refuses one above SHADOW
// (MODEL_SLOT_ABOVE_SHADOW), and tests/guards/no-model-slot-starts-above-shadow.test.ts reads
// the registry. A slot at OFF calls nothing and answers ABSENT. This directory is outside the
// worker's soak freeze (apps/worker/CLAUDE.md): a slot's authority moves only by the ladder
// (G23, Step 10e).
import { slotsOf, type ModelSlot, type SlotAnswer } from '@granivan/core';

/** The worker's slots, each at its initial authority. */
export function workerSlots(): ModelSlot[] {
  return slotsOf('worker');
}

/** Every slot's answer, in registry order (Phase 1: every one ABSENT, no call made). */
export async function askAll(slots: readonly ModelSlot[]): Promise<SlotAnswer[]> {
  const answers: SlotAnswer[] = [];
  for (const s of slots) answers.push(await s.ask());
  return answers;
}
