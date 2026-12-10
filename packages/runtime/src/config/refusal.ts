// A start-up refusal (Step 0e). Its reason is built from fixed text and the fields below:
// a key path, a secret's file name, a configuration file and line, a flag. Never a value:
// no configuration value, secret, library message or driver text reaches it.
import { GranivanError, type ErrorCode } from '@granivan/core';

export interface RefusalFields {
  readonly keyPath?: string;
  readonly secretName?: string;
  readonly file?: string;
  readonly line?: number;
}

export class ConfigRefusal extends GranivanError {
  readonly fields: RefusalFields;

  constructor(code: ErrorCode, reason: string, fields: RefusalFields = {}) {
    super(code, reason);
    this.name = 'ConfigRefusal';
    this.fields = fields;
  }
}

/** The one line a refused process writes to stderr. */
export function formatRefusal(err: GranivanError): string {
  return `refused ${err.message}`;
}
