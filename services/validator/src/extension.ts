// The signer's own work in the start sequence (Step 1d item 9; G48): a poll of its own
// table of sealed Proposals, never a queue. Every `poll_interval_ms` one pass runs
// (run.ts); a pass that throws is logged and the next one runs on time. Shutdown: stop
// taking work ends the loop at the next Proposal; the drain waits for the pass in flight;
// the cut leaves it (its transaction rolls back, and the Proposal stays pending).
import { GranivanError, codeOf } from '@granivan/core';
import { createVendorBlobStore } from '@granivan/ledger';
import type { ExtendContext, ProcessExtension } from '@granivan/runtime';
import { brokerToolPins, tcpRereader } from './broker-reread.ts';
import { policyOf } from './policy.ts';
import { signerPass, signingKeyReader, type SignerDeps } from './run.ts';

export function signerDeps(ctx: ExtendContext): SignerDeps {
  const v = ctx.config.validator;
  const ledger = ctx.config.ledger;
  if (v === null || ledger === null || !ctx.entry.orderPath) throw new GranivanError('CONFIG_REFUSED', 'the validator needs its validator and ledger sections');
  return {
    db: ctx.db,
    binding: ctx.binding,
    accountAlias: v.accountAlias,
    clock: ctx.clock,
    policy: policyOf(v),
    ticketTtlSeconds: v.ticketTtlSeconds,
    batchLimit: v.batchLimit,
    ledgerLockTimeoutMs: ledger.lockTimeoutMs,
    reread: tcpRereader(v.ibkrRead, brokerToolPins(), ctx.entry.name),
    blobs: createVendorBlobStore(ctx.db),
    signingKey: signingKeyReader(ctx.secretsRoot, ctx.entry),
    log: ctx.log,
  };
}

export async function startSigner(ctx: ExtendContext): Promise<ProcessExtension> {
  const deps = signerDeps(ctx);
  const interval = ctx.config.validator?.pollIntervalMs ?? 0;
  let stopping = false;
  let wake: () => void = () => {};
  const loop = (async () => {
    while (!stopping) {
      try {
        await signerPass(deps, () => stopping);
      } catch (err) {
        deps.log.error('validator.pass_failed', codeOf(err) ?? 'VERDICT_NOT_WRITTEN');
      }
      if (stopping) break;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, interval);
        wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
    }
  })();
  return {
    checks: [],
    stopTakingWork: async () => {
      stopping = true;
      wake();
    },
    drain: async () => {
      await loop;
    },
    onDrainCut: () => {
      stopping = true;
      wake();
    },
  };
}
