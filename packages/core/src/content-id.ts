/**
 * Content ids (architecture §4.1): the SHA-256 of a domain tag, one zero byte and the
 * canonical JSON bytes, written as lowercase hex. Identical in py/core
 * (granivan_core.content_id).
 *
 * The domain tag names the object kind and its version ("granivan.proposal/1"), so two
 * kinds with the same canonical bytes never share an id. The tag grammar has no zero
 * byte, so the boundary between tag and bytes is unambiguous.
 *
 * "granivan.ledger-record/<n>" is reserved: the ledger record hash (Step 0d) is built
 * from length-prefixed fields, not from canonical JSON, and must never be confusable
 * with a content id. contentId refuses every version of that kind.
 */
import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical-json.ts';

export const CONTENT_ID_DOMAIN_INVALID = 'CONTENT_ID_DOMAIN_INVALID';
export const CONTENT_ID_DOMAIN_RESERVED = 'CONTENT_ID_DOMAIN_RESERVED';

export type ContentIdErrorCode = typeof CONTENT_ID_DOMAIN_INVALID | typeof CONTENT_ID_DOMAIN_RESERVED;

/** granivan.<kind>[.<sub>…]/<version>, lowercase ASCII, version a positive integer. */
export const CONTENT_ID_DOMAIN_RE = /^granivan\.[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*\/[1-9][0-9]*$/;

export const RESERVED_LEDGER_RECORD_KIND = 'granivan.ledger-record';

export class ContentIdError extends Error {
  readonly code: ContentIdErrorCode;

  constructor(code: ContentIdErrorCode, domain: string, reason: string) {
    super(`${code}: ${JSON.stringify(domain)} ${reason}`);
    this.name = 'ContentIdError';
    this.code = code;
  }
}

export function assertContentIdDomain(domain: unknown): string {
  if (typeof domain !== 'string' || !CONTENT_ID_DOMAIN_RE.test(domain)) {
    throw new ContentIdError(CONTENT_ID_DOMAIN_INVALID, String(domain), 'is not a domain tag (granivan.<kind>/<version>)');
  }
  if (domain.startsWith(`${RESERVED_LEDGER_RECORD_KIND}/`)) {
    throw new ContentIdError(CONTENT_ID_DOMAIN_RESERVED, domain, 'is reserved for the ledger record hash (Step 0d)');
  }
  return domain;
}

/** SHA-256(domain ‖ 0x00 ‖ canonicalJson(value)), lowercase hex. */
export function contentId(domain: string, value: unknown): string {
  assertContentIdDomain(domain);
  const bytes = canonicalJson(value);
  return createHash('sha256').update(domain, 'utf8').update(new Uint8Array([0])).update(bytes).digest('hex');
}
