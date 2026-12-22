/**
 * Every schema the pipeline emits, by file stem. A schema not listed here is not
 * emitted, so it has no JSON Schema and no pydantic model.
 *
 * `<stem>` becomes packages/core/schemas/generated/<stem>.schema.json and
 * py/core/src/granivan_core/generated/<stem with - as _>.py.
 */
import type { z } from 'zod';
import {
  BrokerToolError,
  CancelOrderInput,
  CancelOrderOutput,
  GetAccountInput,
  GetAccountOutput,
  GetActivitiesInput,
  GetActivitiesOutput,
  GetCompletedOrdersInput,
  GetCompletedOrdersOutput,
  GetExecutionsInput,
  GetExecutionsOutput,
  GetMarketHoursInput,
  GetMarketHoursOutput,
  GetOpenOrdersInput,
  GetOpenOrdersOutput,
  GetOptionChainInput,
  GetOptionChainOutput,
  GetOrderInput,
  GetOrderOutput,
  GetPositionsInput,
  GetPositionsOutput,
  GetQuotesInput,
  GetQuotesOutput,
  GetUntrackedOrdersInput,
  GetUntrackedOrdersOutput,
  PlaceOrderInput,
  PlaceOrderOutput,
  PreviewOrderInput,
  PreviewOrderOutput,
  ReplaceOrderInput,
  ReplaceOrderOutput,
  ResolveContractsInput,
  ResolveContractsOutput,
} from './broker-contract.ts';
import { CandidateSet, Proposal, QuantError, QuantSkeletonRequest, QuantSkeletonResponse, SkeletonParameters } from './analyzer.ts';
import { ErrorCodeSchema } from './error-code.ts';
import { ExecutorOrderRecord, ExitIntent, HardCapsBody, SignedHardCaps } from './executor.ts';
import { LedgerSynthetic } from './ledger-synthetic.ts';
import { LicenceClass } from './licence-class.ts';
import { LogLine } from './log-line.ts';
import { PipelineSample } from './pipeline-sample.ts';
import { QueueSample } from './queue-sample.ts';
import { CycleRecord, FillRecord, JournalEventRecord, TicketRefusalRecord, ValidatorInputs } from './recorder.ts';
import { ReconciledStateBody, SessionTableDocument, Snapshot } from './snapshot.ts';
import { SignedTicket, Verdict, VenueQuote } from './validator.ts';

// Literal keys (Step 0d2): ledger-record-types.ts names a schema by `keyof typeof SCHEMAS`.
export const SCHEMAS = {
  'broker-get-account-input': GetAccountInput,
  'broker-get-account-output': GetAccountOutput,
  'broker-get-positions-input': GetPositionsInput,
  'broker-get-positions-output': GetPositionsOutput,
  'broker-get-open-orders-input': GetOpenOrdersInput,
  'broker-get-open-orders-output': GetOpenOrdersOutput,
  'broker-get-completed-orders-input': GetCompletedOrdersInput,
  'broker-get-completed-orders-output': GetCompletedOrdersOutput,
  'broker-get-option-chain-input': GetOptionChainInput,
  'broker-get-option-chain-output': GetOptionChainOutput,
  'broker-get-quotes-input': GetQuotesInput,
  'broker-get-quotes-output': GetQuotesOutput,
  'broker-resolve-contracts-input': ResolveContractsInput,
  'broker-resolve-contracts-output': ResolveContractsOutput,
  'broker-get-activities-input': GetActivitiesInput,
  'broker-get-activities-output': GetActivitiesOutput,
  'broker-get-executions-input': GetExecutionsInput,
  'broker-get-executions-output': GetExecutionsOutput,
  'broker-get-untracked-orders-input': GetUntrackedOrdersInput,
  'broker-get-untracked-orders-output': GetUntrackedOrdersOutput,
  'broker-get-market-hours-input': GetMarketHoursInput,
  'broker-get-market-hours-output': GetMarketHoursOutput,
  'broker-get-order-input': GetOrderInput,
  'broker-get-order-output': GetOrderOutput,
  'broker-preview-order-input': PreviewOrderInput,
  'broker-preview-order-output': PreviewOrderOutput,
  'broker-place-order-input': PlaceOrderInput,
  'broker-place-order-output': PlaceOrderOutput,
  'broker-cancel-order-input': CancelOrderInput,
  'broker-cancel-order-output': CancelOrderOutput,
  'broker-replace-order-input': ReplaceOrderInput,
  'broker-replace-order-output': ReplaceOrderOutput,
  'broker-tool-error': BrokerToolError,
  'error-code': ErrorCodeSchema,
  'ledger-synthetic': LedgerSynthetic,
  'licence-class': LicenceClass,
  'log-line': LogLine,
  'pipeline-sample': PipelineSample,
  'queue-sample': QueueSample,
  // Step 1c: the Observer's and the Analyzer's objects, and py/quant's HTTP bodies.
  'reconciled-state-body': ReconciledStateBody,
  'session-table-document': SessionTableDocument,
  snapshot: Snapshot,
  'skeleton-parameters': SkeletonParameters,
  'candidate-set': CandidateSet,
  'quant-skeleton-request': QuantSkeletonRequest,
  'quant-skeleton-response': QuantSkeletonResponse,
  'quant-error': QuantError,
  proposal: Proposal,
  // Step 1d: the Validator signer's objects.
  'venue-quote': VenueQuote,
  verdict: Verdict,
  'signed-ticket': SignedTicket,
  // Step 1e: the Executor's send record, the ExitIntent and the v0 hard caps.
  'executor-order': ExecutorOrderRecord,
  'exit-intent': ExitIntent,
  'hard-caps-body': HardCapsBody,
  'signed-hard-caps': SignedHardCaps,
  // Step 1f: the Recorder's records (the cycle, the Validator's evaluation inputs, the
  // Executor's journal events, ticket refusals and fills).
  'cycle-record': CycleRecord,
  'validator-inputs': ValidatorInputs,
  'journal-event-record': JournalEventRecord,
  'ticket-refusal-record': TicketRefusalRecord,
  'fill-record': FillRecord,
} as const satisfies Readonly<Record<string, z.ZodType>>;
