// @granivan/validator: the GATE signer (Step 1d; §6.3). Its evaluator is pure (evaluate.ts),
// its arithmetic its own (arithmetic.ts, G14), its IO in run.ts and broker-reread.ts.
export const PACKAGE_NAME = '@granivan/validator';
export * from './arithmetic.ts';
export * from './evaluate.ts';
export * from './policy.ts';
export * from './venue-quote.ts';
