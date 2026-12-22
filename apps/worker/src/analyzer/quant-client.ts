// The worker's call to py/quant (Step 1c item 2; the Placements table of Phase 1: the worker
// calls the skeleton over HTTP). One POST of a canonical QuantSkeletonRequest to
// /v1/skeleton/analyze, with a deadline, never repeated (G7: the call is pure, but the
// discipline is one rule for every call out). A connection failure, the deadline, a status
// other than 200, 400 or 409, or an answer over the size bound is QUANT_CALL_FAILED; the
// body of a 200, 400 or 409 goes to the one validated reader (./quant-reader.ts) unread.
import { request } from 'node:http';
import { GranivanError, canonicalJsonText } from '@granivan/core';
import type { QuantSkeletonRequest } from '@granivan/core/schemas/analyzer.ts';

export const QUANT_ANALYZE_PATH = '/v1/skeleton/analyze';
/** A candidate set of the skeleton is far below this; an answer above it is not read. */
export const QUANT_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

export interface QuantEndpoint {
  readonly host: string;
  readonly port: number;
  readonly deadlineMs: number;
}

export interface QuantAnswer {
  readonly status: 200 | 400 | 409;
  readonly body: string;
}

export type QuantCaller = (body: QuantSkeletonRequest) => Promise<QuantAnswer>;

const failed = (detail: string): GranivanError => new GranivanError('QUANT_CALL_FAILED', detail);

export function httpQuant(endpoint: QuantEndpoint, signal: AbortSignal): QuantCaller {
  return (body) => {
    const payload = Buffer.from(canonicalJsonText(body), 'utf8');
    return new Promise<QuantAnswer>((resolve, reject) => {
      let settled = false;
      const settle = (f: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        f();
      };
      const req = request(
        {
          host: endpoint.host,
          port: endpoint.port,
          method: 'POST',
          path: QUANT_ANALYZE_PATH,
          headers: { 'content-type': 'application/json', 'content-length': String(payload.length) },
          agent: false,
          signal,
        },
        (res) => {
          const status = res.statusCode;
          if (status !== 200 && status !== 400 && status !== 409) {
            res.resume();
            settle(() => reject(failed(`py/quant answered HTTP ${String(status)}`)));
            req.destroy();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (c: Buffer) => {
            size += c.length;
            if (size > QUANT_MAX_RESPONSE_BYTES) {
              settle(() => reject(failed('py/quant answered above the size bound')));
              req.destroy();
              return;
            }
            chunks.push(c);
          });
          res.on('end', () => settle(() => resolve({ status, body: Buffer.concat(chunks).toString('utf8') })));
          res.on('error', () => settle(() => reject(failed('the answer was cut off'))));
        },
      );
      const timer = setTimeout(() => {
        settle(() => reject(failed(`no answer within ${String(endpoint.deadlineMs)} ms`)));
        req.destroy();
      }, endpoint.deadlineMs);
      req.on('error', () => settle(() => reject(failed('the connection to py/quant failed'))));
      req.end(payload);
    });
  };
}
