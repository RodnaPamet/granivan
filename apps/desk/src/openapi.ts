// The OpenAPI 3.1 document of /api/v1 (Step 1h item 1; OD-36). Generated from the Zod
// schemas of contract.ts with Zod's own JSON Schema output (draft 2020-12, the dialect of
// OpenAPI 3.1): no generator dependency. The committed file is apps/desk/openapi.json;
// `npm run openapi:generate` writes it and apps/desk/src/openapi.test.ts fails on drift
// (CI's test-ts job).
import { GranivanError } from '@granivan/core';
import { z } from 'zod';
import * as contract from './contract.ts';
import { API_PREFIX, ENDPOINTS } from './contract.ts';

/** Every named schema of the contract, by its id: the components of the document. */
const NAMED: Record<string, z.ZodType> = {
  ErrorEnvelope: contract.ErrorEnvelope,
  PriceFigure: contract.PriceFigure,
  QuantityFigure: contract.QuantityFigure,
  Leg: contract.Leg,
  Cycle: contract.Cycle,
  CyclesResponse: contract.CyclesResponse,
  Structure: contract.Structure,
  PositionsResponse: contract.PositionsResponse,
  Order: contract.Order,
  OrdersResponse: contract.OrdersResponse,
  JournalEvent: contract.JournalEvent,
  JournalResponse: contract.JournalResponse,
  TradingStateResponse: contract.TradingStateResponse,
  Trigger: contract.Trigger,
  TriggersResponse: contract.TriggersResponse,
  HaltResponse: contract.HaltResponse,
  LedgerEvent: contract.LedgerEvent,
  ResetEvent: contract.ResetEvent,
};

const ref = (id: string) => ({ $ref: `#/components/schemas/${id}` });
const idOf = (schema: z.ZodType): string => {
  const hit = Object.entries(NAMED).find(([, s]) => s === schema);
  if (hit === undefined) throw new GranivanError('OPENAPI_DRIFT', 'an endpoint response has no component id');
  return hit[0];
};

const ERRORS: Record<string, string> = {
  '400': 'DESK_REQUEST_INVALID: a query parameter is out of shape.',
  '401': 'DESK_SESSION_REFUSED: no allowed tailnet login, or no session.',
  '403': 'DESK_ORIGIN_REFUSED: a write from another origin.',
  '404': 'DESK_NOT_FOUND',
  '405': 'DESK_METHOD_NOT_ALLOWED',
  '503': 'DESK_READ_FAILED or DESK_HALT_NOT_WRITTEN: the database did not answer.',
};

const QUERY: Record<string, unknown> = {
  before: { name: 'before', in: 'query', required: false, description: 'The `next_before` of the previous page.', schema: { type: 'string', maxLength: 128 } },
  limit: { name: 'limit', in: 'query', required: false, description: 'Rows per page, 1 to 200 (default 50).', schema: { type: 'string', pattern: '^[1-9][0-9]{0,2}$' } },
};

/** The document, as a plain value: stable key order, so the committed text is reproducible. */
export function openApiDocument(): Record<string, unknown> {
  const generated = z.toJSONSchema(z.globalRegistry, { target: 'draft-2020-12', uri: (id) => `#/components/schemas/${id}` }) as { schemas: Record<string, Record<string, unknown>> };
  const schemas: Record<string, unknown> = {};
  for (const id of Object.keys(NAMED).sort()) {
    const s = generated.schemas[id];
    if (s === undefined) throw new GranivanError('OPENAPI_DRIFT', `schema ${id} carries no meta id`);
    schemas[id] = Object.fromEntries(Object.entries(s).filter(([k]) => k !== '$schema' && k !== '$id'));
  }
  const errorResponses = Object.fromEntries(
    Object.entries(ERRORS).map(([status, description]) => [status, { description, content: { 'application/json': { schema: ref('ErrorEnvelope') } } }]),
  );
  const paths: Record<string, unknown> = {};
  for (const e of ENDPOINTS) {
    paths[`${API_PREFIX}${e.path}`] = {
      [e.method]: {
        operationId: `${e.method}${e.path.replace(/(^|[-/])([a-z])/g, (_m, _p, c: string) => c.toUpperCase())}`,
        summary: e.summary,
        parameters: e.query.map((q) => QUERY[q]),
        responses: {
          [e.method === 'post' ? '201' : '200']: { description: 'OK', content: { 'application/json': { schema: ref(idOf(e.response)) } } },
          ...errorResponses,
        },
      },
    };
  }
  paths[`${API_PREFIX}/stream`] = {
    get: {
      operationId: 'getStream',
      summary:
        'The ledger tail of the account chain as Server-Sent Events (§9.2): a 2 KB preamble, a heartbeat comment every 15 s, `ledger` events with id `<chain_id>:<seq>` (data: LedgerEvent), and `reset` (data: ResetEvent) when Last-Event-ID names another chain or a seq past the head.',
      parameters: [{ name: 'Last-Event-ID', in: 'header', required: false, schema: { type: 'string', maxLength: 128 } }],
      responses: {
        '200': { description: 'text/event-stream', content: { 'text/event-stream': { schema: { type: 'string' } } } },
        ...errorResponses,
      },
    },
  };
  return {
    openapi: '3.1.0',
    info: { title: 'granivan desk view API', version: '1.0.0', description: 'Step 1h: the desk’s read endpoints and HALT. Every figure is a string (G1).' },
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    paths,
    components: { schemas },
  };
}

/** The committed text: two-space JSON and a final newline. */
export function openApiText(): string {
  return `${JSON.stringify(openApiDocument(), null, 2)}\n`;
}
