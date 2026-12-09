// @granivan/core: the bytes every hashed object is made of (Step 0b), and later the
// Money, Quantity, ContractId and Clock types (Step 0b2). Soak-frozen (G42).
export const PACKAGE_NAME = '@granivan/core';

export * from './canonical-json.ts';
export * from './json-parse.ts';
export * from './decimal-string.ts';
export * from './content-id.ts';
export * as ed25519 from './ed25519.ts';
