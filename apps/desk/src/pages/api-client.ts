// What a desk page reads with: /api/v1 and nothing else (Step 1h item 5; G44). The server
// gives each page a client that sends the page's request, with its caller's headers, to
// the API; a page never holds a database client or a repository.
import { GranivanError } from '@granivan/core';
export interface ApiReply {
  readonly status: number;
  readonly body: unknown;
}

export interface ApiClient {
  /** GET `path` (under /api/v1) and parse its JSON body. */
  get(path: string): Promise<ApiReply>;
}

/** A read the API refused: the page shows its code and stops. */
export class ApiReadRefused extends GranivanError {
  readonly status: number;
  /** The envelope's code, as the API answered it. */
  readonly apiCode: string;

  constructor(status: number, apiCode: string) {
    super('DESK_READ_FAILED', apiCode);
    this.status = status;
    this.apiCode = apiCode;
  }
}
