// The three ContractId fixtures of Step 0b2, built from their canonical forms in
// evals/money/vectors.json (contract_id.fixtures), so TypeScript and Python share them.
// Test values, not market claims. testMult10 has a multiplier of 10 so that a notional
// with a hard-coded 100 fails (mutation M4); XSP and SPX both have 100.
import vectors from '../../../../evals/money/vectors.json';
import { ContractId } from '../contract-id.ts';

type FixtureName = 'xsp' | 'spxMonthly' | 'testMult10';

function fixture(name: FixtureName): ContractId<'USD'> {
  const found = vectors.contract_id.fixtures.find((f) => f.fixture === name);
  if (found === undefined) throw new Error(`no contract fixture ${name} in evals/money/vectors.json`);
  return ContractId.parseAs('USD', found.canonical);
}

/** XSP: multiplier USD 100, European, cash-settled, PM (MK-1), tick table test-xsp. */
export const xsp = fixture('xsp');
/** SPX monthly: multiplier USD 100, European, cash-settled, AM (MK-2), tick table test-spx. */
export const spxMonthly = fixture('spxMonthly');
/** A test contract with multiplier USD 10, American, physical, PM. */
export const testMult10 = fixture('testMult10');
