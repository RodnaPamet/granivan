// The Node network guard refuses a vendor host before any DNS lookup (G49).
import http from 'node:http';
import net from 'node:net';
import { NetworkRefusedError, allowedHosts, guardState, targetOf } from './network-guard.ts';

function withSpiedConnect(run: (spy: jest.Mock) => void): void {
  const original = guardState.originalConnect;
  const spy = jest.fn();
  guardState.originalConnect = spy as unknown as typeof original;
  try {
    run(spy);
  } finally {
    guardState.originalConnect = original;
  }
}

test('the guard is installed before any test runs', () => {
  expect(guardState.installed).toBe(true);
});

test('a socket to a vendor host is refused by the guard, before the original connect (and its DNS lookup)', () => {
  withSpiedConnect((spy) => {
    let caught: unknown;
    try {
      net.connect({ host: 'api.alpaca.markets', port: 443 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NetworkRefusedError);
    expect((caught as NetworkRefusedError).host).toBe('api.alpaca.markets');
    expect(spy).not.toHaveBeenCalled();
  });
});

test('an HTTP request to a vendor host is refused by the guard', () => {
  withSpiedConnect((spy) => {
    expect(() => http.get('http://api.alpaca.markets/v2/account')).toThrow(NetworkRefusedError);
    expect(spy).not.toHaveBeenCalled();
  });
});

test('fetch to a vendor host fails with the guard refusal as its cause', async () => {
  // undici copies the thrown error into a plain Error, so the class is lost; the message is the guard's.
  const outcome = await fetch('https://api.anthropic.com/v1/models').then(
    () => 'resolved',
    (error: unknown) => String((error as { cause?: unknown }).cause),
  );
  expect(outcome).toMatch(/G49: the test network guard refused an outbound connection to api\.anthropic\.com/);
});

test('loopback and IPC targets pass through to the original connect', () => {
  withSpiedConnect((spy) => {
    new net.Socket().connect({ host: '127.0.0.1', port: 9 });
    new net.Socket().connect('/tmp/granivan-test.sock');
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

test('the CI database host is allowed only when named', () => {
  expect(allowedHosts({}).has('db')).toBe(false);
  expect(allowedHosts({ GRANIVAN_TEST_DB_HOST: 'db' }).has('db')).toBe(true);
});

test('every argument shape of connect is read', () => {
  expect(targetOf([443, 'api.alpaca.markets'])).toEqual({ kind: 'tcp', host: 'api.alpaca.markets' });
  expect(targetOf([[{ host: 'h', port: 1 }, null]])).toEqual({ kind: 'tcp', host: 'h' });
  expect(targetOf([{ path: '/x.sock' }])).toEqual({ kind: 'ipc' });
  expect(targetOf([80])).toEqual({ kind: 'tcp', host: 'localhost' });
});
