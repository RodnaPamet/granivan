/**
 * The closed list of market-data licence classes (docs/roadmap/02-architecture.md §16,
 * Step 0d item 6). Defined once here and emitted through the pipeline, so Step 0d2's
 * Python enum is generated from it. SQL holds the same list in
 * public.ledger_licence_classes() and in the vendor_blob CHECKs; a database test compares
 * all three with this one.
 */
import { z } from 'zod';

export const LICENCE_CLASSES = ['OWN', 'IBKR', 'ALPACA_BROKERAGE', 'ALPACA_MSA', 'THETADATA', 'PUBLIC'] as const;
export const LicenceClass = z.enum(LICENCE_CLASSES).meta({ title: 'LicenceClass' });
export type LicenceClass = z.infer<typeof LicenceClass>;
