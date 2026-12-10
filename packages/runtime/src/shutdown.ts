// SIGTERM and SIGINT (Step 0e, spec 2.1.2). The first signal runs the stop in its fixed
// order (probe server, sealer child, spool writer, database clients) and exits 0; a stop
// that passes shutdown.deadline_ms exits 70; a second signal exits 70 at once. 0f builds
// the general shutdown interface and may replace this.
export interface ShutdownOptions {
  readonly stop: () => Promise<void>;
  readonly deadlineMs: number;
  readonly exit: (status: number) => void;
  readonly on?: (signal: 'SIGTERM' | 'SIGINT', fn: () => void) => void;
}

export const SHUTDOWN_FAILED_STATUS = 70;

export function installShutdown(o: ShutdownOptions): void {
  let stopping = false;
  const on = o.on ?? ((signal, fn) => process.on(signal, fn));
  const handler = () => {
    if (stopping) {
      o.exit(SHUTDOWN_FAILED_STATUS);
      return;
    }
    stopping = true;
    const deadline = setTimeout(() => o.exit(SHUTDOWN_FAILED_STATUS), o.deadlineMs);
    o.stop().then(
      () => {
        clearTimeout(deadline);
        o.exit(0);
      },
      () => {
        clearTimeout(deadline);
        o.exit(SHUTDOWN_FAILED_STATUS);
      },
    );
  };
  on('SIGTERM', handler);
  on('SIGINT', handler);
}
