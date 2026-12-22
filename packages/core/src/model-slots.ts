/**
 * The model slots (Step 1c item 9; §5.2, §6, G22, G46). Every slot the architecture's
 * layer table names exists here as an interface, with the process that will run it and its
 * initial stored authority. In Phase 1 every slot is OFF and answers ABSENT.
 *
 * - No slot is created above SHADOW (G46): `createSlot` refuses MODEL_SLOT_ABOVE_SHADOW, and
 *   tests/guards/no-model-slot-starts-above-shadow.test.ts fails on a registry row whose
 *   initial authority is VETO or SELECT.
 * - ABSENT is an answer of its own (G22): it never blocks the rules path and is never read
 *   as "yes", "hold" or "no veto". A slot at OFF is never asked; it answers ABSENT without a
 *   call.
 * - Model calls arrive in Steps 4i and 10a to 10e; a slot's authority moves only by the
 *   ladder (G23) from the `slot_authority` table, which this registry seeds.
 */
import { GranivanError } from './errors.ts';

export const SLOT_AUTHORITIES = ['OFF', 'SHADOW', 'VETO', 'SELECT'] as const;
export type SlotAuthority = (typeof SLOT_AUTHORITIES)[number];
/** The highest rung a slot may be created at (G46). */
export const HIGHEST_INITIAL_AUTHORITY: SlotAuthority = 'SHADOW';

export type SlotLayer = 'observer' | 'analyzer' | 'validator' | 'executor' | 'recorder';
export type SlotSystem = 'system-1' | 'system-2';

export interface SlotDefinition {
  /** `<layer>-<system>`, e.g. `analyzer-system-2`. */
  readonly name: string;
  readonly layer: SlotLayer;
  readonly system: SlotSystem;
  /** The process that runs it (§3.2): the worker, or validator-review for the Validator's slots. */
  readonly process: 'worker' | 'validator-review';
  /** The authority the slot is created at; never above SHADOW (G46). */
  readonly initialAuthority: SlotAuthority;
  /** The highest rung §6's table lets this slot reach. */
  readonly ceiling: SlotAuthority;
  /** The step that builds its model call. */
  readonly callStep: string;
}

const slot = (layer: SlotLayer, system: SlotSystem, process: SlotDefinition['process'], ceiling: SlotAuthority, callStep: string): SlotDefinition => ({
  name: `${layer}-${system}`,
  layer,
  system,
  process,
  initialAuthority: 'OFF',
  ceiling,
  callStep,
});

/** Every slot of §6's layer table. */
export const MODEL_SLOTS: readonly SlotDefinition[] = [
  slot('observer', 'system-1', 'worker', 'SHADOW', '10b'),
  slot('observer', 'system-2', 'worker', 'SHADOW', '10b'),
  slot('analyzer', 'system-1', 'worker', 'VETO', '10b'),
  slot('analyzer', 'system-2', 'worker', 'SELECT', '10c'),
  slot('validator', 'system-1', 'validator-review', 'VETO', '4i'),
  slot('validator', 'system-2', 'validator-review', 'VETO', '4i'),
  slot('executor', 'system-1', 'worker', 'VETO', '10d'),
  slot('executor', 'system-2', 'worker', 'SHADOW', '10d'),
  slot('recorder', 'system-1', 'worker', 'SHADOW', '10e'),
  slot('recorder', 'system-2', 'worker', 'SHADOW', '10e'),
];

export const ABSENT = 'ABSENT' as const;

/** A slot's answer. Phase 1 has only ABSENT. */
export interface SlotAnswer {
  readonly slot: string;
  readonly authority: SlotAuthority;
  readonly answer: typeof ABSENT;
  readonly callRecordHashes: readonly string[];
}

export interface ModelSlot {
  readonly definition: SlotDefinition;
  readonly authority: SlotAuthority;
  /** Asks the slot. At OFF nothing is called and the answer is ABSENT. */
  ask(): Promise<SlotAnswer>;
}

const RANK: Readonly<Record<SlotAuthority, number>> = { OFF: 0, SHADOW: 1, VETO: 2, SELECT: 3 };

export function isAboveShadow(a: SlotAuthority): boolean {
  return RANK[a] > RANK[HIGHEST_INITIAL_AUTHORITY];
}

/** The rows of a registry whose initial authority is above SHADOW (the G46 guard reads this). */
export function slotsAboveShadow(slots: readonly SlotDefinition[]): string[] {
  return slots.filter((s) => !(SLOT_AUTHORITIES as readonly string[]).includes(s.initialAuthority) || isAboveShadow(s.initialAuthority)).map((s) => s.name);
}

/**
 * Creates a slot at its initial authority: refuses MODEL_SLOT_ABOVE_SHADOW above SHADOW (G46).
 * Phase 1 has no model call: a slot at SHADOW would also answer ABSENT until its step.
 */
export function createSlot(definition: SlotDefinition): ModelSlot {
  if (slotsAboveShadow([definition]).length > 0) throw new GranivanError('MODEL_SLOT_ABOVE_SHADOW', `${definition.name} may not be created above SHADOW`);
  const authority = definition.initialAuthority;
  return {
    definition,
    authority,
    ask: () => Promise.resolve({ slot: definition.name, authority, answer: ABSENT, callRecordHashes: [] }),
  };
}

/** The slots one process runs, each created at its initial authority. */
export function slotsOf(process: SlotDefinition['process'], registry: readonly SlotDefinition[] = MODEL_SLOTS): ModelSlot[] {
  return registry.filter((s) => s.process === process).map(createSlot);
}
