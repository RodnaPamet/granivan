// Record types are registered with a Zod schema (Step 0d item 8); an unregistered
// (type, schema_version) is refused. A payload schema is a strict object: an unknown key
// is refused, never stripped. 0d registers one type, ledger-synthetic v1.
import type { z } from 'zod';
import { LedgerSynthetic } from '@granivan/core/schemas/ledger-synthetic.ts';
import { QueueSample } from '@granivan/core/schemas/queue-sample.ts';

export const RECORD_TYPE_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$/;

export interface RecordTypeDefinition {
  readonly type: string;
  readonly schemaVersion: number;
  readonly schema: z.ZodType;
}

export class RecordTypeRegistry {
  readonly #byKey = new Map<string, RecordTypeDefinition>();

  constructor(definitions: readonly RecordTypeDefinition[]) {
    for (const d of definitions) {
      if (!RECORD_TYPE_RE.test(d.type) || Buffer.byteLength(d.type) > 128) throw new Error(`record type ${JSON.stringify(d.type)} is not a valid name`);
      if (!Number.isSafeInteger(d.schemaVersion) || d.schemaVersion < 1) throw new Error(`record type ${d.type}: schemaVersion must be >= 1`);
      const key = `${d.type}@${d.schemaVersion}`;
      if (this.#byKey.has(key)) throw new Error(`record type ${key} is registered twice`);
      this.#byKey.set(key, d);
    }
  }

  get(type: string, schemaVersion: number): RecordTypeDefinition | undefined {
    return this.#byKey.get(`${type}@${schemaVersion}`);
  }
}

export const LEDGER_SYNTHETIC_TYPE = 'ledger-synthetic';

/** The worker's sample job record (Step 0f): one a New York day, paper binding only. */
export const QUEUE_SAMPLE_TYPE = 'system.queue-sample';

/** The types Step 0d registers, and those later steps add beside them. */
export const LEDGER_RECORD_TYPES = new RecordTypeRegistry([
  { type: LEDGER_SYNTHETIC_TYPE, schemaVersion: 1, schema: LedgerSynthetic },
  { type: QUEUE_SAMPLE_TYPE, schemaVersion: 1, schema: QueueSample },
]);
