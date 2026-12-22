// A loopback port nothing listens on, for a test of a client that finds no server (Step 1h moved
// it here from fake-broker.ts, so a test can stand in for it: see
// tests/helpers/python-servers-are-reached-on-the-port-they-bound.test.ts).
import net from 'node:net';

/**
 * A loopback port nothing listens on now (tests only), for a test of a client that finds no
 * server. Never hand it to a child to bind: another worker's child can take it first; a
 * server child binds port 0 and states its port (startListeningPythonChild).
 */
export function freeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}
