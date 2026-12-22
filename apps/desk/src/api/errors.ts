// The one error envelope of /api/v1 (Step 1h item 2): {"error": {code, message, request_id}}.
// Every code is in the error union (packages/core/src/errors.ts, TOOL_CODES).
import { randomUUID } from 'node:crypto';
import { GranivanError, type ErrorCode } from '@granivan/core';
import type { ErrorEnvelope } from '../contract.ts';

export type DeskErrorCode = Extract<
  ErrorCode,
  | 'DESK_SESSION_REFUSED'
  | 'DESK_ORIGIN_REFUSED'
  | 'DESK_REQUEST_INVALID'
  | 'DESK_NOT_FOUND'
  | 'DESK_METHOD_NOT_ALLOWED'
  | 'DESK_READ_FAILED'
  | 'DESK_ACCOUNT_UNKNOWN'
  | 'DESK_HALT_NOT_WRITTEN'
>;

export const STATUS_OF: { readonly [C in DeskErrorCode]: number } = {
  DESK_SESSION_REFUSED: 401,
  DESK_ORIGIN_REFUSED: 403,
  DESK_REQUEST_INVALID: 400,
  DESK_NOT_FOUND: 404,
  DESK_METHOD_NOT_ALLOWED: 405,
  DESK_READ_FAILED: 503,
  DESK_ACCOUNT_UNKNOWN: 503,
  DESK_HALT_NOT_WRITTEN: 503,
};

/** A refusal the API answers with its envelope; `message` is fixed text, never a value from the request. */
export class DeskApiError extends GranivanError {
  readonly status: number;
  readonly deskCode: DeskErrorCode;

  constructor(code: DeskErrorCode, message: string) {
    super(code, message);
    this.status = STATUS_OF[code];
    this.deskCode = code;
  }
}

export const envelope = (code: DeskErrorCode, message: string): ErrorEnvelope => ({ error: { code, message, request_id: randomUUID() } });
