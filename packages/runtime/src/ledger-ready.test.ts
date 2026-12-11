// Start step 11 (G41): the spool root is judged by where it resolves, not by its text.
// The spawned-free attack over every paper process is
// tests/tamper/paper-processes-refuse-every-live-value.test.ts; these are the resolver's
// own cases, with an injected realpath.
import { checkSpoolRootBinding, resolvedSpoolRoot } from './ledger-ready.ts';

const enoent = (p: string) => Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });

/** A realpath over a fixed map of existing paths to their real paths. */
function fakeRealpath(existing: Readonly<Record<string, string>>): (p: string) => string {
  return (p) => {
    const real = existing[p];
    if (real === undefined) throw enoent(p);
    return real;
  };
}

test('the deepest existing ancestor is resolved and the missing components appended', () => {
  const rp = fakeRealpath({ '/': '/', '/srv': '/srv', '/srv/link': '/data/granivan/live' });
  expect(resolvedSpoolRoot('/srv/link/a/b', rp)).toBe('/data/granivan/live/a/b');
  expect(resolvedSpoolRoot('/srv/spool', rp)).toBe('/srv/spool');
});

test.each([
  ['paper', '/data/granivan/live'],
  ['live', '/data/granivan/paper'],
] as const)('a %s root resolving to %s is BINDING_MISMATCH, naming the key path only', (binding, target) => {
  const rp = fakeRealpath({ '/': '/', '/srv': '/srv', '/srv/link': target });
  expect(() => checkSpoolRootBinding('/srv/link', binding, rp)).toThrow(
    expect.objectContaining({ code: 'BINDING_MISMATCH', fields: { keyPath: 'ledger.spool_root' } }),
  );
  let message = '';
  try {
    checkSpoolRootBinding('/srv/link', binding, rp);
  } catch (e) {
    message = (e as Error).message;
  }
  expect(message).not.toContain('/srv');
  expect(message).not.toContain(target);
});

test('a root resolving within its own binding passes', () => {
  const rp = fakeRealpath({ '/': '/', '/srv': '/srv', '/srv/link': '/data/granivan/paper' });
  expect(() => checkSpoolRootBinding('/srv/link/x', 'paper', rp)).not.toThrow();
});

test('a root that cannot be resolved (a link loop) is CONFIG_REFUSED', () => {
  const rp = (p: string): string => {
    throw Object.assign(new Error(`ELOOP ${p}`), { code: 'ELOOP' });
  };
  expect(() => checkSpoolRootBinding('/srv/loop', 'paper', rp)).toThrow(
    expect.objectContaining({ code: 'CONFIG_REFUSED', message: 'CONFIG_REFUSED: ledger.spool_root cannot be resolved' }),
  );
});
